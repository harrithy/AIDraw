import { describe, expect, it } from "vitest";
import {
  constrainImageViewer,
  FIT_IMAGE_VIEW,
  getActualImageScale,
  getViewerScaleBounds,
  isActualImageScale,
  isPointInsideViewerImage,
  MAX_VIEWER_SCALE,
  MIN_VIEWER_SCALE,
  zoomImageViewerAt
} from "@/lib/imageViewer";

describe("图片查看器缩放与边界", () => {
  it("按图片真实比例和变换后的位置识别留白，尺寸未就绪时保留媒体交互", () => {
    const viewport = { width: 800, height: 600 };
    const image = { width: 400, height: 800 };
    expect(isPointInsideViewerImage({ x: 250, y: 0 }, FIT_IMAGE_VIEW, viewport, image)).toBe(false);
    expect(isPointInsideViewerImage({ x: 150, y: 0 }, FIT_IMAGE_VIEW, viewport, image)).toBe(true);
    expect(isPointInsideViewerImage({ x: 250, y: 0 }, { scale: 2, x: -100, y: 0 }, viewport, image)).toBe(false);
    expect(isPointInsideViewerImage({ x: 150, y: 0 }, { scale: 2, x: -100, y: 0 }, viewport, image)).toBe(true);
    expect(isPointInsideViewerImage({ x: 300, y: 0 }, FIT_IMAGE_VIEW, viewport, { width: 0, height: 0 })).toBe(true);
  });

  it("计算 1:1 原尺寸倍率，并为 4K 大图或极小图片自动扩展缩放上下限", () => {
    expect(getActualImageScale({ width: 0, height: 600 }, { width: 1024, height: 1024 })).toBeNull();
    expect(getActualImageScale({ width: 800, height: 600 }, { width: 0, height: 600 })).toBeNull();
    expect(getActualImageScale({ width: 800, height: 600 }, { width: 1600, height: 1200 })).toBeCloseTo(2);
    expect(getActualImageScale({ width: 800, height: 600 }, { width: 400, height: 800 })).toBeCloseTo(4 / 3);
    expect(getActualImageScale({ width: 800, height: 600 }, { width: 200, height: 200 })).toBeCloseTo(1 / 3);

    const fourKScale = getActualImageScale({ width: 400, height: 300 }, { width: 4096, height: 4096 })!;
    expect(fourKScale).toBeCloseTo(4096 / 300);
    expect(getViewerScaleBounds({ width: 400, height: 300 }, { width: 4096, height: 4096 })).toEqual({
      min: MIN_VIEWER_SCALE,
      max: fourKScale
    });
    expect(constrainImageViewer({ scale: fourKScale, x: 5000, y: -5000 }, { width: 400, height: 300 }, { width: 4096, height: 4096 })).toEqual({
      scale: fourKScale,
      x: (4096 - 400) / 2,
      y: -(4096 - 300) / 2
    });

    const tinyBounds = getViewerScaleBounds({ width: 1000, height: 1000 }, { width: 100, height: 100 });
    expect(tinyBounds).toEqual({ min: 0.1, max: MAX_VIEWER_SCALE });
    expect(isActualImageScale(fourKScale, fourKScale)).toBe(true);
    expect(isActualImageScale(fourKScale * 1.004, fourKScale)).toBe(true);
    expect(isActualImageScale(fourKScale * 1.2, fourKScale)).toBe(false);
    expect(isActualImageScale(1, null)).toBe(false);
  });

  it("缩放后鼠标下的图片坐标保持不变", () => {
    const before = { scale: 2, x: -80, y: 45 };
    const cursor = { x: 120, y: -65 };
    const after = zoomImageViewerAt(before, 3.5, cursor);
    expect((cursor.x - after.x) / after.scale).toBeCloseTo((cursor.x - before.x) / before.scale);
    expect((cursor.y - after.y) / after.scale).toBeCloseTo((cursor.y - before.y) / before.scale);
  });

  it("连续滚轮输入在缩放上下限处停止，不产生无效坐标", () => {
    expect(zoomImageViewerAt(FIT_IMAGE_VIEW, 10000, { x: 0, y: 0 }).scale).toBe(MAX_VIEWER_SCALE);
    expect(zoomImageViewerAt(FIT_IMAGE_VIEW, -1, { x: 0, y: 0 }).scale).toBe(MIN_VIEWER_SCALE);
    expect(zoomImageViewerAt(FIT_IMAGE_VIEW, NaN, { x: NaN, y: Infinity })).toEqual(FIT_IMAGE_VIEW);
  });

  it("根据真实比例限制平移，竖图没有溢出的横轴仍居中", () => {
    const viewport = { width: 800, height: 600 };
    const image = { width: 400, height: 800 };
    // 适应窗口时竖图是 300×600，放大两倍后只有纵轴溢出。
    expect(constrainImageViewer({ scale: 2, x: 500, y: -900 }, viewport, image)).toEqual({ scale: 2, x: 0, y: -300 });
    expect(constrainImageViewer({ scale: 4, x: 500, y: 2000 }, viewport, image)).toEqual({ scale: 4, x: 200, y: 900 });
  });

  it("缩回适应窗口及尺寸尚未加载时归中，窗口变化后重新约束位置", () => {
    const image = { width: 1200, height: 1200 };
    expect(constrainImageViewer({ scale: 1, x: 200, y: -100 }, { width: 600, height: 400 }, image)).toEqual(FIT_IMAGE_VIEW);
    expect(constrainImageViewer({ scale: 0.5, x: -80, y: 90 }, { width: 0, height: 0 }, image)).toEqual({ scale: 0.5, x: 0, y: 0 });
    expect(constrainImageViewer({ scale: 3, x: 600, y: 600 }, { width: 200, height: 200 }, image)).toEqual({ scale: 3, x: 200, y: 200 });
  });
});
