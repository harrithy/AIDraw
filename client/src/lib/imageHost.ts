import { extractUploadedImageUrl, getImageUploadEndpoint, isDefaultImageHost, type ImageHostSettings } from "./imageHostConfig";
import { getImageHostSettings } from "./imageHostSettings";
import { readLocalImage, saveLocalImage } from "./localImages";

const IMAGE_UPLOAD_PROXY_PATH = "/image-upload/upload";
const MEDIA_PROXY_PATH = "/api/media-proxy";

/**
 * 把远程媒体地址转换为同源代理地址，绕过浏览器 CORS 限制。
 * 本地开发由 vite 中间件处理，生产由 Vercel serverless（api/media-proxy.ts）处理。
 */
export const getMediaProxyUrl = (mediaUrl: string) => {
  try {
    const url = new URL(mediaUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return mediaUrl;
  } catch {
    return mediaUrl;
  }
  if (typeof window !== "undefined") {
    return `${window.location.origin}${MEDIA_PROXY_PATH}?url=${encodeURIComponent(mediaUrl)}`;
  }
  return mediaUrl;
};

type MediaKind = "image" | "video";

const imageMimeTypesByExtension = new Map([
  ["avif", "image/avif"],
  ["bmp", "image/bmp"],
  ["gif", "image/gif"],
  ["ico", "image/x-icon"],
  ["jpeg", "image/jpeg"],
  ["jpg", "image/jpeg"],
  ["png", "image/png"],
  ["svg", "image/svg+xml"],
  ["webp", "image/webp"]
]);

const getUploadedImageBlob = (file: File): Blob | undefined => {
  if (file.type.startsWith("image/")) return file;
  if (file.type && file.type !== "application/octet-stream" && file.type !== "binary/octet-stream") return undefined;

  const extension = file.name.match(/\.([a-z]+)$/i)?.[1].toLowerCase();
  const mimeType = extension && imageMimeTypesByExtension.get(extension);
  return mimeType ? new Blob([file], { type: mimeType }) : undefined;
};

export type HostedRemoteMedia = {
  url: string;
  originalName: string;
  mimeType: string;
  byteSize: number;
};

const getErrorMessage = (payload: unknown, fallback: string) => {
  const data = payload as {
    error?: string | { code?: string; message?: string; type?: string };
    message?: string;
    msg?: string;
    data?: { description?: string; msg?: string };
  } | null;
  const apiError = data?.error;
  const message = [
    typeof apiError === "string" ? apiError : apiError?.message,
    data?.message,
    data?.data?.msg,
    data?.data?.description,
    data?.msg
  ].find((value) => typeof value === "string" && value.trim());
  const details = apiError && typeof apiError === "object" ? [apiError.code, apiError.type].filter(Boolean).join(" / ") : "";
  if (message && details) return `${message}（${details}）`;
  return message ?? fallback;
};

/** 上传本地媒体，将图片原始字节保存在本机，并返回接口使用的图床地址。 */
export const uploadMediaToHost = async (file: File, settings = getImageHostSettings()) => {
  const endpoint = getImageUploadEndpoint(settings.url);
  const useDefault = isDefaultImageHost(settings);
  const body = new FormData();
  body.append("file", file);

  try {
    const response = useDefault
      ? await fetch(IMAGE_UPLOAD_PROXY_PATH, { method: "POST", body })
      : await uploadToCustomHost(endpoint, body, settings);
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const reason = !useDefault && (response.status === 401 || response.status === 403)
        ? "图床拒绝上传，请检查认证码或 API Token 的上传权限"
        : `图床上传失败：HTTP ${response.status}`;
      throw new Error(getErrorMessage(payload, reason));
    }
    const url = extractUploadedImageUrl(payload, endpoint);
    if (!url) throw new Error("图床上传成功，但未返回可用的图片或视频地址");
    const localImage = getUploadedImageBlob(file);
    if (localImage) {
      try {
        await saveLocalImage(url, localImage);
      } catch (cause) {
        throw new Error("图床已上传图片，但无法保存在当前浏览器。请检查浏览器存储空间后重试", { cause });
      }
    }
    return url;
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(useDefault
        ? "上传到默认图床失败，请检查网络连接或图床状态"
        : "无法连接自定义图床，请检查上传接口地址、跨域上传设置和重定向");
    }
    throw error;
  }
};

const uploadToCustomHost = (endpoint: URL, body: FormData, { authCode, token }: ImageHostSettings) => {
  const requestUrl = new URL(endpoint);
  if (authCode) requestUrl.searchParams.set("authCode", authCode);

  return fetch(requestUrl.href, {
    method: "POST",
    body,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {})
  });
};

/** 让同源服务端把远程媒体直接转存到图床，浏览器不再中转大文件。 */
export const uploadMediaUrlToHost = async (
  mediaUrl: string,
  jobId: string,
  expectedKind: MediaKind
): Promise<HostedRemoteMedia> => {
  try {
    const response = await fetch("/api/media-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mediaUrl, jobId, expectedKind })
    });
    const payload = (await response.json().catch(() => null)) as Partial<HostedRemoteMedia> | null;
    if (!response.ok) {
      throw new Error(getErrorMessage(payload, `远程媒体上传失败：HTTP ${response.status}`));
    }
    if (
      typeof payload?.url !== "string" ||
      typeof payload.originalName !== "string" ||
      typeof payload.mimeType !== "string" ||
      typeof payload.byteSize !== "number"
    ) {
      throw new Error("远程媒体上传成功，但返回结果不完整");
    }
    return payload as HostedRemoteMedia;
  } catch (error) {
    if (error instanceof TypeError) throw new Error("远程媒体上传服务暂时不可用");
    throw error;
  }
};

const mediaExtensionFromType = (mimeType: string, mediaUrl: string) => {
  if (mimeType.includes("webm")) return "webm";
  if (mimeType.includes("quicktime")) return "mov";
  if (mimeType.includes("mp4") || mimeType.startsWith("video/")) return "mp4";
  if (mimeType.includes("jpeg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("gif")) return "gif";
  if (mimeType.includes("svg")) return "svg";
  if (mimeType.includes("avif")) return "avif";
  if (mimeType.includes("png")) return "png";

  try {
    const extension = new URL(mediaUrl).pathname.match(/\.([a-z0-9]+)$/i)?.[1];
    if (extension) return extension.toLowerCase();
  } catch {
    // URL 已由调用方提供；解析失败时使用媒体类型的默认扩展名。
  }
  return "png";
};

const resolveMediaKind = (mimeType: string, mediaUrl: string, expectedKind: MediaKind) => {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType && mimeType !== "application/octet-stream" && mimeType !== "binary/octet-stream") return null;

  let extension = "";
  try {
    extension = new URL(mediaUrl).pathname.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? "";
  } catch {
    extension = "";
  }
  if (["mp4", "webm", "mov"].includes(extension)) return "video";
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "avif"].includes(extension)) return "image";
  return expectedKind;
};

/** 优先用本地图片副本构建上传文件，也可以从原媒体链接读取。 */
export const createFileFromMediaUrl = async (mediaUrl: string, jobId: string, expectedKind: MediaKind) => {
  try {
    let blob = expectedKind === "image" ? await readLocalImage(mediaUrl).catch(() => undefined) : undefined;
    if (!blob) {
      // 禁用浏览器缓存，避免部署路由修复后仍复用此前误返回的 index.html。
      const response = await fetch(getMediaProxyUrl(mediaUrl), { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      blob = await response.blob();
    }
    const mediaKind = resolveMediaKind(blob.type, mediaUrl, expectedKind);
    if (!mediaKind) throw new Error("返回内容不是图片或视频");

    const mimeType = blob.type.startsWith(`${mediaKind}/`)
      ? blob.type
      : mediaKind === "video"
        ? "video/mp4"
        : imageMimeTypesByExtension.get(mediaExtensionFromType("", mediaUrl)) ?? "image/png";
    const extension = mediaExtensionFromType(mimeType, mediaUrl);
    const safeJobId = jobId.replace(/[^a-z0-9_-]/gi, "-") || "media";
    return new File([blob], `aidraw-${safeJobId}.${extension}`, { type: mimeType });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error("读取最新媒体失败：远程服务器可能不允许浏览器跨域读取该文件");
    }
    throw new Error(`读取最新媒体失败：${error instanceof Error ? error.message : "未知错误"}`);
  }
};
