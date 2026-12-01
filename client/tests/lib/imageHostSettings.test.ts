import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_IMAGE_HOST_URL } from "@/lib/imageHostConfig";
import {
  BUILT_IN_IMAGE_HOST_ID,
  deleteImageHostProfile,
  getImageHostProfile,
  getImageHostProfiles,
  getImageHostSettings,
  saveImageHostProfile,
  setActiveImageHostProfile,
  subscribeImageHostProfiles
} from "@/lib/imageHostSettings";

const legacyKey = "aidraw-image-host-settings-v1";
const profileKey = "aidraw-image-host-profiles-v2";
const defaultSettings = { url: DEFAULT_IMAGE_HOST_URL, authCode: "", token: "" };
const customSettings = { name: "图库", url: "https://images.example.com", authCode: "example-code", token: "" };

describe("image host settings", () => {
  beforeEach(() => localStorage.clear());

  it("uses the built-in host when no custom settings have been saved", () => {
    const state = getImageHostProfiles();
    expect(state.profiles).toEqual([{ ...defaultSettings, id: BUILT_IN_IMAGE_HOST_ID, name: "内置图床" }]);
    expect(state.activeProfileId).toBe(BUILT_IN_IMAGE_HOST_ID);
    expect(getImageHostSettings()).toEqual(defaultSettings);
  });

  it("migrates the legacy custom host as the active profile and keeps its credentials when adding another host", () => {
    const legacySettings = { url: "https://legacy.example.com", authCode: "legacy-code", token: "" };
    localStorage.setItem(legacyKey, JSON.stringify(legacySettings));

    const migrated = getImageHostProfiles();
    expect(getImageHostProfile(migrated.activeProfileId)).toMatchObject(legacySettings);
    expect(getImageHostSettings()).toEqual(legacySettings);
    const saved = saveImageHostProfile({
      name: "   ",
      url: " https://imgbed.example.com/media/upload?returnFormat=default ",
      authCode: "",
      token: " example-token "
    });
    expect(saved).toMatchObject({
      name: "imgbed.example.com",
      url: "https://imgbed.example.com/media/upload?returnFormat=default",
      authCode: "",
      token: "example-token"
    });
    const state = getImageHostProfiles();
    expect(state.profiles).toHaveLength(3);
    expect(state.activeProfileId).toBe(migrated.activeProfileId);
    expect(getImageHostSettings()).toEqual(legacySettings);
    expect(localStorage.getItem(legacyKey)).toBeNull();
  });

  it("edits and selects profiles independently, and falls back to the built-in host when deleting the default", () => {
    const first = saveImageHostProfile(customSettings);
    const second = saveImageHostProfile({ ...customSettings, name: "另一个图库", url: "https://other.example.com" });
    setActiveImageHostProfile(first.id);
    const edited = saveImageHostProfile({ ...first, url: "https://changed.example.com" }, first.id);
    expect(edited.authCode).toBe("");
    expect(getImageHostSettings().url).toBe(edited.url);

    deleteImageHostProfile(first.id);
    expect(getImageHostSettings()).toEqual(defaultSettings);
    expect(getImageHostProfile(second.id)).toEqual(second);
    expect(() => deleteImageHostProfile(BUILT_IN_IMAGE_HOST_ID)).toThrow("找不到可删除的图床");
  });

  it("keeps saved profiles when editing with invalid credentials or a duplicate built-in endpoint", () => {
    const saved = saveImageHostProfile(customSettings);
    expect(() => saveImageHostProfile({ ...saved, token: "token" }, saved.id)).toThrow("请只填写认证码或 API Token 中的一项");
    expect(() => saveImageHostProfile({ ...saved, authCode: "", token: "two words" }, saved.id)).toThrow("API Token");
    expect(() => saveImageHostProfile({ ...saved, url: `${DEFAULT_IMAGE_HOST_URL}/upload` }, saved.id))
      .toThrow("请填写需要认证的自定义图床地址");
    expect(getImageHostProfile(saved.id)).toEqual(saved);
  });

  it("exposes a stable snapshot and notifies listeners about same-tab and cross-tab changes", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeImageHostProfiles(listener);
    try {
      const initial = getImageHostProfiles();
      expect(getImageHostProfiles()).toBe(initial);
      saveImageHostProfile(customSettings);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(getImageHostProfiles()).not.toBe(initial);
      window.dispatchEvent(new StorageEvent("storage", { key: "unrelated" }));
      expect(listener).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new StorageEvent("storage", { key: profileKey }));
      expect(listener).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
    }
  });
});
