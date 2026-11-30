/** 缩放倍率相对于“适应窗口”的初始画面，限制范围避免丢失图片。 */
export const MIN_VIEWER_SCALE = 0.25;
export const MAX_VIEWER_SCALE = 8;
export type ViewerPoint = { x: number; y: number };
export type ViewerSize = { width: number; height: number };
export type ViewerMetrics = { viewport: ViewerSize; image: ViewerSize };
export type ViewerScaleBounds = { min: number; max: number };
export type ImageViewerTransform = ViewerPoint & { scale: number };
export const FIT_IMAGE_VIEW: ImageViewerTransform = { scale: 1, x: 0, y: 0 };

const DEFAULT_SCALE_BOUNDS: ViewerScaleBounds = { min: MIN_VIEWER_SCALE, max: MAX_VIEWER_SCALE };
const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback;
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

const normalizeBounds = (bounds?: ViewerScaleBounds): ViewerScaleBounds => {
  const min = bounds && Number.isFinite(bounds.min) && bounds.min > 0 ? bounds.min : MIN_VIEWER_SCALE;
  const max = bounds && Number.isFinite(bounds.max) && bounds.max >= min ? bounds.max : Math.max(MAX_VIEWER_SCALE, min);
  return { min, max };
};

/** 计算使图片按原始 CSS 像素 1:1 显示时，相对于“适应窗口”的缩放倍率。 */
export function getActualImageScale(viewport: ViewerSize, image: ViewerSize): number | null {
  if (
    !Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) ||
    !Number.isFinite(image.width) || !Number.isFinite(image.height) ||
    viewport.width <= 0 || viewport.height <= 0 || image.width <= 0 || image.height <= 0
  ) {
    return null;
  }
  const fit = Math.min(viewport.width / image.width, viewport.height / image.height);
  if (!Number.isFinite(fit) || fit <= 0) return null;
  return 1 / fit;
}

/** 扩展缩放上下限以容纳超大分辨率（如 4K）或极小尺寸图片的 1:1 原尺寸查看。 */
export function getViewerScaleBounds(viewport?: ViewerSize, image?: ViewerSize): ViewerScaleBounds {
  const actual = viewport && image ? getActualImageScale(viewport, image) : null;
  if (actual === null) return DEFAULT_SCALE_BOUNDS;
  return {
    min: Math.min(MIN_VIEWER_SCALE, actual),
    max: Math.max(MAX_VIEWER_SCALE, actual)
  };
}

/** 判断当前缩放倍率是否处于 1:1 原尺寸（允许极小浮点误差）。 */
export function isActualImageScale(scale: number, actualScale: number | null): boolean {
  if (actualScale === null || !Number.isFinite(scale)) return false;
  return Math.abs(scale - actualScale) <= Math.max(0.005, actualScale * 0.005);
}

/** 以指定焦点缩放，焦点下的图片内容在变换前后保持同一屏幕位置。 */
export function zoomImageViewerAt(
  view: ImageViewerTransform,
  scale: number,
  point: ViewerPoint,
  bounds?: ViewerScaleBounds
): ImageViewerTransform {
  const { min, max } = normalizeBounds(bounds);
  const previous = clamp(finite(view.scale, 1), min, max);
  const next = clamp(finite(scale, previous), min, max);
  const ratio = next / previous;
  const x = finite(point.x, 0);
  const y = finite(point.y, 0);
  return {
    scale: next,
    x: x - (x - finite(view.x, 0)) * ratio,
    y: y - (y - finite(view.y, 0)) * ratio
  };
}

/** 基于图片实际比例限制平移；缩小或某个方向未超出视口时自动居中。 */
export function constrainImageViewer(
  view: ImageViewerTransform,
  viewport: ViewerSize,
  image: ViewerSize,
  bounds?: ViewerScaleBounds
): ImageViewerTransform {
  const { min, max } = normalizeBounds(bounds ?? getViewerScaleBounds(viewport, image));
  const scale = clamp(finite(view.scale, 1), min, max);
  if (viewport.width <= 0 || viewport.height <= 0 || image.width <= 0 || image.height <= 0) return { scale, x: 0, y: 0 };
  const fit = Math.min(viewport.width / image.width, viewport.height / image.height);
  const limitX = Math.max(0, (image.width * fit * scale - viewport.width) / 2);
  const limitY = Math.max(0, (image.height * fit * scale - viewport.height) / 2);
  return { scale, x: limitX > 0 ? clamp(finite(view.x, 0), -limitX, limitX) : 0, y: limitY > 0 ? clamp(finite(view.y, 0), -limitY, limitY) : 0 };
}

/** 判断指针是否位于实际显示的图片内，避免 object-fit 留白被误认为图片。 */
export function isPointInsideViewerImage(point: ViewerPoint, view: ImageViewerTransform, viewport: ViewerSize, image: ViewerSize): boolean {
  // 加载中尚无尺寸时不把媒体误判为留白，重试按钮仍可正常使用。
  if (viewport.width <= 0 || viewport.height <= 0 || image.width <= 0 || image.height <= 0) return true;
  const fit = Math.min(viewport.width / image.width, viewport.height / image.height);
  const halfWidth = image.width * fit * view.scale / 2;
  const halfHeight = image.height * fit * view.scale / 2;
  return Math.abs(point.x - view.x) <= halfWidth && Math.abs(point.y - view.y) <= halfHeight;
}
