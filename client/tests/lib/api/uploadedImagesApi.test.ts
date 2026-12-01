import { afterEach, describe, expect, it, vi } from "vitest";
import type { DrawJob, UploadedImage } from "@/types";
import { uploadedImagesApi } from "@/lib/api/uploadedImagesApi";
import { createFileFromMediaUrl, uploadMediaToHost, uploadMediaUrlToHost } from "@/lib/imageHost";
import { DEFAULT_IMAGE_HOST_URL } from "@/lib/imageHostConfig";
import { getImageHostSettings } from "@/lib/imageHostSettings";
import { ensureJob } from "@/lib/storage/entities";

const addUploadedImage = vi.hoisted(() => vi.fn());

vi.mock("@/lib/imageHost", () => ({
  createFileFromMediaUrl: vi.fn(),
  uploadMediaToHost: vi.fn(),
  uploadMediaUrlToHost: vi.fn()
}));

vi.mock("@/lib/imageHostSettings", () => ({ getImageHostSettings: vi.fn() }));
vi.mock("@/lib/storage/entities", () => ({ ensureFolder: vi.fn(), ensureJob: vi.fn() }));
vi.mock("@/lib/storage/stateSync", () => ({ broadcastStateUpdate: vi.fn() }));

const mockImages: UploadedImage[] = [
  {
    id: "img-1",
    folderId: "folder-a",
    url: "https://example.com/1.png",
    originalName: "image1.png",
    mimeType: "image/png",
    byteSize: 1024,
    createdAt: "2026-06-01T10:00:00.000Z"
  },
  {
    id: "img-2",
    folderId: "folder-b",
    url: "https://example.com/2.png",
    originalName: "image2.png",
    mimeType: "image/png",
    byteSize: 2048,
    createdAt: "2026-06-02T10:00:00.000Z"
  }
];

vi.mock("@/lib/storage/database", () => ({
  UPLOADED_IMAGE_STORE: "uploadedImages",
  FOLDER_STORE: "folders",
  openDb: vi.fn(async () => ({
    transaction: vi.fn(() => {
      const transaction = {
        oncomplete: null as (() => void) | null,
        objectStore: vi.fn(() => ({
          add: addUploadedImage,
          get: () => {
            const req = { result: {}, onsuccess: null as (() => void) | null };
            queueMicrotask(() => {
              req.onsuccess?.();
              transaction.oncomplete?.();
            });
            return req;
          },
          getAll: () => {
            const req = { result: [...mockImages], onsuccess: null as (() => void) | null };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          }
        }))
      };
      return transaction;
    })
  }))
}));

const completedJob: DrawJob = {
  id: "job-1",
  folderId: "folder-a",
  mode: "text-to-image",
  status: "completed",
  prompt: "A portrait",
  negativePrompt: "",
  outputImageUrl: "https://provider.example/result.png",
  outputKind: "image",
  width: 1024,
  height: 1024,
  count: 1,
  thinking: "standard",
  model: "image-model",
  orderIndex: 0,
  posX: 0,
  posY: 0,
  createdAt: "2026-06-01T10:00:00.000Z",
  updatedAt: "2026-06-01T10:00:00.000Z"
};

afterEach(() => vi.clearAllMocks());

describe("uploadedImagesApi", () => {
  it("listAllUploadedImages returns all images across folders sorted by createdAt desc", async () => {
    const results = await uploadedImagesApi.listAllUploadedImages();
    expect(results).toHaveLength(2);
    // Should be sorted createdAt descending: img-2 (June 2) before img-1 (June 1)
    expect(results[0].id).toBe("img-2");
    expect(results[1].id).toBe("img-1");
  });

  it("keeps the default server transfer and its metadata", async () => {
    vi.mocked(ensureJob).mockResolvedValue(completedJob);
    vi.mocked(getImageHostSettings).mockReturnValue({ url: DEFAULT_IMAGE_HOST_URL, authCode: "", token: "" });
    const media = {
      url: "https://image.harrio.xyz/file/result.png",
      originalName: "aidraw-job-1.png",
      mimeType: "image/png",
      byteSize: 1024
    };
    vi.mocked(uploadMediaUrlToHost).mockResolvedValue(media);

    const uploaded = await uploadedImagesApi.uploadLatestJobMedia(completedJob.id);

    expect(uploadMediaUrlToHost).toHaveBeenCalledWith(completedJob.outputImageUrl, completedJob.id, "image");
    expect(createFileFromMediaUrl).not.toHaveBeenCalled();
    expect(uploadMediaToHost).not.toHaveBeenCalled();
    expect(uploaded).toMatchObject({ folderId: completedJob.folderId, ...media });
    expect(addUploadedImage).toHaveBeenCalledWith(uploaded);
  });

  it("downloads the result and saves its file metadata using the selected host settings", async () => {
    const settings = { url: "https://images.example/upload", authCode: "", token: "test-token" };
    const file = new File(["image-data"], "aidraw-job-1.png", { type: "image/png" });
    vi.mocked(ensureJob).mockResolvedValue(completedJob);
    vi.mocked(getImageHostSettings).mockReturnValue(settings);
    vi.mocked(createFileFromMediaUrl).mockImplementation(async () => {
      vi.mocked(getImageHostSettings).mockReturnValue({ ...settings, url: "https://other.example/upload" });
      return file;
    });
    vi.mocked(uploadMediaToHost).mockResolvedValue("https://images.example/file/result.png");

    const uploaded = await uploadedImagesApi.uploadLatestJobMedia(completedJob.id);

    expect(uploadMediaUrlToHost).not.toHaveBeenCalled();
    expect(createFileFromMediaUrl).toHaveBeenCalledWith(completedJob.outputImageUrl, completedJob.id, "image");
    expect(uploadMediaToHost).toHaveBeenCalledWith(file, settings);
    expect(uploaded).toMatchObject({
      folderId: completedJob.folderId,
      url: "https://images.example/file/result.png",
      originalName: file.name,
      mimeType: file.type,
      byteSize: file.size
    });
    expect(addUploadedImage).toHaveBeenCalledWith(uploaded);
  });

  it("uses the explicitly chosen built-in host even when the default is a custom host", async () => {
    vi.mocked(ensureJob).mockResolvedValue(completedJob);
    vi.mocked(getImageHostSettings).mockReturnValue({ url: "https://images.example/upload", authCode: "code", token: "" });
    const media = {
      url: "https://image.harrio.xyz/file/result.png",
      originalName: "aidraw-job-1.png",
      mimeType: "image/png",
      byteSize: 1024
    };
    vi.mocked(uploadMediaUrlToHost).mockResolvedValue(media);

    const uploaded = await uploadedImagesApi.uploadLatestJobMedia(completedJob.id, {
      url: DEFAULT_IMAGE_HOST_URL,
      authCode: "",
      token: ""
    });

    expect(uploadMediaUrlToHost).toHaveBeenCalledWith(completedJob.outputImageUrl, completedJob.id, "image");
    expect(getImageHostSettings).not.toHaveBeenCalled();
    expect(createFileFromMediaUrl).not.toHaveBeenCalled();
    expect(uploaded.url).toBe(media.url);
  });

  it("does not save a record or fall back when the custom host rejects an upload", async () => {
    const settings = { url: "https://images.example/upload", authCode: "", token: "" };
    const file = new File(["image-data"], "aidraw-job-1.png", { type: "image/png" });
    vi.mocked(ensureJob).mockResolvedValue(completedJob);
    vi.mocked(getImageHostSettings).mockReturnValue(settings);
    vi.mocked(createFileFromMediaUrl).mockResolvedValue(file);
    vi.mocked(uploadMediaToHost).mockRejectedValue(new Error("图床上传失败"));

    await expect(uploadedImagesApi.uploadLatestJobMedia(completedJob.id)).rejects.toThrow("图床上传失败");

    expect(uploadMediaUrlToHost).not.toHaveBeenCalled();
    expect(addUploadedImage).not.toHaveBeenCalled();
  });
});
