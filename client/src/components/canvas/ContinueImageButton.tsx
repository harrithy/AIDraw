import { WandSparkles } from "lucide-react";

/** 绑定按钮所在的图片版本，画布拖拽不会抢占这次点击。 */
export function ContinueImageButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="job-continue-image" title="基于这张图继续"
    onPointerDown={(event) => event.stopPropagation()} onClick={onClick}>
    <WandSparkles size={14} aria-hidden="true" /><span>基于这张图继续</span>
  </button>;
}
