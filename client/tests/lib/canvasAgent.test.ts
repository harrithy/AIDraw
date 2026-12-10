import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawJob } from "@/types";
import type { StoredCustomProvider } from "@/lib/customProviders";
import type { StoredSettings } from "@/lib/providers/types";
import {
  getCanvasImages,
  getPlanPrice,
  runCanvasAgent,
  submitCanvasPlan,
  type CanvasImage,
  type CanvasPlan
} from "@/lib/canvasAgent";
import { DEEPSEEK_VISION_MODEL } from "@/lib/deepseekApi";
import { dimensionsFromSize } from "@/lib/imageDimensions";

const mocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  listJobs: vi.fn(),
  createJobs: vi.fn()
}));

vi.mock("@/lib/storage/settings", () => ({ getSettings: mocks.getSettings }));
vi.mock("@/lib/api/jobsApi", () => ({
  jobsApi: { listJobs: mocks.listJobs, createJobs: mocks.createJobs }
}));

const folder = { id: "folder-1", name: "画布" };

const settings = (overrides: Partial<StoredSettings> = {}): StoredSettings => ({
  baseUrl: "https://duomiapi.com",
  model: "gpt-image-2",
  apiKey: "duomi-key",
  providerId: "duomi",
  savedApiKeys: [],
  savedApiKeyProviderIds: [],
  ...overrides
});

/** 模拟已保存 DeepSeek Key 的设置：绘图仍走多米，助手走真实模型。 */
const settingsWithDeepSeek = (overrides: Partial<StoredSettings> = {}) =>
  settings({ savedApiKeys: ["sk-deepseek"], savedApiKeyProviderIds: ["deepseek"], ...overrides });

const toolCall = (id: string, name: string, args: unknown) => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) }
});

const chatResponse = (message: unknown, status = 200, usage?: { prompt_tokens: unknown }) =>
  new Response(JSON.stringify({ choices: [{ message }], usage }), {
    status,
    headers: { "Content-Type": "application/json" }
  });

const readToolCall = () => toolCall("call-read", "read_canvas", {});
const createToolCall = (prompts: string[], size?: string) =>
  toolCall("call-create", "create_image_jobs", size ? { prompts, size } : { prompts });

const source: CanvasImage = { jobId: "job-1", url: "https://img.example/ref.png", prompt: "参考图", version: 2 };

const baseArgs = (overrides: Partial<Parameters<typeof runCanvasAgent>[0]> = {}) => ({
  folder,
  source: null,
  request: "一只猫",
  history: [],
  signal: new AbortController().signal,
  onTool: vi.fn(),
  ...overrides
});

const plan = (overrides: Partial<CanvasPlan> = {}): CanvasPlan => ({
  folderId: "folder-1",
  source: null,
  target: { model: "gpt-image-2", provider: "duomi", unitPrice: 0.12 },
  call: createToolCall(["猫", "狗"]) as CanvasPlan["call"],
  prompts: ["猫", "狗"],
  size: "1:1",
  ...overrides
});

describe("画布助手运行循环", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mocks.getSettings.mockReset();
    mocks.listJobs.mockReset().mockResolvedValue([]);
    mocks.createJobs.mockReset();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("没有 DeepSeek Key 时用本地演示把每行输入变成一条提示词", async () => {
    mocks.getSettings.mockResolvedValue(settings({ apiKey: "" }));
    const onTool = vi.fn();
    const onUsage = vi.fn();

    const result = await runCanvasAgent(baseArgs({ request: "一只猫\n一只狗", onTool, onUsage }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(onUsage).not.toHaveBeenCalled();
    expect(result.text).toBe("请核对本次绘图任务。");
    expect(result.plan?.prompts).toEqual(["一只猫", "一只狗"]);
    expect(result.plan?.target).toEqual({ model: "gpt-image-2", provider: "mock", customProviderId: undefined, unitPrice: 0 });
    expect(result.plan?.call.function.name).toBe("create_image_jobs");
    expect(mocks.listJobs).toHaveBeenCalledExactlyOnceWith("folder-1");
    expect(onTool.mock.calls).toEqual([
      ["read_canvas", "已读取「画布」的 0 个任务"],
      ["create_image_jobs", "2 个绘图任务待确认"]
    ]);
  });

  it("真实模型按原生工具调用读取画布，并把选图作为参考图一起发送", async () => {
    mocks.getSettings.mockResolvedValue(settingsWithDeepSeek());
    mocks.listJobs.mockResolvedValue([
      { id: "job-1", prompt: "参考图", status: "completed" }
    ] as DrawJob[]);
    const onUsage = vi.fn();
    fetchMock
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: null, tool_calls: [readToolCall()] }, 200, { prompt_tokens: 420 }))
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: null, tool_calls: [createToolCall(["猫", "狗"], "16:9")] }, 200, { prompt_tokens: 980 }));

    const result = await runCanvasAgent(baseArgs({ source, request: "参考这张图做两版", onUsage }));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onUsage.mock.calls).toEqual([
      [{ messageCount: 2, promptTokens: 420 }],
      [{ messageCount: 4, promptTokens: 980 }]
    ]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/deepseek-chat");
    const firstBody = JSON.parse(String(init?.body));
    expect(firstBody.canvasAgent).toBe(true);
    expect(firstBody.model).toBe(DEEPSEEK_VISION_MODEL);
    expect(firstBody.stream).toBe(false);
    expect(firstBody.max_tokens).toBe(4096);
    expect(firstBody.thinking).toEqual({ type: "disabled" });
    // 工具清单由同源代理注入，浏览器只声明这次对话开启画布工具。
    expect(firstBody.tools).toBeUndefined();
    expect(firstBody.messages[0]).toMatchObject({ role: "system" });
    expect(firstBody.messages[0].content).toContain("AIDraw 的画布创作助手");
    expect(firstBody.messages[1].content).toEqual([
      { type: "text", text: "参考这张图做两版" },
      { type: "image_url", image_url: { url: source.url } }
    ]);

    const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    const toolMessage = secondBody.messages.find((message: { role: string }) => message.role === "tool");
    expect(toolMessage.tool_call_id).toBe("call-read");
    expect(JSON.parse(toolMessage.content)).toMatchObject({
      folder: "画布",
      jobCount: 1,
      selectedImage: { version: 2, imageAttached: true }
    });

    expect(result.plan?.prompts).toEqual(["猫", "狗"]);
    expect(result.plan?.size).toBe("16:9");
    expect(result.plan?.source).toEqual(source);
    expect(result.plan?.target.provider).toBe("duomi");
  });

  it("模型没有报告有效输入 token 时仍提供实际请求消息数", async () => {
    mocks.getSettings.mockResolvedValue(settingsWithDeepSeek());
    fetchMock.mockResolvedValueOnce(chatResponse({ role: "assistant", content: "当前画布是空的。" }, 200, { prompt_tokens: "未知" }));
    const onUsage = vi.fn();

    await runCanvasAgent(baseArgs({ onUsage }));

    expect(onUsage).toHaveBeenCalledExactlyOnceWith({ messageCount: 2, promptTokens: undefined });
  });

  it("本地图片地址不会作为 image_url 发给模型，且不会用于支持远程读取的绘图服务", async () => {
    mocks.getSettings.mockResolvedValue(settingsWithDeepSeek());
    fetchMock
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: null, tool_calls: [readToolCall()] }))
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: null, tool_calls: [createToolCall(["猫"])] }))
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: "请换一张公网图片。" }));
    const onTool = vi.fn();

    const result = await runCanvasAgent(baseArgs({
      source: { jobId: "job-local", url: "blob:http://127.0.0.1/local.png", prompt: "本地图", version: 1 },
      onTool
    }));

    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(firstBody.messages[1].content).toBe("一只猫");
    expect(onTool).toHaveBeenCalledWith("create_image_jobs", "参考图只支持公网 http(s) 图片 URL，不能直接发送本地图片或 data URL");
    // 第三次请求才携带 create_image_jobs 的错误回执。
    const toolMessage = JSON.parse(String(fetchMock.mock.calls[2][1]?.body)).messages.find(
      (message: { role: string; tool_call_id?: string }) => message.role === "tool" && message.tool_call_id === "call-create"
    );
    expect(JSON.parse(toolMessage.content).error).toContain("公网 http(s)");
    expect(result.plan).toBeUndefined();
    expect(result.text).toBe("请换一张公网图片。");
  });

  it("模型返回非法参数时把错误回传，让模型自己修正", async () => {
    mocks.getSettings.mockResolvedValue(settingsWithDeepSeek());
    fetchMock
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: null, tool_calls: [createToolCall([])] }))
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: "好的，重新规划。" }));
    const onTool = vi.fn();

    const result = await runCanvasAgent(baseArgs({ onTool }));

    expect(result).toEqual({ text: "好的，重新规划。" });
    expect(onTool).toHaveBeenCalledWith("create_image_jobs", "每批支持 1～8 张图片，每条提示词需为 1～2000 字");
    const retryMessages = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).messages;
    const toolMessage = retryMessages.find((message: { role: string }) => message.role === "tool");
    expect(JSON.parse(toolMessage.content).error).toContain("每批支持");
  });

  it("按用户点名的多米 Nano Banana 3 规划两张图片，总价为 ¥0.20", async () => {
    const model = "gemini-nano-banana-3";
    mocks.getSettings.mockResolvedValue(settingsWithDeepSeek());
    fetchMock
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: null, tool_calls: [readToolCall()] }))
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: null, tool_calls: [
        toolCall("call-create", "create_image_jobs", { model, prompts: ["天台", "夜街"] })
      ] }));
    const result = await runCanvasAgent(baseArgs({ request: "用 " + model + " 画天台和夜街各一张" }));
    const messages = JSON.parse(fetchMock.mock.calls[1][1].body).messages;
    expect(JSON.parse(messages.at(-1).content).availableModels).toContain(model);
    expect(result.plan?.target).toMatchObject({ provider: "nano-banana", model, unitPrice: 0.10 });
    expect(getPlanPrice(result.plan!)).toBe("预计绘图费用 ¥0.20");
    expect(mocks.createJobs).not.toHaveBeenCalled();
  });

  it("Grsai 下请求多米专属模型时回传错误，不切换平台", async () => {
    mocks.getSettings.mockResolvedValue(settingsWithDeepSeek({ providerId: "grsai" }));
    fetchMock
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: null, tool_calls: [
        toolCall("call-create", "create_image_jobs", { model: "gemini-nano-banana-3", prompts: ["天台"] })
      ] }))
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: "当前绘图服务没有这个模型。" }));
    const result = await runCanvasAgent(baseArgs());
    expect(JSON.parse(JSON.parse(fetchMock.mock.calls[1][1].body).messages.at(-1).content).error).toContain("未提供该图片模型");
    expect(result.plan).toBeUndefined();
  });

  it("同一轮出现多个创建调用时要求模型合并成一次", async () => {
    mocks.getSettings.mockResolvedValue(settingsWithDeepSeek());
    fetchMock
      .mockResolvedValueOnce(chatResponse({
        role: "assistant",
        content: null,
        tool_calls: [createToolCall(["猫"]), toolCall("call-create-2", "create_image_jobs", { prompts: ["狗"] })]
      }))
      .mockResolvedValueOnce(chatResponse({ role: "assistant", content: "合并好了。" }));
    const onTool = vi.fn();

    const result = await runCanvasAgent(baseArgs({ onTool }));

    expect(result).toEqual({ text: "合并好了。" });
    expect(onTool.mock.calls.filter(([name]) => name === "create_image_jobs")).toHaveLength(2);
    expect(onTool).toHaveBeenCalledWith("create_image_jobs", "请把同一批图片合并为一次创建调用");
  });

  it("工具往返超过上限时中止并提示缩小要求", async () => {
    mocks.getSettings.mockResolvedValue(settingsWithDeepSeek());
    fetchMock.mockImplementation(async () => chatResponse({ role: "assistant", content: null, tool_calls: [readToolCall()] }));

    await expect(runCanvasAgent(baseArgs())).rejects.toThrow("本轮工具调用已达上限，请缩小要求后重试");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("取消信号会立刻中止，不再发送后续请求", async () => {
    mocks.getSettings.mockResolvedValue(settingsWithDeepSeek());
    const controller = new AbortController();
    controller.abort();

    await expect(runCanvasAgent(baseArgs({ signal: controller.signal }))).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("当前中转不能生成图片时直接给出配置提示", async () => {
    const videoRelay = {
      config: { id: "relay-video", name: "视频中转", models: ["kling-v2"], outputKind: "video" },
      apiKey: "relay-key"
    } as unknown as StoredCustomProvider;
    mocks.getSettings.mockResolvedValue(settings({
      activeCustomProviderId: "relay-video",
      customProviders: [videoRelay]
    }));

    await expect(runCanvasAgent(baseArgs())).rejects.toThrow("当前中转无法生成图片，请在接口设置中选择图片服务");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("未知绘图价格时提示按实际扣费", async () => {
    mocks.getSettings.mockResolvedValue(settings({ apiKey: "grsai-key", providerId: "grsai" }));

    const result = await runCanvasAgent(baseArgs({ request: "一只猫" }));

    expect(result.plan?.target.provider).toBe("grsai");
    expect(result.plan?.target.unitPrice).toBeNull();
    expect(getPlanPrice(result.plan!)).toBe("绘图价格未知");
  });
});

describe("确认后的任务提交", () => {
  beforeEach(() => {
    mocks.getSettings.mockReset();
    mocks.createJobs.mockReset();
  });

  it("图生图方案按提示词逐张创建任务并绑定参考图", async () => {
    mocks.createJobs.mockResolvedValue([{ id: "job-a" }, { id: "job-b" }]);

    const result = await submitCanvasPlan(plan({
      source,
      target: { model: "gpt-image-2", provider: "duomi", customProviderId: "relay-1", unitPrice: 0.12 }
    }));

    expect(result).toEqual({ jobIds: ["job-a", "job-b"] });
    expect(mocks.createJobs).toHaveBeenCalledExactlyOnceWith(
      "folder-1",
      {
        mode: "image-to-image",
        prompt: "猫",
        count: 2,
        model: "gpt-image-2",
        customProviderId: "relay-1",
        size: "1:1",
        ...dimensionsFromSize("1:1"),
        inputImageUrls: [source.url],
        strength: 0.55
      },
      { prompts: ["猫", "狗"], expectedProvider: "duomi" }
    );
  });

  it("纯文字方案不携带参考图参数", async () => {
    mocks.createJobs.mockResolvedValue([{ id: "job-a" }, { id: "job-b" }]);

    await submitCanvasPlan(plan({ size: "auto" }));

    expect(mocks.createJobs).toHaveBeenCalledWith(
      "folder-1",
      expect.objectContaining({ mode: "text-to-image", inputImageUrls: [], strength: undefined, size: "auto" }),
      { prompts: ["猫", "狗"], expectedProvider: "duomi" }
    );
  });

  it("绘图服务在确认前被切换时拒绝入队", async () => {
    mocks.createJobs.mockRejectedValueOnce(new Error("绘图服务已切换，请重新生成方案"));

    await expect(submitCanvasPlan(plan())).rejects.toThrow("绘图服务已切换，请重新生成方案");
  });
});

describe("画布图片与报价", () => {
  const job = {
    id: "job-1",
    prompt: "猫",
    model: "gpt-image-2",
    outputImageUrl: "https://cdn.example/b.png",
    outputImageUrls: ["https://cdn.example/a.png", "https://cdn.example/b.png"],
    outputAssets: [
      { kind: "image", url: "https://cdn.example/c.png" },
      { kind: "video", url: "https://cdn.example/v.mp4" }
    ]
  } as DrawJob;

  it("合并历史成图与资产图片，去重并排除视频", () => {
    expect(getCanvasImages(job)).toEqual([
      { jobId: "job-1", url: "https://cdn.example/a.png", prompt: "猫", version: 1 },
      { jobId: "job-1", url: "https://cdn.example/b.png", prompt: "猫", version: 2 },
      { jobId: "job-1", url: "https://cdn.example/c.png", prompt: "猫", version: 3 }
    ]);
  });

  it("本地模拟免费，其余方案按单价乘以张数估算", () => {
    expect(getPlanPrice(plan({ target: { model: "gpt-image-2", provider: "mock", unitPrice: 0 } }))).toBe("本地模拟 · 免费");
    expect(getPlanPrice(plan({ prompts: ["猫", "狗", "鸟"] }))).toContain("预计绘图费用");
    expect(getPlanPrice(plan({ target: { model: "gpt-image-2", provider: "grsai", unitPrice: null } }))).toBe("绘图价格未知");
  });
});
