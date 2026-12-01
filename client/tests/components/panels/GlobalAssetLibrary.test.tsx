import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlobalAssetLibrary } from "@/components/panels/GlobalAssetLibrary";
import { BUILT_IN_IMAGE_HOST_ID, getImageHostProfiles, saveImageHostProfile, setActiveImageHostProfile } from "@/lib/imageHostSettings";
import type { UploadedImage } from "@/types";

vi.mock("@gsap/react", () => ({ useGSAP: () => undefined }));

const image: UploadedImage = {
  id: "asset-1",
  folderId: "folder-1",
  url: "https://imgbed.example.com/asset.png",
  originalName: "asset.png",
  mimeType: "image/png",
  byteSize: 1024,
  createdAt: "2026-10-23T06:00:00.000Z"
};

describe("总素材库上传图床", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.localStorage.clear();
  });

  const renderLibrary = (onUploadImage: (file: File) => Promise<UploadedImage>) => {
    act(() => root.render(
      <GlobalAssetLibrary
        isOpen
        onClose={vi.fn()}
        images={[]}
        isLoading={false}
        onUseImage={vi.fn()}
        onDeleteImage={vi.fn()}
        onUploadImage={onUploadImage}
      />
    ));
  };

  const pickFiles = (inputSelector: string, files: File[]) => {
    const input = container.querySelector<HTMLInputElement>(inputSelector)!;
    Object.defineProperty(input, "files", { value: files });
    return act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  };

  it.each([
    ".global-asset-upload-btn input",
    ".global-asset-empty-upload-action input"
  ])("从 %s 上传时以所选图床处理整批文件", async (inputSelector) => {
    const customHost = saveImageHostProfile({
      name: "我的图床",
      url: "https://imgbed.example.com",
      authCode: "example-code",
      token: ""
    });
    setActiveImageHostProfile(BUILT_IN_IMAGE_HOST_ID);
    const onUploadImage = vi.fn().mockResolvedValue(image);
    renderLibrary(onUploadImage);
    const selection = container.querySelector<HTMLSelectElement>("select")!;

    expect(selection.value).toBe(BUILT_IN_IMAGE_HOST_ID);
    act(() => {
      selection.value = customHost.id;
      selection.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const files = [new File(["one"], "one.png"), new File(["two"], "two.png")];
    await pickFiles(inputSelector, files);

    expect(onUploadImage.mock.calls).toEqual(files.map((file) => [file, customHost]));
    expect(getImageHostProfiles().activeProfileId).toBe(BUILT_IN_IMAGE_HOST_ID);
  });

  it("只有内置图床时直接上传并隐藏图床选择", async () => {
    const onUploadImage = vi.fn().mockResolvedValue(image);
    renderLibrary(onUploadImage);
    expect(container.querySelector("select")).toBeNull();
    const file = new File(["one"], "one.png");
    await pickFiles(".global-asset-upload-btn input", [file]);
    expect(onUploadImage).toHaveBeenCalledExactlyOnceWith(file, expect.objectContaining({ id: BUILT_IN_IMAGE_HOST_ID }));
  });
});
