import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { ContinueImageButton } from "@/components/canvas/ContinueImageButton";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("基于这张图继续按钮", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClick: Mock<() => void>;
  let parentPointerDown: Mock<() => void>;

  beforeEach(() => {
    onClick = vi.fn<() => void>();
    parentPointerDown = vi.fn<() => void>();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <div onPointerDown={parentPointerDown}>
          <ContinueImageButton onClick={onClick} />
        </div>
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  const button = () => container.querySelector<HTMLButtonElement>("button.job-continue-image")!;

  it("显示在图片上的入口文案与提示", () => {
    expect(button().textContent).toContain("基于这张图继续");
    expect(button().title).toBe("基于这张图继续");
    expect(button().type).toBe("button");
  });

  it("选中的成图标记为当前参考图", () => {
    act(() => root.render(<ContinueImageButton onClick={onClick} selected />));
    expect(button().getAttribute("aria-current")).toBe("true");
    expect(button().textContent).toBe("当前参考图");
  });

  it("指针按下不冒泡给画布拖拽，点击只触发一次回调", () => {
    act(() => {
      button().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    });
    expect(parentPointerDown).not.toHaveBeenCalled();

    act(() => button().click());
    expect(onClick).toHaveBeenCalledOnce();
  });
});
