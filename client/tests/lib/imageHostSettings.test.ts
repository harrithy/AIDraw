import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_IMAGE_HOST_URL } from "@/lib/imageHostConfig";
import { getImageHostSettings, saveImageHostSettings } from "@/lib/imageHostSettings";

describe("image host settings", () => {
  beforeEach(() => localStorage.clear());

  it("uses the built-in host when no custom settings have been saved", () => {
    expect(getImageHostSettings()).toEqual({ url: DEFAULT_IMAGE_HOST_URL, authCode: "", token: "" });
  });

  it("stores a complete endpoint and its token, and clears both when reset", () => {
    const saved = saveImageHostSettings({
      url: " https://imgbed.example.com/media/upload?returnFormat=default ",
      authCode: "",
      token: " example-token "
    });
    expect(saved).toEqual({
      url: "https://imgbed.example.com/media/upload?returnFormat=default",
      authCode: "",
      token: "example-token"
    });
    expect(getImageHostSettings()).toEqual(saved);

    saveImageHostSettings({ url: "", authCode: "", token: "" });
    expect(getImageHostSettings()).toEqual({ url: DEFAULT_IMAGE_HOST_URL, authCode: "", token: "" });
  });

  it("keeps the saved config when a new credential combination is invalid", () => {
    const saved = saveImageHostSettings({ url: "https://imgbed.example.com", authCode: "code", token: "" });
    expect(() => saveImageHostSettings({ ...saved, token: "token" })).toThrow("请只填写认证码或 API Token 中的一项");
    expect(() => saveImageHostSettings({ url: "https://imgbed.example.com", authCode: "", token: "two words" })).toThrow("API Token");
    expect(getImageHostSettings()).toEqual(saved);
  });

  it("rejects credentials for the built-in upload endpoint", () => {
    expect(() => saveImageHostSettings({ url: `${DEFAULT_IMAGE_HOST_URL}/upload`, authCode: "code", token: "" }))
      .toThrow("请填写需要认证的自定义图床地址");
    expect(getImageHostSettings().authCode).toBe("");
  });
});
