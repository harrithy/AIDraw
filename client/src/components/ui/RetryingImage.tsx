import { ImageOff, Loader2 } from "lucide-react";
import { memo, type ImgHTMLAttributes, useEffect, useRef, useState } from "react";
import { useLocalImageUrl } from "@/hooks/useLocalImageUrl";
import { cacheReadableImage } from "@/lib/localImages";

/** 图片加载最多重试次数 */
const MAX_IMAGE_LOAD_ATTEMPTS = 5;
/** 每次重试的间隔毫秒 */
const IMAGE_RETRY_DELAY_MS = 1000;

/** RetryingImage 组件的 Props 类型 */
type RetryingImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src: string;
  cacheOnLoad?: boolean;
};

/**
 * 带自动重试的图片组件。
 * 图片加载失败时自动重试（最多 5 次，间隔 1 秒），
 * 彻底失败后显示占位图标。适用于远程生成图片加载不稳定的场景。
 */
export const RetryingImage = memo(function RetryingImage({
  src, srcSet, cacheOnLoad, onLoad, ...props
}: RetryingImageProps) {
  const displayUrl = useLocalImageUrl(src);
  // URL 变化时重建加载状态，避免副作用覆盖缓存图片提前触发的 load 事件。
  return (
    <RetryingImageSource
      key={displayUrl}
      {...props}
      src={displayUrl}
      srcSet={displayUrl === src ? srcSet : undefined}
      onLoad={(event) => {
        if (cacheOnLoad && displayUrl === src) void cacheReadableImage(src);
        onLoad?.(event);
      }}
    />
  );
});

function RetryingImageSource({
  src,
  onError,
  onLoad,
  loading = "lazy",
  decoding = "async",
  className,
  ...props
}: ImgHTMLAttributes<HTMLImageElement>) {
  const [attempt, setAttempt] = useState(1);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const retryTimeoutRef = useRef<number | null>(null);

  const clearRetryTimeout = () => {
    if (retryTimeoutRef.current === null) return;
    window.clearTimeout(retryTimeoutRef.current);
    retryTimeoutRef.current = null;
  };

  // 切换地址或卸载时取消旧图片的重试，防止旧计时器影响新图片。
  useEffect(() => clearRetryTimeout, []);

  return (
    <div className="retrying-image-wrapper">
      {!isLoaded && (
        <div className="image-skeleton-placeholder">
          {hasFailed ? (
            <div className="image-skeleton-status-pill error">
              <ImageOff size={14} className="image-skeleton-error-icon" />
              <span className="image-skeleton-text">加载失败</span>
            </div>
          ) : (
            <div className="image-skeleton-status-pill">
              <Loader2 size={13} className="spin image-skeleton-spinner" />
              <span className="image-skeleton-text image-skeleton-loading-text">
                加载中<span className="image-skeleton-dots">...</span>
              </span>
            </div>
          )}
        </div>
      )}
      <img
        {...props}
        key={`${src}-${attempt}`}
        src={src}
        loading={loading}
        decoding={decoding}
        className={`retrying-img ${isLoaded ? "is-loaded" : "is-loading"} ${className ?? ""}`}
        onLoad={(event) => {
          if (!src) return;
          clearRetryTimeout();
          setIsLoaded(true);
          setHasFailed(false);
          onLoad?.(event);
        }}
        onError={(event) => {
          if (!src) return;
          onError?.(event);
          if (attempt >= MAX_IMAGE_LOAD_ATTEMPTS || retryTimeoutRef.current !== null) {
            setHasFailed(true);
            return;
          }

          retryTimeoutRef.current = window.setTimeout(() => {
            retryTimeoutRef.current = null;
            setAttempt((current) => Math.min(current + 1, MAX_IMAGE_LOAD_ATTEMPTS));
          }, IMAGE_RETRY_DELAY_MS);
        }}
      />
    </div>
  );
}
