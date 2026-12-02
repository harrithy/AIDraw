import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFileFromMediaUrl, getMediaProxyUrl, uploadMediaToHost, uploadMediaUrlToHost } from "@/lib/imageHost";
import { readLocalImage, saveLocalImage } from "@/lib/localImages";

vi.mock("@/lib/localImages", () => ({ readLocalImage: vi.fn(), saveLocalImage: vi.fn() }));

describe("imageHost 媒体上传", () => {
  beforeEach(() => {
    vi.mocked(readLocalImage).mockResolvedValue(undefined);
    vi.mocked(saveLocalImage).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("使用浏览器中的图片字节构建文件，不会读取受限图床链接", async () => {
    const remoteUrl = "https://restricted.example.com/file/result.webp";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(readLocalImage).mockResolvedValue(new Blob(["image-data"], { type: "image/webp" }));

    const file = await createFileFromMediaUrl(remoteUrl, "job-1", "image");

    expect(readLocalImage).toHaveBeenCalledWith(remoteUrl);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(file).toMatchObject({ name: "aidraw-job-1.webp", type: "image/webp" });
    expect(await file.text()).toBe("image-data");
  });

  it("媒体读取返回无类型二进制时，用图片后缀保留本地预览的格式", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(new Blob(["image-data"], { type: "application/octet-stream" }))
    ));

    const file = await createFileFromMediaUrl("https://cdn.example.com/image.webp", "job-1", "image");

    expect(file).toMatchObject({ name: "aidraw-job-1.webp", type: "image/webp" });
  });

  it("把 MP4 远程结果转换为可上传的视频文件", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(["video-data"], { type: "video/mp4" }))
    });
    vi.stubGlobal("fetch", fetchMock);

    const file = await createFileFromMediaUrl("https://cdn.example.com/result.mp4", "job-1", "video");

    expect(file.name).toBe("aidraw-job-1.mp4");
    expect(file.type).toBe("video/mp4");
  });

  it("读取远程媒体时通过同源代理地址请求（绕过 CORS）", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(["video-data"], { type: "video/mp4" }))
    });
    vi.stubGlobal("fetch", fetchMock);

    await createFileFromMediaUrl("https://cdn.example.com/result.mp4", "job-3", "video");

    expect(fetchMock).toHaveBeenCalledWith(
      `${window.location.origin}/api/media-proxy?url=${encodeURIComponent("https://cdn.example.com/result.mp4")}`,
      { cache: "no-store" }
    );
  });

  it("无文件后缀且返回二进制流时使用任务的预期媒体类型", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        blob: () => Promise.resolve(new Blob(["video-data"], { type: "application/octet-stream" }))
      })
    );

    const file = await createFileFromMediaUrl("https://cdn.example.com/signed-result?token=1", "job-2", "video");

    expect(file.name).toBe("aidraw-job-2.mp4");
    expect(file.type).toBe("video/mp4");
  });

  it("通过原有图床代理上传视频文件", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([{ src: "/uploads/result.mp4" }])
    });
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["video-data"], "result.mp4", { type: "video/mp4" });

    const url = await uploadMediaToHost(file);

    expect(url).toBe("https://image.harrio.xyz/uploads/result.mp4");
    expect(fetchMock).toHaveBeenCalledWith(
      "/image-upload/upload",
      expect.objectContaining({ method: "POST", body: expect.any(FormData) })
    );
    expect(saveLocalImage).not.toHaveBeenCalled();
  });

  it("给自定义图床根地址补上上传路径，用认证码上传并补全返回的相对地址", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([{ src: "/file/reference.png" }])
    });
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["image-data"], "reference.png", { type: "image/png" });

    await expect(uploadMediaToHost(file, {
      url: "https://imgbed.example.com/",
      authCode: "a+/b",
      token: ""
    })).resolves.toBe("https://imgbed.example.com/file/reference.png");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://imgbed.example.com/upload?authCode=a%2B%2Fb",
      {
        method: "POST",
        body: expect.any(FormData),
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer"
      }
    );
    expect(fetchMock.mock.calls[0]?.[1].body.get("file")).toMatchObject({ name: "reference.png" });
    expect(saveLocalImage).toHaveBeenCalledWith("https://imgbed.example.com/file/reference.png", file);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("保留完整上传地址和查询参数，并支持 Bearer Token 和公开链接", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        src: "/file/reference.png",
        publicUrl: "https://cdn.example.com/reference.png"
      })
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(uploadMediaToHost(new File(["image-data"], "reference.png"), {
      url: "https://imgbed.example.com/api/files?responseFormat=object",
      authCode: "",
      token: "upload-token"
    })).resolves.toBe("https://cdn.example.com/reference.png");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://imgbed.example.com/api/files?responseFormat=object",
      expect.objectContaining({ headers: { Authorization: "Bearer upload-token" } })
    );
    const [cachedUrl, cachedBlob] = vi.mocked(saveLocalImage).mock.calls[0];
    expect(cachedUrl).toBe("https://cdn.example.com/reference.png");
    expect(cachedBlob.type).toBe("image/png");
    expect(await cachedBlob.text()).toBe("image-data");
  });

  it("图床上传成功但本地缓存失败时提示用户", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([{ src: "/file/reference.png" }])));
    vi.mocked(saveLocalImage).mockRejectedValue(new DOMException("Storage quota", "QuotaExceededError"));
    const file = new File(["image-data"], "reference.png", { type: "image/png" });

    await expect(uploadMediaToHost(file)).rejects.toThrow("图床已上传图片，但无法保存在当前浏览器");
  });

  it("自定义图床返回纯文本 401 时提示检查上传凭据", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Unauthorized", { status: 401 })));

    await expect(uploadMediaToHost(new File(["image-data"], "reference.png"), {
      url: "https://imgbed.example.com",
      authCode: "",
      token: ""
    })).rejects.toThrow("请检查认证码或 API Token 的上传权限");
    expect(saveLocalImage).not.toHaveBeenCalled();
  });

  it("拒绝非 HTTP 图片链接或不完整的成功响应", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([null, { src: "javascript:invalid" }, { url: "?authCode=private" }])
    }));

    await expect(uploadMediaToHost(new File(["image-data"], "reference.png"), {
      url: "https://imgbed.example.com",
      authCode: "",
      token: ""
    })).rejects.toThrow("未返回可用的图片或视频地址");
  });

  it("由服务端直接转存远程视频，浏览器只发送媒体地址", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        url: "https://image.harrio.xyz/uploads/result.mp4",
        originalName: "aidraw-job-4.mp4",
        mimeType: "video/mp4",
        byteSize: 6_268_910
      })
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await uploadMediaUrlToHost("https://cdn.example.com/result.mp4", "job-4", "video");

    expect(result.byteSize).toBe(6_268_910);
    expect(fetchMock).toHaveBeenCalledWith("/api/media-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaUrl: "https://cdn.example.com/result.mp4",
        jobId: "job-4",
        expectedKind: "video"
      })
    });
  });

  it("展示服务端转存失败的具体原因", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        json: () => Promise.resolve({ error: "图床上传失败：文件类型不受支持" })
      })
    );

    await expect(
      uploadMediaUrlToHost("https://cdn.example.com/result.mp4", "job-error", "video")
    ).rejects.toThrow("图床上传失败：文件类型不受支持");
  });

  it("getMediaProxyUrl：浏览器环境把 http(s) 地址转换为同源代理地址", () => {
    const proxied = getMediaProxyUrl("https://cdn.example.com/video.mp4");
    expect(proxied).toBe(`${window.location.origin}/api/media-proxy?url=${encodeURIComponent("https://cdn.example.com/video.mp4")}`);
  });

  it("getMediaProxyUrl：非 http(s) 地址原样返回", () => {
    expect(getMediaProxyUrl("data:video/mp4;base64,xxx")).toBe("data:video/mp4;base64,xxx");
    expect(getMediaProxyUrl("not-a-url")).toBe("not-a-url");
  });
});
