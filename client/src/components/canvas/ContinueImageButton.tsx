import { Check, WandSparkles } from "lucide-react";

/** 绑定按钮所在的图片版本，画布拖拽不会抢占这次点击。 */
export function ContinueImageButton({ onClick, selected = false }: { onClick: () => void; selected?: boolean }) {
  const label = selected ? "当前参考图" : "基于这张图继续";
  const Icon = selected ? Check : WandSparkles;
  return <button type="button" className="job-continue-image" title={label} aria-current={selected ? "true" : undefined}
    onPointerDown={(event) => event.stopPropagation()} onClick={onClick}>
    <Icon size={14} aria-hidden="true" /><span>{label}</span>
  </button>;
}
