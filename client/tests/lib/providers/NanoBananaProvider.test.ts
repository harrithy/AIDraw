import { afterEach, describe, expect, it, vi } from "vitest";
import type { DrawJob } from "@/types";
import { getProvider, resolveProviderId } from "@/lib/providers/providerRegistry";
import type { StoredSettings } from "@/lib/providers/types";

const settings: StoredSettings = {
  providerId: "duomi", model: "gemini-nano-banana-3", apiKey: "test-key", baseUrl: "https://duomi.example.test"
};

afterEach(() => vi.unstubAllGlobals());

describe("多米 Nano Banana 3", () => {
  it.each([
    { route: "nano-banana", images: [] },
    { route: "nano-banana-edit", images: ["https://media.example.test/reference.png"] }
  ])("通过 $route 提交准确的模型 ID 并查询出图", async ({ route, images }) => {
    // 用固定的远程回执检查适配器实际发送的内容和轮询地址。
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ code: 200, data: { task_id: "banana-3" } }))
      .mockResolvedValueOnce(Response.json({ code: 200, data: { state: "succeeded", data: { images: [{ url: "https://media.example.test/result.png" }] } } }));
    vi.stubGlobal("fetch", fetchMock);
    const job: DrawJob = {
      id: "job", folderId: "canvas", status: "pending", mode: images.length ? "image-to-image" : "text-to-image",
      prompt: "天台海报", negativePrompt: "", model: settings.model, inputImageUrls: images, size: "3:2", imageSize: "2K",
      width: 1024, height: 683, thinking: "high", count: 1, orderIndex: 0, posX: 0, posY: 0, createdAt: "", updatedAt: ""
    };
    const providerId = resolveProviderId(job, settings);
    expect(providerId).toBe("nano-banana");
    const provider = getProvider(providerId);
    const created = await provider.createTask(job, settings);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(settings.baseUrl + "/api/gemini/" + route);
    expect(JSON.parse(String(init?.body))).toEqual({
      model: "gemini-nano-banana-3", prompt: job.prompt, image_size: "2K", aspect_ratio: "3:2",
      ...(images.length ? { image_urls: images } : { oversea: false })
    });
    expect(created.queryUrl).toBe(settings.baseUrl + "/api/gemini/nano-banana/banana-3");
    expect(await provider.queryTask(created.taskId, { ...job, queryUrl: created.queryUrl }, settings))
      .toMatchObject({ state: "succeeded", imageUrl: "https://media.example.test/result.png" });
  });
});
