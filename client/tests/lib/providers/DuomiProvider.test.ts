import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DuomiProvider } from "@/lib/providers/DuomiProvider";
import type { StoredSettings } from "@/lib/providers/types";
import type { DrawJob } from "@/types";

const settings: StoredSettings = {
  baseUrl: "https://api.example.test/",
  apiKey: "test-key",
  model: "gpt-image-2",
  providerId: "duomi"
};

const job: DrawJob = {
  id: "image-job",
  folderId: "folder",
  mode: "text-to-image",
  status: "pending",
  model: "gpt-image-2.6-sunburst",
  prompt: "一朵云",
  negativePrompt: "",
  thinking: "medium",
  width: 1024,
  height: 1024,
  count: 1,
  orderIndex: 0,
  posX: 0,
  posY: 0,
  createdAt: "2026-12-01",
  updatedAt: "2026-12-01"
};

const provider = new DuomiProvider();
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("DuomiProvider", () => {
  it.each(["https://api.example.test/", "https://api.example.test/v1/"])(
    "在 %s 提交异步图片任务，按任务 id 查询全部图片",
    async (baseUrl) => {
      const inputImageUrls = ["https://cdn.example.test/ref.png"];
      const outputs = ["https://cdn.example.test/1.png", "https://cdn.example.test/2.png"];
      fetchMock
        .mockResolvedValueOnce(Response.json({ id: "image/1" }))
        .mockResolvedValueOnce(Response.json({
          state: "succeeded",
          data: { images: [{ url: "" }, ...outputs.map((url) => ({ url }))] }
        }));

      const created = await provider.createTask({ ...job, inputImageUrls }, { ...settings, baseUrl });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.example.test/v1/images/generations?async=true");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toMatchObject({ model: job.model, image: inputImageUrls });
      expect(created).toEqual({ taskId: "image/1", queryUrl: "https://api.example.test/v1/tasks/image%2F1" });

      const result = await provider.queryTask(created.taskId, { ...job, queryUrl: created.queryUrl }, settings);
      expect(fetchMock.mock.calls[1][0]).toBe(created.queryUrl);
      expect(result).toMatchObject({
        state: "succeeded",
        imageUrl: outputs[0],
        assets: outputs.map((url) => ({ kind: "image", url }))
      });
    }
  );

  it("GROK 接受七张参考图，通过视频端点创建和查询", async () => {
    const inputImageUrls = Array.from({ length: 7 }, (_, i) => `https://cdn.example.test/${i}.png`);
    const videoJob = { ...job, model: "grok-video-1.5", inputImageUrls };
    const videoUrl = "https://cdn.example.test/video.mp4";
    fetchMock
      .mockResolvedValueOnce(Response.json({ id: "video-1" }))
      .mockResolvedValueOnce(Response.json({ state: "succeeded", data: { videos: [{ url: videoUrl }] } }));

    const created = await provider.createTask(videoJob, settings);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.example.test/v1/videos/generations");
    expect(JSON.parse(String(init?.body))).toMatchObject({ quality: "720p", image_urls: inputImageUrls });
    expect(created.queryUrl).toBe("https://api.example.test/v1/videos/tasks/video-1");
    expect(await provider.queryTask(created.taskId, videoJob, settings)).toMatchObject({
      state: "succeeded", imageUrl: videoUrl, assets: [{ kind: "video", url: videoUrl }]
    });
    expect(fetchMock.mock.calls[1][0]).toBe(created.queryUrl);
  });

  it("GROK 超过七张参考图时在提交前提示", async () => {
    const inputImageUrls = Array.from({ length: 8 }, (_, i) => `https://cdn.example.test/${i}.png`);
    await expect(provider.createTask({ ...job, model: "grok-video", inputImageUrls }, settings))
      .rejects.toThrow("最多支持 7 张参考图");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
