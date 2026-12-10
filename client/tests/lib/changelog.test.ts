import { describe, expect, it, beforeEach } from "vitest";
import {
  checkHasUnreadRelease,
  markReleaseAsRead,
  markAllReleasesAsRead,
  getUnreadReleasesCount,
  isReleaseRead,
  syncAndGetAllReleases,
  getStoredReleases,
  LATEST_RELEASE,
  INITIAL_RELEASES,
  RELEASE_STORAGE_KEY,
  RELEASE_HISTORY_STORAGE_KEY,
  type ReleaseNote
} from "@/lib/changelog";

describe("changelog and release announcement system", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("should have valid release notes structure", () => {
    expect(INITIAL_RELEASES.length).toBeGreaterThan(0);
    expect(LATEST_RELEASE.version).toBe("v2.0.8");
    expect(LATEST_RELEASE.title).toBeTruthy();
    expect(LATEST_RELEASE.items.length).toBeGreaterThan(0);
  });

  it("should detect unread release count when localStorage is empty", () => {
    expect(getUnreadReleasesCount()).toBe(INITIAL_RELEASES.length);
    expect(checkHasUnreadRelease()).toBe(true);
  });

  it("should mark single release as read and decrement unread count", () => {
    markReleaseAsRead(LATEST_RELEASE.version);
    expect(isReleaseRead(LATEST_RELEASE.version)).toBe(true);
    expect(getUnreadReleasesCount()).toBe(INITIAL_RELEASES.length - 1);
  });

  it("should mark all releases as read", () => {
    markAllReleasesAsRead();
    expect(getUnreadReleasesCount()).toBe(0);
    expect(checkHasUnreadRelease()).toBe(false);
  });

  it("读过 v2.0.7 的用户仍能看到创作侧栏与上下文公告", () => {
    // 模拟旧版本已全部读完，新增公告不会被旧已读记录覆盖。
    INITIAL_RELEASES.slice(1).forEach((release) => markReleaseAsRead(release.version));
    expect(getUnreadReleasesCount()).toBe(1);
    expect(isReleaseRead("v2.0.7")).toBe(true);
    expect(isReleaseRead(LATEST_RELEASE.version)).toBe(false);
    expect(LATEST_RELEASE.title).toBe("创作助手侧栏与上下文用量");
    expect(LATEST_RELEASE.items.find((item) => item.tag === "创作助手")?.description).toContain("画布右侧");
    const contextUpdate = LATEST_RELEASE.items.find((item) => item.tag === "上下文");
    expect(contextUpdate?.description).toContain("最近 2 轮");
    expect(contextUpdate?.description).toContain("实际输入 tokens");
  });

  it("should accumulate and preserve historical releases in local storage", () => {
    const legacyRelease: ReleaseNote = {
      version: "v0.9.0-alpha",
      title: "远古测试版",
      date: "2026-07-15",
      summary: "最早的内测版本",
      items: [
        {
          category: "feature",
          title: "初版雏形",
          description: "测试雏形功能"
        }
      ]
    };
    window.localStorage.setItem(
      RELEASE_HISTORY_STORAGE_KEY,
      JSON.stringify([legacyRelease])
    );

    const allReleases = syncAndGetAllReleases();
    expect(allReleases.some((r) => r.version === "v0.9.0-alpha")).toBe(true);
    expect(allReleases.some((r) => r.version === LATEST_RELEASE.version)).toBe(true);

    const stored = getStoredReleases();
    expect(stored.some((r) => r.version === "v0.9.0-alpha")).toBe(true);
    expect(stored.some((r) => r.version === LATEST_RELEASE.version)).toBe(true);
  });
});
