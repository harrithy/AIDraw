import { getLocalImagePreview } from "./localImagePreview";
import { readLocalImage } from "./localImages";

/**
 * 根据 Content-Type 推断文件扩展名
 * 从 response blob 的 MIME 类型反推后缀
 */
const contentTypeToExtension = (contentType: string, mediaKind: "image" | "video") => {
  if (contentType.includes("mp4")) return "mp4";
  if (contentType.includes("video")) return "mp4";
  if (contentType.includes("svg")) return "svg";
  if (contentType.includes("jpeg")) return "jpg";
  if (contentType.includes("png")) return "png";
  if (contentType.includes("webp")) return "webp";
  if (contentType.includes("gif")) return "gif";
  if (contentType.includes("avif")) return "avif";
  return mediaKind === "video" ? "mp4" : "png";
};

/**
 * 从媒体 URL 中提取文件扩展名
 * 例如 `https://example.com/video.mp4?token=123` → `mp4`
 */
const getExtensionFromUrl = (imageUrl: string, mediaKind: "image" | "video") => {
  try {
    const extension = new URL(imageUrl).pathname.match(/\.([a-z0-9]+)$/i)?.[1];
    return extension ? extension.toLowerCase() : mediaKind === "video" ? "mp4" : "png";
  } catch {
    return mediaKind === "video" ? "mp4" : "png";
  }
};

/**
 * 清理文件名，替换非法字符为空格
 * Windows/Mac/Linux 文件名都不能包含 < > : " / \\ | ? * 和控制字符
 */
const sanitizeFileName = (value: string) => {
  const cleaned = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned.slice(0, 80) || "aidraw-image";
};

/**
 * 触发浏览器下载
 * 创建一个隐藏的 `<a>` 标签并模拟点击，下载完成后自动清理
 * @param href - 下载链接（blob URL 或 data URL）
 * @param fileName - 下载文件名
 * @param openInNewTab - 是否在新标签页打开（用于无法直接下载的场景）
 */
const triggerDownload = (href: string, fileName: string, openInNewTab = false) => {
  const link = document.createElement("a");
  link.href = href;
  link.download = fileName;
  if (openInNewTab) {
    link.target = "_blank";
    link.rel = "noreferrer";
  }
  document.body.appendChild(link);
  link.click();
  link.remove();
};

/**
 * 下载 AI 生成的图片到本地
 * 优先读取本地副本。无副本时沿用远程下载，失败时退回浏览器默认下载。
 * @param imageUrl - 图片的远程 URL
 * @param prompt - 原始提示词（用作文件名的一部分）
 */
export const downloadImage = async (
  imageUrl: string,
  prompt: string,
  mediaKind: "image" | "video" = "image"
) => {
  const baseName = sanitizeFileName(`AIDraw ${prompt}`);
  const fallbackName = `${baseName}.${getExtensionFromUrl(imageUrl, mediaKind)}`;

  try {
    let blob = mediaKind === "image" ? await readLocalImage(imageUrl).catch(() => undefined) : undefined;
    if (!blob) {
      const response = await fetch(imageUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      blob = await response.blob();
    }
    const extension = contentTypeToExtension(blob.type, mediaKind);
    const objectUrl = URL.createObjectURL(blob);
    triggerDownload(objectUrl, `${baseName}.${extension}`);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  } catch {
    // 跨域图片可能不允许转为 blob，失败时退回浏览器默认下载或新标签打开。
    triggerDownload(imageUrl, fallbackName, true);
  }
};

/** 在用户点击时先创建标签页，再在标签页内显示本地图片。 */
export const openImageInNewTab = async (imageUrl: string, name: string) => {
  const tab = window.open("about:blank", "_blank");
  if (!tab) return;
  tab.opener = null;
  const preview = tab.document;

  const localImage = await readLocalImage(imageUrl)
    .then((blob) => blob ? getLocalImagePreview(blob) : undefined)
    .catch(() => undefined);
  if (tab.closed) return;

  if (!localImage) {
    if (!/^https?:\/\//i.test(imageUrl)) {
      tab.close();
      return;
    }
    const link = preview.createElement("a");
    link.href = imageUrl;
    link.rel = "noreferrer";
    preview.body.append(link);
    link.click();
    return;
  }

  const previewWindow = preview.defaultView;
  if (!previewWindow) return;
  const objectUrl = previewWindow.URL.createObjectURL(localImage);
  previewWindow.addEventListener("pagehide", () => previewWindow.URL.revokeObjectURL(objectUrl), { once: true });
  preview.title = name;
  const image = preview.createElement("img");
  image.alt = name;
  image.src = objectUrl;
  image.style.maxWidth = "100%";
  preview.body.append(image);
};
