import React, { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalImage } from "@/components/ui/LocalImage";
import { RetryingImage } from "@/components/ui/RetryingImage";
import { cacheReadableImage, canReadLocalImage, readLocalImage } from "@/lib/localImages";

vi.mock("@/lib/localImages", () => ({
  cacheReadableImage: vi.fn(),
  canReadLocalImage: vi.fn(),
  readLocalImage: vi.fn()
}));

/** 在被动副作用之前触发 load，模拟已缓存图片的快速加载时序。 */
function CachedImage({ src }: { src: string }) {
  useLayoutEffect(() => {
    document.querySelector("img")!.dispatchEvent(new Event("load"));
  }, [src]);
  return <RetryingImage src={src} alt="缓存图片" />;
}

describe("图片加载与重试", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.mocked(canReadLocalImage).mockReset().mockReturnValue(false);
    vi.mocked(readLocalImage).mockReset();
    vi.mocked(cacheReadableImage).mockReset();
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it("缓存图片提前加载成功后不会被重新标记为加载中", () => {
    act(() => root.render(<CachedImage src="https://example.test/cached.png" />));
    expect(container.querySelector(".image-skeleton-placeholder")).toBeNull();
    expect(container.querySelector("img")?.classList.contains("is-loaded")).toBe(true);
    act(() => root.render(<CachedImage src="https://example.test/another-cached.png" />));
    expect(container.querySelector(".image-skeleton-placeholder")).toBeNull();
  });

  it("地址变化会取消旧重试，并为新图片重新显示加载状态", () => {
    act(() => root.render(<RetryingImage src="https://example.test/old.png" alt="旧图" />));
    act(() => container.querySelector("img")!.dispatchEvent(new Event("error")));
    act(() => root.render(<RetryingImage src="https://example.test/new.png" alt="新图" />));
    const image = container.querySelector("img");
    act(() => vi.advanceTimersByTime(1000));
    expect(container.querySelector("img")).toBe(image);
    expect(container.querySelector(".image-skeleton-placeholder")).toBeTruthy();
    act(() => image!.dispatchEvent(new Event("load")));
    expect(container.querySelector(".image-skeleton-placeholder")).toBeNull();
  });

  it("预览和缩略图等待本地查找，命中后仅把本地地址交给 img", async () => {
    const url = "https://example.test/protected.png";
    let finishLookup!: (blob: Blob) => void;
    const lookup = new Promise<Blob>((resolve) => { finishLookup = resolve; });
    vi.mocked(canReadLocalImage).mockReturnValue(true);
    vi.mocked(readLocalImage).mockReturnValue(lookup);

    act(() => root.render(<>
      <RetryingImage src={url} cacheOnLoad alt="图片预览" />
      <LocalImage src={url} srcSet={`${url} 1x`} alt="图片缩略图" />
    </>));
    const images = () => [...container.querySelectorAll("img")];
    expect(images()).toHaveLength(2);
    expect(images().map((image) => image.getAttribute("src"))).toEqual([null, null]);
    expect(images()[1].hasAttribute("srcset")).toBe(false);

    await act(async () => finishLookup(new Blob(["image"], { type: "image/png" })));
    for (const image of images()) expect(image.getAttribute("src")).toMatch(/^blob:/);
    expect(images()[1].hasAttribute("srcset")).toBe(false);
    expect(readLocalImage).toHaveBeenCalledWith(url);
    act(() => images()[0].dispatchEvent(new Event("load")));
    expect(cacheReadableImage).not.toHaveBeenCalled();
  });

  it("仅在旧图的大图预览加载成功后尝试补存", async () => {
    const url = "https://example.test/legacy.png";
    vi.mocked(canReadLocalImage).mockReturnValue(true);
    vi.mocked(readLocalImage).mockResolvedValue(undefined);

    await act(async () => root.render(<>
      <RetryingImage src={url} alt="列表缩略图" />
      <RetryingImage src={url} cacheOnLoad alt="图片预览" />
    </>));
    const images = container.querySelectorAll("img");
    expect(cacheReadableImage).not.toHaveBeenCalled();
    act(() => images[0].dispatchEvent(new Event("load")));
    expect(cacheReadableImage).not.toHaveBeenCalled();
    act(() => images[1].dispatchEvent(new Event("load")));
    expect(cacheReadableImage).toHaveBeenCalledExactlyOnceWith(url);
  });

  it("连续失败达到五次后停止重试并显示失败状态", () => {
    act(() => root.render(<RetryingImage src="https://example.test/missing.png" alt="失败图片" />));
    for (let attempt = 1; attempt <= 5; attempt++) {
      act(() => container.querySelector("img")!.dispatchEvent(new Event("error")));
      act(() => vi.advanceTimersByTime(1000));
    }
    const lastImage = container.querySelector("img");
    act(() => vi.advanceTimersByTime(5000));
    expect(container.querySelector("img")).toBe(lastImage);
    expect(container.textContent).toContain("加载失败");
  });
});
