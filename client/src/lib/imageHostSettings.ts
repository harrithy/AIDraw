import { DEFAULT_IMAGE_HOST_URL, isDefaultImageHost, normalizeImageHostUrl, type ImageHostSettings } from "./imageHostConfig";
import { createId } from "./storage/helpers";

const LEGACY_SETTINGS_KEY = "aidraw-image-host-settings-v1";
const IMAGE_HOST_PROFILES_KEY = "aidraw-image-host-profiles-v2";
const IMAGE_HOST_PROFILES_EVENT = "aidraw:image-host-profiles";
const LEGACY_PROFILE_ID = "legacy-custom";
export const BUILT_IN_IMAGE_HOST_ID = "builtin";

export type ImageHostProfileDraft = ImageHostSettings & { name: string };
export type ImageHostProfile = ImageHostProfileDraft & { id: string };
export type ImageHostProfiles = { profiles: ImageHostProfile[]; activeProfileId: string };

const defaultSettings: ImageHostSettings = { url: DEFAULT_IMAGE_HOST_URL, authCode: "", token: "" };
const builtInProfile: ImageHostProfile = { ...defaultSettings, id: BUILT_IN_IMAGE_HOST_ID, name: "内置图床" };
const builtInProfiles: ImageHostProfiles = { profiles: [builtInProfile], activeProfileId: BUILT_IN_IMAGE_HOST_ID };
let cachedProfiles: { rawProfiles: string | null; rawLegacy: string | null; snapshot: ImageHostProfiles } | undefined;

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

const normalizeProfile = (draft: ImageHostProfileDraft, id: string): ImageHostProfile => {
  if (!draft.url.trim()) throw new Error("请输入图床地址。");
  const settings = normalizeSettings(draft);
  if (settings.url === DEFAULT_IMAGE_HOST_URL) throw new Error("内置图床已在列表中。");
  return { ...settings, id, name: draft.name.trim() || new URL(settings.url).host };
};

const readStoredProfile = (value: unknown, id: string): ImageHostProfile | undefined => {
  const profile = value as Partial<ImageHostProfile> | null;
  if (typeof profile?.url !== "string") return;
  try {
    return normalizeProfile({
      url: profile.url,
      name: typeof profile.name === "string" ? profile.name : "",
      authCode: typeof profile.authCode === "string" ? profile.authCode : "",
      token: typeof profile.token === "string" ? profile.token : ""
    }, id);
  } catch {
    return undefined;
  }
};

const readProfiles = (rawProfiles: string | null, rawLegacy: string | null): ImageHostProfiles => {
  if (rawProfiles === null) {
    const legacy = rawLegacy === null ? undefined : readStoredProfile(JSON.parse(rawLegacy), LEGACY_PROFILE_ID);
    return legacy ? { profiles: [builtInProfile, legacy], activeProfileId: legacy.id } : builtInProfiles;
  }

  const stored = JSON.parse(rawProfiles) as Partial<ImageHostProfiles> | null;
  const profiles = [builtInProfile];
  const ids = new Set([BUILT_IN_IMAGE_HOST_ID]);
  if (Array.isArray(stored?.profiles)) {
    for (const entry of stored.profiles) {
      const id = entry?.id;
      if (typeof id !== "string" || !id || ids.has(id)) continue;
      const profile = readStoredProfile(entry, id);
      if (!profile) continue;
      profiles.push(profile);
      ids.add(id);
    }
  }
  const activeProfileId = stored?.activeProfileId;
  return {
    profiles,
    activeProfileId: activeProfileId && ids.has(activeProfileId) ? activeProfileId : BUILT_IN_IMAGE_HOST_ID
  };
};

export const getServerImageHostProfiles = () => builtInProfiles;

export const getImageHostProfiles = (): ImageHostProfiles => {
  try {
    const rawProfiles = window.localStorage.getItem(IMAGE_HOST_PROFILES_KEY);
    const rawLegacy = rawProfiles === null ? window.localStorage.getItem(LEGACY_SETTINGS_KEY) : null;
    if (cachedProfiles?.rawProfiles === rawProfiles && cachedProfiles.rawLegacy === rawLegacy) {
      return cachedProfiles.snapshot;
    }
    let snapshot = builtInProfiles;
    try {
      snapshot = readProfiles(rawProfiles, rawLegacy);
    } catch {
      // 无法解析的本地配置回退到内置图床。
    }
    cachedProfiles = { rawProfiles, rawLegacy, snapshot };
    return snapshot;
  } catch {
    return builtInProfiles;
  }
};

export const subscribeImageHostProfiles = (listener: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === IMAGE_HOST_PROFILES_KEY || event.key === LEGACY_SETTINGS_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(IMAGE_HOST_PROFILES_EVENT, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(IMAGE_HOST_PROFILES_EVENT, listener);
  };
};

export const getImageHostProfile = (id: string): ImageHostProfile | undefined =>
  getImageHostProfiles().profiles.find((profile) => profile.id === id);

export const getImageHostSettings = (): ImageHostSettings => {
  const { profiles, activeProfileId } = getImageHostProfiles();
  const { url, authCode, token } = profiles.find((profile) => profile.id === activeProfileId) ?? builtInProfile;
  return { url, authCode, token };
};

const writeProfiles = ({ profiles, activeProfileId }: ImageHostProfiles) => {
  const customProfiles = profiles.filter((profile) => profile.id !== BUILT_IN_IMAGE_HOST_ID);
  window.localStorage.setItem(IMAGE_HOST_PROFILES_KEY, JSON.stringify({ profiles: customProfiles, activeProfileId }));
  window.localStorage.removeItem(LEGACY_SETTINGS_KEY);
  window.dispatchEvent(new Event(IMAGE_HOST_PROFILES_EVENT));
};

export const saveImageHostProfile = (draft: ImageHostProfileDraft, id?: string): ImageHostProfile => {
  const { profiles, activeProfileId } = getImageHostProfiles();
  const previous = profiles.find((profile) => profile.id === id);
  if (id && (!previous || id === BUILT_IN_IMAGE_HOST_ID)) throw new Error("找不到可编辑的图床。");

  const next = normalizeProfile(draft, id ?? createId());
  if (previous && new URL(previous.url).origin !== new URL(next.url).origin) {
    if (next.authCode === previous.authCode) next.authCode = "";
    if (next.token === previous.token) next.token = "";
  }
  writeProfiles({
    profiles: id ? profiles.map((profile) => profile.id === id ? next : profile) : [...profiles, next],
    activeProfileId
  });
  return next;
};

export const setActiveImageHostProfile = (id: string) => {
  const { profiles, activeProfileId } = getImageHostProfiles();
  if (!profiles.some((profile) => profile.id === id)) throw new Error("找不到该图床。");
  if (id !== activeProfileId) writeProfiles({ profiles, activeProfileId: id });
};

export const deleteImageHostProfile = (id: string) => {
  const { profiles, activeProfileId } = getImageHostProfiles();
  if (id === BUILT_IN_IMAGE_HOST_ID || !profiles.some((profile) => profile.id === id)) {
    throw new Error("找不到可删除的图床。");
  }
  writeProfiles({
    profiles: profiles.filter((profile) => profile.id !== id),
    activeProfileId: activeProfileId === id ? BUILT_IN_IMAGE_HOST_ID : activeProfileId
  });
};
