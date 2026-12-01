export const DEFAULT_IMAGE_HOST_URL = "https://image.harrio.xyz";

export type ImageHostSettings = {
  url: string;
  authCode: string;
  token: string;
};

export const normalizeImageHostUrl = (value: string): string => {
  const input = value.trim();
  if (!input) return DEFAULT_IMAGE_HOST_URL;

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("请输入有效的 HTTPS 图床地址");
  }

  if (!/^https:\/\//i.test(input) || url.protocol !== "https:" || url.username || url.password || url.href.includes("#")) {
    throw new Error("请输入 HTTPS 图床地址，地址中不能包含账号、密码或锚点");
  }
  if ([...url.searchParams.keys()].some((key) => key.toLowerCase() === "authcode")) {
    throw new Error("请把 authCode 填在图床认证码栏");
  }
  return url.pathname === "/" && !url.search ? url.origin : url.toString();
};

export const getImageUploadEndpoint = (value: string): URL => {
  const endpoint = new URL(normalizeImageHostUrl(value));
  if (endpoint.pathname === "/") endpoint.pathname = "/upload";
  return endpoint;
};

export const isDefaultImageHost = ({ url, authCode, token }: ImageHostSettings) =>
  !authCode && !token && getImageUploadEndpoint(url).href === `${DEFAULT_IMAGE_HOST_URL}/upload`;

export const extractUploadedImageUrl = (payload: unknown, endpoint: URL): string | null => {
  const entries: unknown[] = Array.isArray(payload) ? payload : [payload];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const { publicUrl, src, url } = entry as Record<string, unknown>;
    for (const value of [publicUrl, src, url]) {
      if (typeof value !== "string") continue;
      const path = value.trim();
      if (!path || path.startsWith("?") || path.startsWith("#")) continue;
      try {
        const mediaUrl = new URL(path, endpoint);
        if (
          (mediaUrl.protocol === "https:" || mediaUrl.protocol === "http:") &&
          !mediaUrl.username && !mediaUrl.password
        ) {
          return mediaUrl.href;
        }
      } catch {
        continue;
      }
    }
  }
  return null;
};
