import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ApiSettingsPanel } from "@/components/panels/ApiSettingsPanel";
import { DEFAULT_IMAGE_HOST_URL } from "@/lib/imageHostConfig";
import { getImageHostProfiles, getImageHostSettings } from "@/lib/imageHostSettings";
import type { ImageProviderSettings } from "@/types";

const mockSettings: ImageProviderSettings = {
  providerId: "duomi",
  baseUrl: "https://duomiapi.com",
  model: "gpt-image-2",
  hasApiKey: true,
  apiKeyMasked: "sk-d...1111",
  savedApiKeysMasked: ["sk-d...1111", "sk-g...2222", "sk-p...3333"],
  savedApiKeyProviderIds: ["duomi", "grsai", "deepseek"],
  activeApiKeyIndex: 0
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ApiSettingsPanel component", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("manages multiple image hosts and switches the default independently of the drawing provider", () => {
    const onSave = vi.fn();
    const selectTab = (name: string) => {
      const tab = [...container.querySelectorAll<HTMLButtonElement>("[role=tab]")].find((button) => button.textContent === name);
      act(() => tab!.click());
    };
    const setInputValue = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((item) => (item.getAttribute("aria-label") ?? item.textContent) === name)!;
    const addHost = (name: string, url: string, authCode = "") => {
      act(() => button("添加图床").click());
      const form = container.querySelector<HTMLFormElement>('form[aria-label="添加图床"]')!;
      act(() => {
        setInputValue(form.querySelector<HTMLInputElement>('input[type="text"]')!, name);
        setInputValue(form.querySelector<HTMLInputElement>('input[type="url"]')!, url);
        setInputValue(form.querySelector<HTMLInputElement>('input[type="password"]')!, authCode);
      });
      act(() => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
      expect(container.querySelector('.image-host-settings [role="status"]')?.textContent).toBe("图床已保存。");
    };

    act(() => root.render(<ApiSettingsPanel settings={mockSettings} onSave={onSave} />));
    selectTab("图床");
    addHost("工作图库", "https://imgbed.example.com/", "example-code");
    addHost("备用图库", "https://backup.example.com/uploads");
    expect(getImageHostSettings().url).toBe(DEFAULT_IMAGE_HOST_URL);

    act(() => button("将工作图库设为默认").click());
    expect(getImageHostSettings()).toEqual({
      url: "https://imgbed.example.com",
      authCode: "example-code",
      token: ""
    });
    selectTab("内置供应商");
    selectTab("图床");
    act(() => button("编辑备用图库").click());
    expect(container.querySelector<HTMLInputElement>('input[type="url"]')?.value).toBe("https://backup.example.com/uploads");
    act(() => button("将内置图床设为默认").click());
    expect(getImageHostSettings().url).toBe(DEFAULT_IMAGE_HOST_URL);
    expect(getImageHostProfiles().profiles).toHaveLength(3);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("renders saved credentials list with badges and active marker", () => {
    act(() => {
      root.render(
        <ApiSettingsPanel
          settings={mockSettings}
          onSave={vi.fn()}
        />
      );
    });

    expect(container.textContent).toContain("已保存凭据管理 (3)");
    expect(container.textContent).toContain("sk-d...1111");
    expect(container.textContent).toContain("sk-g...2222");
    expect(container.textContent).toContain("sk-p...3333");
    expect(container.textContent).toContain("使用中");
    expect(container.textContent).toContain("取消激活");
    expect(container.textContent).toContain("使用");
  });

  it("calls onSave with clearApiKey when cancel-activation button is clicked", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);

    act(() => {
      root.render(
        <ApiSettingsPanel
          settings={mockSettings}
          onSave={onSave}
        />
      );
    });

    const deactivateBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.includes("取消激活")
    );
    expect(deactivateBtn).not.toBeUndefined();

    await act(async () => {
      deactivateBtn?.click();
    });

    expect(onSave).toHaveBeenCalledWith({ clearApiKey: true });
  });

  it("calls onSave with setActiveApiKeyIndex when activate button is clicked on inactive key", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);

    act(() => {
      root.render(
        <ApiSettingsPanel
          settings={mockSettings}
          onSave={onSave}
        />
      );
    });

    // 索引 1 是 grsai 密钥，未激活，显示“使用”按钮
    const activateBtn = Array.from(container.querySelectorAll(".saved-key-btn-action.activate")).find(
      (btn) => btn.textContent?.includes("使用")
    );
    expect(activateBtn).not.toBeUndefined();

    await act(async () => {
      (activateBtn as HTMLButtonElement).click();
    });

    expect(onSave).toHaveBeenCalledWith({ setActiveApiKeyIndex: 1 });
  });

  it("prompts with confirm and calls onSave with deleteApiKeyIndex when delete button is clicked", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const confirmSpy = vi.fn().mockReturnValue(true);
    vi.stubGlobal("confirm", confirmSpy);

    act(() => {
      root.render(
        <ApiSettingsPanel
          settings={mockSettings}
          onSave={onSave}
        />
      );
    });

    const deleteBtns = container.querySelectorAll(".saved-key-btn-del");
    expect(deleteBtns.length).toBe(3);

    await act(async () => {
      (deleteBtns[1] as HTMLButtonElement).click();
    });

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain("sk-g...2222");
    expect(onSave).toHaveBeenCalledWith({ deleteApiKeyIndex: 1 });

  });

  it("does not call onSave when delete confirmation is cancelled", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const confirmSpy = vi.fn().mockReturnValue(false);
    vi.stubGlobal("confirm", confirmSpy);

    act(() => {
      root.render(
        <ApiSettingsPanel
          settings={mockSettings}
          onSave={onSave}
        />
      );
    });

    const deleteBtns = container.querySelectorAll(".saved-key-btn-del");

    await act(async () => {
      (deleteBtns[0] as HTMLButtonElement).click();
    });

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();

  });
});
