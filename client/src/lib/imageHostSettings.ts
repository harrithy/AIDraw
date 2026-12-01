import { DEFAULT_IMAGE_HOST_URL, isDefaultImageHost, normalizeImageHostUrl, type ImageHostSettings } from "./imageHostConfig";

const IMAGE_HOST_SETTINGS_KEY = "aidraw-image-host-settings-v1";

const defaultSettings: ImageHostSettings = { url: DEFAULT_IMAGE_HOST_URL, authCode: "", token: "" };

const normalizeSettings = ({ url, authCode, token }: ImageHostSettings): ImageHostSettings => {
  const normalized = { url: normalizeImageHostUrl(url), authCode: authCode.trim(), token: token.trim() };
  if (normalized.authCode && normalized.token) throw new Error("请只填写认证码或 API Token 中的一项。");
  if (normalized.token && !/^[\x21-\x7e]+$/.test(normalized.token)) {
    throw new Error("API Token 只能包含不带空格的英文字符、数字和符号。");
  }
  if (isDefaultImageHost({ ...defaultSettings, url: normalized.url })) {
    if (normalized.authCode || normalized.token) throw new Error("请填写需要认证的自定义图床地址。");
    return { ...defaultSettings };
  }
  return normalized;
};

export const getImageHostSettings = (): ImageHostSettings => {
  try {
    const raw = window.localStorage.getItem(IMAGE_HOST_SETTINGS_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Partial<ImageHostSettings> | null;
      if (typeof stored?.url === "string") {
        return normalizeSettings({
          url: stored.url,
          authCode: typeof stored.authCode === "string" ? stored.authCode : "",
          token: typeof stored.token === "string" ? stored.token : ""
        });
      }
    }
  } catch {
    // 浏览器存储不可用或历史值无效时，继续使用默认图床。
  }
  return { ...defaultSettings };
};

export const saveImageHostSettings = (draft: ImageHostSettings): ImageHostSettings => {
  const settings = normalizeSettings(draft);
  if (settings.url === DEFAULT_IMAGE_HOST_URL) {
    window.localStorage.removeItem(IMAGE_HOST_SETTINGS_KEY);
  } else {
    window.localStorage.setItem(IMAGE_HOST_SETTINGS_KEY, JSON.stringify(settings));
  }
  return settings;
};
