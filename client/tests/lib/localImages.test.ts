import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cacheReadableImage, readLocalImage, saveLocalImage } from "@/lib/localImages";
import { LOCAL_IMAGE_STORE, openDb } from "@/lib/storage/database";

vi.mock("@/lib/storage/database", () => ({
  LOCAL_IMAGE_STORE: "localImages",
  openDb: vi.fn()
}));

const hostedUrl = "https://images.example.test/gallery/old.png";
const localImages = new Map<string, Blob>();

const mockDb = {
  transaction: vi.fn((_name: string, _mode: IDBTransactionMode) => {
    const transaction = {
      oncomplete: undefined as (() => void) | undefined,
      onabort: undefined as (() => void) | undefined,
      error: null as DOMException | null,
      objectStore: () => ({
        get: (url: string) => {
          const request = { result: localImages.get(url), onsuccess: undefined as (() => void) | undefined };
          queueMicrotask(() => request.onsuccess?.());
          return request;
        },
        put: (blob: Blob, url: string) => {
          localImages.set(url, blob);
          queueMicrotask(() => transaction.oncomplete?.());
        },
        add: (blob: Blob, url: string) => {
          const request = { onerror: undefined as (() => void) | undefined };
          queueMicrotask(() => {
            if (localImages.has(url)) {
              transaction.error = new DOMException("Image already exists", "ConstraintError");
              request.onerror?.();
              transaction.onabort?.();
              return;
            }
            localImages.set(url, blob);
            transaction.oncomplete?.();
          });
          return request;
        }
      })
    };
    return transaction;
  })
};

describe("旧图片本地副本", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    localImages.clear();
    fetchMock.mockReset();
    mockDb.transaction.mockClear();
    vi.stubGlobal("indexedDB", {});
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(openDb).mockResolvedValue(mockDb as unknown as IDBDatabase);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("以无凭据请求补存可读取的旧图，下一次读取使用本地原始内容", async () => {
    fetchMock.mockResolvedValue(new Response(new Blob(["old PNG"], { type: "image/png" })));

    await cacheReadableImage(hostedUrl);
    const persisted = await readLocalImage(hostedUrl);

    expect(fetchMock).toHaveBeenCalledWith(hostedUrl, expect.objectContaining({
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer"
    }));
    expect(persisted?.type).toBe("image/png");
    expect(await persisted?.text()).toBe("old PNG");
    await cacheReadableImage(hostedUrl);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("保留已有的原始上传副本", async () => {
    const uploaded = new Blob(["uploaded JPEG"], { type: "image/jpeg" });
    await saveLocalImage(hostedUrl, uploaded);

    await cacheReadableImage(hostedUrl);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await readLocalImage(hostedUrl)).toEqual(uploaded);
  });

  it.each([
    { status: 403, contentType: "image/png" },
    { status: 200, contentType: "text/html" },
    { status: 200, contentType: "image/svg+xml" }
  ])("拒绝存储 HTTP $status 返回的 $contentType 内容", async ({ status, contentType }) => {
    fetchMock.mockResolvedValue(new Response("blocked or not an image", {
      status,
      headers: { "Content-Type": contentType }
    }));

    await expect(cacheReadableImage(hostedUrl)).resolves.toBeUndefined();
    expect(await readLocalImage(hostedUrl)).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockDb.transaction).not.toHaveBeenCalledWith(LOCAL_IMAGE_STORE, "readwrite");
  });

  it("浏览器拒绝跨域读取时保留旧图链接，无额外网络请求", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(cacheReadableImage(hostedUrl)).resolves.toBeUndefined();
    expect(await readLocalImage(hostedUrl)).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("超过 25 MiB 的旧图继续用原链接，跳过补存", async () => {
    const response = new Response(new Blob(["image"], { type: "image/png" }), {
      headers: { "Content-Length": String(26 * 1024 * 1024) }
    });
    const readBody = vi.spyOn(response, "blob");
    fetchMock.mockResolvedValue(response);

    await cacheReadableImage(hostedUrl);
    expect(readBody).not.toHaveBeenCalled();
    expect(await readLocalImage(hostedUrl)).toBeUndefined();
  });

  it("合并并发补存，在读取期间完成的原始上传优先保留", async () => {
    let resolveFetch!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise((resolve) => { resolveFetch = resolve; }));

    const first = cacheReadableImage(hostedUrl);
    const second = cacheReadableImage(hostedUrl);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const uploaded = new Blob(["uploaded content"], { type: "image/png" });
    await saveLocalImage(hostedUrl, uploaded);
    resolveFetch(new Response(new Blob(["remote content"], { type: "image/png" })));

    await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await (await readLocalImage(hostedUrl))?.text()).toBe("uploaded content");
  });

  it("只补存 HTTP(S) 历史链接", async () => {
    await cacheReadableImage("blob:https://app.example.test/photo");
    await cacheReadableImage("data:image/png;base64,AAAA");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockDb.transaction).not.toHaveBeenCalled();
  });
});
