import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CanvasToolbar } from "@/components/layout/CanvasToolbar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("CanvasToolbar 创作助手入口", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => ({
        matches: false,
        media: "",
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  const render = (onOpenAgent?: () => void) => {
    act(() => {
      root.render(
        <CanvasToolbar
          zoom={1}
          generatedImageCount={0}
          darkMode={false}
          onZoomOut={() => {}}
          onZoomIn={() => {}}
          onResetCanvas={() => {}}
          hasLatestOutput={false}
          onJumpToLatestOutput={() => {}}
          onSortByTime={() => {}}
          onSortByName={() => {}}
          onOpenApiSettings={() => {}}
          onOpenAgent={onOpenAgent}
          onOpenPersonalization={() => {}}
          onOpenGuide={() => {}}
          onToggleTheme={() => {}}
          petEnabled={false}
          onTogglePet={() => {}}
          searchQuery=""
          onSearchQueryChange={() => {}}
          jobs={[]}
        />
      );
    });
  };

  const agentButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="画布创作助手"]');

  it("有激活文件夹时展示创作助手按钮并触发打开", () => {
    const openAgent = vi.fn();
    render(openAgent);

    const button = agentButton()!;
    expect(button.textContent).toContain("创作助手");
    expect(button.title).toBe("画布创作助手");

    act(() => button.click());
    expect(openAgent).toHaveBeenCalledOnce();
  });

  it("没有激活文件夹时不渲染创作助手入口", () => {
    render(undefined);

    expect(agentButton()).toBeNull();
  });
});
