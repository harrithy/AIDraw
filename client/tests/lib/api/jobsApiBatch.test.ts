import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateJobPayload, DrawJob } from "@/types";
import type { StoredSettings } from "@/lib/providers/types";
import { jobsApi } from "@/lib/api/jobsApi";
import { createCustomProviderTemplate } from "@/lib/customProviders";

const mocks = vi.hoisted(() => ({
  openDb: vi.fn(),
  getSettings: vi.fn(),
  broadcast: vi.fn(),
  processQueue: vi.fn()
}));

vi.mock("@/lib/storage/database", () => ({
  FOLDER_STORE: "folders",
  JOB_STORE: "jobs",
  openDb: mocks.openDb
}));
vi.mock("@/lib/storage/settings", () => ({
  DEFAULT_MODEL: "gpt-image-2",
  getSettings: mocks.getSettings,
  getDefaultBaseUrl: () => "https://duomiapi.com"
}));
vi.mock("@/lib/storage/stateSync", () => ({ broadcastStateUpdate: mocks.broadcast }));
vi.mock("@/lib/jobQueue", () => ({ processQueue: mocks.processQueue }));

const settings = (overrides: Partial<StoredSettings> = {}): StoredSettings => ({
  baseUrl: "https://duomiapi.com",
  model: "gpt-image-2",
  apiKey: "duomi-key",
  providerId: "duomi",
  savedApiKeys: [],
  savedApiKeyProviderIds: [],
  ...overrides
});

const payload = (overrides: Partial<CreateJobPayload> = {}): CreateJobPayload => ({
  mode: "text-to-image",
  prompt: "猫",
  width: 1024,
  height: 1024,
  count: 2,
  model: "gpt-image-2",
  size: "1:1",
  ...overrides
});

const scheduled = <T,>(value: T): { result: T; onsuccess: (() => void) | null; onerror: (() => void) | null } => {
  const request = { result: value, onsuccess: null as (() => void) | null, onerror: null as (() => void) | null };
  queueMicrotask(() => request.onsuccess?.());
  return request;
};

/** 最小 IndexedDB 事务替身：文件夹查询 -> 现有任务 -> 批量 add 的顺序与真实实现一致。 */
const fakeDb = ({ folderExists = true, existingJobs = [] as DrawJob[] } = {}) => {
  const added: DrawJob[] = [];
  const db = {
    transaction: vi.fn(() => {
      const transaction: Record<string, unknown> = {};
      const folderStore = {
        get: (folderId: string) => scheduled(folderExists ? { id: folderId } : undefined)
      };
      const jobStore = {
        index: () => ({
          getAll: (folderId: string) => scheduled(existingJobs.filter((job) => job.folderId === folderId))
        }),
        add: (job: DrawJob) => added.push(job)
      };
      transaction.objectStore = (name: string) => (name === "folders" ? folderStore : jobStore);
      // 请求回调是微任务，事务完成回调放到宏任务，保证与 IndexedDB 的完成顺序一致。
      setTimeout(() => (transaction.oncomplete as (() => void) | undefined)?.(), 0);
      return transaction;
    })
  };
  return { db, added };
};

const existingJob = (orderIndex = 4): DrawJob => ({
  id: `old-${orderIndex}`,
  folderId: "folder-1",
  mode: "text-to-image",
  status: "completed",
  prompt: "旧任务",
  negativePrompt: "",
  width: 1024,
  height: 1024,
  count: 1,
  thinking: "high",
  model: "gpt-image-2",
  orderIndex,
  posX: 0,
  posY: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
});

describe("jobsApi.createJobs 批量提示词", () => {
  beforeEach(() => {
    mocks.openDb.mockReset();
    mocks.getSettings.mockReset().mockResolvedValue(settings());
    mocks.broadcast.mockReset();
    mocks.processQueue.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("为每张图保留各自的提示词，并沿用文件夹末尾的排序", async () => {
    const { db, added } = fakeDb({ existingJobs: [existingJob(4)] });
    mocks.openDb.mockResolvedValue(db);

    const jobs = await jobsApi.createJobs(
      "folder-1",
      payload({ count: 3 }),
      { prompts: ["猫", "狗", "鸟"], expectedProvider: "duomi" }
    );

    expect(jobs.map((job) => job.prompt)).toEqual(["猫", "狗", "鸟"]);
    expect(added.map((job) => job.prompt)).toEqual(["猫", "狗", "鸟"]);
    expect(added.map((job) => job.orderIndex)).toEqual([5, 6, 7]);
    expect(added.every((job) => job.count === 1 && job.mode === "text-to-image" && job.provider === "duomi")).toBe(true);
    expect(mocks.broadcast).toHaveBeenCalledExactlyOnceWith("folder-1");
    expect(mocks.processQueue).toHaveBeenCalledOnce();
  });

  it("没有批量提示词时保持原有行为，同一提示词重复生成", async () => {
    const { db, added } = fakeDb();
    mocks.openDb.mockResolvedValue(db);

    await jobsApi.createJobs("folder-1", payload({ count: 2 }));

    expect(added.map((job) => job.prompt)).toEqual(["猫", "猫"]);
  });

  it("提示词数量与生成数量不一致时拒绝入库", async () => {
    const { db } = fakeDb();
    mocks.openDb.mockResolvedValue(db);

    await expect(jobsApi.createJobs("folder-1", payload({ count: 2 }), {
      prompts: ["猫"], expectedProvider: "duomi"
    })).rejects.toThrow("每个绘图任务都需要一条提示词");

    expect(mocks.openDb).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("批量提示词中存在空白项时拒绝入库", async () => {
    const { db } = fakeDb();
    mocks.openDb.mockResolvedValue(db);

    await expect(jobsApi.createJobs("folder-1", payload({ count: 2 }), {
      prompts: ["猫", "   "], expectedProvider: "duomi"
    })).rejects.toThrow("每个绘图任务都需要一条提示词");

    expect(mocks.openDb).not.toHaveBeenCalled();
  });

  it("确认前切换了绘图服务时拒绝入队，避免按旧报价扣费", async () => {
    const { db } = fakeDb();
    mocks.openDb.mockResolvedValue(db);
    mocks.getSettings.mockResolvedValue(settings({ providerId: "grsai", apiKey: "grsai-key" }));

    await expect(jobsApi.createJobs("folder-1", payload({ count: 2 }), {
      prompts: ["猫", "狗"], expectedProvider: "duomi"
    })).rejects.toThrow("绘图服务已切换，请重新生成方案");

    expect(mocks.openDb).not.toHaveBeenCalled();
  });

  it("服务切换校验与画布助手协商好的 Provider 一致", async () => {
    const { db, added } = fakeDb();
    mocks.openDb.mockResolvedValue(db);

    // 没有可用 Key 时实际执行 mock Provider，助手侧也是按同一规则报价。
    mocks.getSettings.mockResolvedValue(settings({ apiKey: "" }));
    await jobsApi.createJobs("folder-1", payload({ count: 2 }), {
      prompts: ["猫", "狗"], expectedProvider: "mock"
    });

    expect(added.map((job) => job.provider)).toEqual(["mock", "mock"]);
  });

  it("文件夹不存在时整体回滚并报错", async () => {
    const { db, added } = fakeDb({ folderExists: false });
    mocks.openDb.mockResolvedValue(db);

    await expect(jobsApi.createJobs("folder-1", payload({ count: 2 }), {
      prompts: ["猫", "狗"], expectedProvider: "duomi"
    })).rejects.toThrow("文件夹不存在");

    expect(added).toHaveLength(0);
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(mocks.processQueue).not.toHaveBeenCalled();
  });

  it("预览后同一个自定义中转更换地址时要求重新确认", async () => {
    const config = { ...createCustomProviderTemplate(), baseUrl: "https://original.example" };
    mocks.getSettings.mockResolvedValue(settings({
      activeCustomProviderId: config.id,
      customProviders: [{ config: { ...config, baseUrl: "https://updated.example" }, apiKey: "" }]
    }));
    await expect(jobsApi.createJobs("folder-1", payload({ customProviderId: config.id }), {
      prompts: ["猫", "狗"], expectedProvider: "custom", expectedCustomConfig: config
    })).rejects.toThrow("绘图服务已切换");
    expect(mocks.openDb).not.toHaveBeenCalled();
  });
});
