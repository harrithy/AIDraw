import type { ImgHTMLAttributes } from "react";
import { useLocalImageUrl } from "@/hooks/useLocalImageUrl";

type LocalImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src: string };

/** 使用浏览器保存的图片显示缩略图，保留原始链接供提交任务。 */
export function LocalImage({ src, srcSet, ...props }: LocalImageProps) {
  const displayUrl = useLocalImageUrl(src);
  return <img {...props} src={displayUrl} srcSet={displayUrl === src ? srcSet : undefined} />;
}
