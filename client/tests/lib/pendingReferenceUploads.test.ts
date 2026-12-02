import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveImageHostProfile } from "@/lib/imageHostSettings";
import { saveLocalImage } from "@/lib/localImages";
import {
  canResolvePendingReferenceUploadsLocally,
  hasPendingReferenceUploads,
  resolveJobInputImageUrls,
  resolvePendingReferenceKeys,
  resolvePendingReferenceUrls,
  syncJobReferenceUploads
} from "@/lib/pendingReferenceUploads";
import { uploadRegistry } from "@/lib/uploadRegistry";

vi.mock("@/lib/localImages", () => ({ saveLocalImage: vi.fn(async () => undefined) }));

describe("pendingReferenceUploads", () => {
  beforeEach(() => {
    uploadRegistry.clearAll();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("backfills pending uploads in place while preserving remote urls and order", async () => {
    const remoteUrl1 = "https://example.com/already-uploaded-1.png";
    const blobUrl2 = "blob:http://localhost:5173/mock-uuid-2";
    const remoteUrl2 = "https://example.com/uploaded-2.png";
    const blobUrl3 = "blob:http://localhost:5173/mock-uuid-3";
    const remoteUrl3 = "https://example.com/uploaded-3.png";

    uploadRegistry.registerUpload("key-img-2", Promise.resolve(remoteUrl2));
    uploadRegistry.registerUpload("key-img-3", Promise.resolve(remoteUrl3));

    const resolved = await resolvePendingReferenceUrls([remoteUrl1, blobUrl2, blobUrl3], [
      { placeholderUrl: blobUrl2, uploadKey: "key-img-2" },
      { placeholderUrl: blobUrl3, uploadKey: "key-img-3" }
    ]);

    expect(resolved).toEqual([remoteUrl1, remoteUrl2, remoteUrl3]);
  });

  it("keeps urls untouched when the placeholder no longer matches", async () => {
    const unknownPlaceholder = "blob:http://localhost:5173/never-registered";
    uploadRegistry.registerUpload("key-1", Promise.resolve("https://example.com/1.png"));

    const resolved = await resolvePendingReferenceUrls([unknownPlaceholder], [
      { placeholderUrl: unknownPlaceholder, uploadKey: "key-1" }
    ]);

    expect(resolved).toEqual(["https://example.com/1.png"]);
  });

  it("rejects when a pending upload failed so the queue can mark the job failed", async () => {
    uploadRegistry.registerUpload("key-fail", Promise.reject(new Error("网络超时")));

    await expect(
      resolvePendingReferenceUrls(["blob:http://localhost:5173/fail"], [
        { placeholderUrl: "blob:http://localhost:5173/fail", uploadKey: "key-fail" }
      ])
    ).rejects.toThrow("网络超时");
  });

  it("recovers a live blob using the stored profile ID", async () => {
    const profile = saveImageHostProfile({
      name: "参考图专用", url: "https://imgbed.example.test", authCode: "", token: "test-token"
    });
    const blobUrl = "blob:http://localhost:5173/recover";
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(new Blob(["image"], { type: "image/png" })))
      .mockResolvedValueOnce(Response.json([{ src: "/result.png" }]));

    await expect(resolvePendingReferenceUrls([blobUrl], [{
      placeholderUrl: blobUrl, uploadKey: "recover", imageHostProfileId: profile.id
    }])).resolves.toEqual(["https://imgbed.example.test/result.png"]);
    expect(fetchMock).toHaveBeenNthCalledWith(1, blobUrl);
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://imgbed.example.test/upload",
      expect.objectContaining({ headers: { Authorization: "Bearer test-token" } }));
    expect(saveLocalImage).toHaveBeenCalledWith("https://imgbed.example.test/result.png", expect.any(Blob));
  });

  it("does not fall back to a different host when the chosen upload profile was removed", async () => {
    const blobUrl = "blob:http://localhost:5173/removed-profile";
    const fetchMock = vi.spyOn(globalThis, "fetch");

    await expect(resolvePendingReferenceUrls([blobUrl], [{
      placeholderUrl: blobUrl, uploadKey: "removed", imageHostProfileId: "removed-profile"
    }])).rejects.toThrow("所选图床已移除");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("replaces the whole list for legacy key-only jobs", async () => {
    uploadRegistry.registerUpload("legacy-1", Promise.resolve("https://example.com/a.png"));
    uploadRegistry.registerUpload("legacy-2", Promise.resolve("https://example.com/b.png"));

    const resolved = await resolvePendingReferenceKeys(
      ["legacy-1", "legacy-2"],
      ["blob:http://localhost:5173/legacy-a", "blob:http://localhost:5173/legacy-b"]
    );

    expect(resolved).toEqual(["https://example.com/a.png", "https://example.com/b.png"]);
  });

  it("detects pending uploads from either field and reads reference urls from both shapes", () => {
    expect(hasPendingReferenceUploads(undefined, undefined)).toBe(false);
    expect(hasPendingReferenceUploads([], [])).toBe(false);
    expect(hasPendingReferenceUploads([{ placeholderUrl: "blob:x", uploadKey: "k" }], undefined)).toBe(true);
    expect(hasPendingReferenceUploads(undefined, ["k"])).toBe(true);

    expect(resolveJobInputImageUrls(["https://example.com/1.png"], "https://example.com/0.png")).toEqual([
      "https://example.com/1.png"
    ]);
    expect(resolveJobInputImageUrls(undefined, "https://example.com/0.png")).toEqual([
      "https://example.com/0.png"
    ]);
    expect(resolveJobInputImageUrls(undefined, undefined)).toEqual([]);
  });

  it("skips stale pendingUploads when inputImageUrls are already replaced with remote urls", async () => {
    const resolved = await resolvePendingReferenceUrls(
      ["https://example.com/cabinet-1.png", "https://example.com/cabinet-2.png"],
      [{ placeholderUrl: "blob:http://localhost:5173/old-blob", uploadKey: "missing-old-key" }]
    );
    expect(resolved).toEqual([
      "https://example.com/cabinet-1.png",
      "https://example.com/cabinet-2.png"
    ]);
  });

  it("falls back to remote fallbackUrls for legacy pendingUploadKeys when uploadRegistry lost keys", async () => {
    const resolved = await resolvePendingReferenceKeys(
      ["missing-legacy-key"],
      ["https://example.com/cabinet-1.png"]
    );
    expect(resolved).toEqual(["https://example.com/cabinet-1.png"]);
  });

  it("syncs resolved uploads and prunes stale pendingUploads on retry", async () => {
    uploadRegistry.registerUpload("key-resolved", Promise.resolve("https://example.com/resolved.png"));
    await uploadRegistry.waitForUpload("key-resolved");

    const synced = syncJobReferenceUploads(
      ["blob:http://localhost:5173/1", "https://example.com/already-remote.png"],
      "blob:http://localhost:5173/1",
      [
        { placeholderUrl: "blob:http://localhost:5173/1", uploadKey: "key-resolved" },
        { placeholderUrl: "blob:http://localhost:5173/stale-unused", uploadKey: "missing-key" }
      ],
      ["key-resolved", "missing-key"]
    );

    expect(synced).toEqual({
      inputImageUrls: ["https://example.com/resolved.png", "https://example.com/already-remote.png"],
      inputImageUrl: "https://example.com/resolved.png",
      pendingUploads: undefined,
      pendingUploadKeys: undefined
    });
    expect(
      canResolvePendingReferenceUploadsLocally(
        synced.inputImageUrls,
        synced.inputImageUrl,
        synced.pendingUploads,
        synced.pendingUploadKeys
      )
    ).toBe(true);
  });
});
