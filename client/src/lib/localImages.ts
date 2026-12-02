import { LOCAL_IMAGE_STORE, openDb } from "./storage/database";

const writeLocalImage = async (url: string, blob: Blob, replace: boolean): Promise<void> => {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(LOCAL_IMAGE_STORE, "readwrite");
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("本地图片数据库写入已中止"));
    const store = transaction.objectStore(LOCAL_IMAGE_STORE);
    if (replace) store.put(blob, url);
    else store.add(blob, url);
  });
};

/** 按图床返回的地址保存原始图片。任务和素材记录仍保存同一个远程地址。 */
export const saveLocalImage = (url: string, blob: Blob): Promise<void> =>
  writeLocalImage(url, blob, true);

/** 查询已有的本地副本。用 data: 或 blob: 地址展示的图片可直接读取。 */
export const canReadLocalImage = (url: string): boolean =>
  /^https?:\/\//i.test(url) && typeof indexedDB !== "undefined";

export const readLocalImage = async (url: string): Promise<Blob | undefined> => {
  if (!canReadLocalImage(url)) return undefined;
  const db = await openDb();
  return new Promise<Blob | undefined>((resolve, reject) => {
    const transaction = db.transaction(LOCAL_IMAGE_STORE, "readonly");
    const request = transaction.objectStore(LOCAL_IMAGE_STORE).get(url);
    request.onsuccess = () => resolve(request.result as Blob | undefined);
    request.onerror = () => reject(request.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("本地图片数据库读取已中止"));
  });
};

const pendingLegacyCopies = new Map<string, Promise<void>>();
const MAX_LEGACY_COPY_BYTES = 25 * 1024 * 1024;

const copyReadableImage = async (url: string) => {
  try {
    if (await readLocalImage(url)) return;
    const response = await fetch(url, {
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok || Number(response.headers.get("content-length")) > MAX_LEGACY_COPY_BYTES) return;
    const blob = await response.blob();
    // 远程 SVG 仍走原链接，避免为外部文档创建同源的可执行地址。
    if (!blob.size || blob.size > MAX_LEGACY_COPY_BYTES ||
      !blob.type.startsWith("image/") || blob.type.split(";")[0].trim() === "image/svg+xml") return;
    await writeLocalImage(url, blob, false);
  } catch {
    // 补存失败时保留已有的预览体验，包括并发上传刚保存了同一地址的情况。
  }
};

/** 打开旧图预览后，尽力为浏览器可读的远程图片保存本地副本。 */
export const cacheReadableImage = (url: string): Promise<void> => {
  if (!canReadLocalImage(url)) return Promise.resolve();
  const pending = pendingLegacyCopies.get(url);
  if (pending) return pending;
  const copy = copyReadableImage(url).finally(() => pendingLegacyCopies.delete(url));
  pendingLegacyCopies.set(url, copy);
  return copy;
};
