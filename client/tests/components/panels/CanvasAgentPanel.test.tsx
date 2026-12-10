import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { DrawFolder, DrawJob } from "@/types";
import type { CanvasAgentUsage, CanvasImage, CanvasPlan } from "@/lib/canvasAgent";
import { CanvasAgentPanel } from "@/components/panels/CanvasAgentPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  runCanvasAgent: vi.fn(),
  submitCanvasPlan: vi.fn(),
  getCanvasImages: vi.fn(),
  getPlanPrice: vi.fn()
}));

vi.mock("@/lib/canvasAgent", () => mocks);

const folder = {
  id: "folder-1",
  name: "测试画布",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
} as DrawFolder;

const job = { id: "job-1", folderId: "folder-1", prompt: "参考图" } as DrawJob;

const plan: CanvasPlan = {
  folderId: "folder-1",
  source: null,
  target: { model: "gpt-image-2", provider: "duomi", unitPrice: 0.12 },
  call: {
    id: "call-create",
    type: "function",
    function: { name: "create_image_jobs", arguments: "{}" }
  },
  prompts: ["一只猫", "一只狗"],
  size: "1:1"
};

const image: CanvasImage = { jobId: "job-1", url: "https://cdn.example/ref.png", prompt: "参考图", version: 2 };

describe("画布创作助手侧栏", () => {
  let container: HTMLDivElement;
  let root: Root;
  let close: Mock<() => void>;
  let locate: Mock<(job: DrawJob) => void>;

  beforeEach(() => {
    close = vi.fn<() => void>();
    locate = vi.fn<(job: DrawJob) => void>();
    mocks.runCanvasAgent.mockReset();
    mocks.submitCanvasPlan.mockReset();
    mocks.getCanvasImages.mockReset().mockReturnValue([]);
    mocks.getPlanPrice.mockReset().mockReturnValue("预计绘图费用 ¥0.24");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  const render = (props: Partial<ComponentProps<typeof CanvasAgentPanel>> = {}) =>
    act(() => root.render(
      <CanvasAgentPanel
        folder={folder}
        jobs={[]}
        selection={null}
        open
        hasDeepSeek
        onSelectImage={vi.fn()}
        onLocateJob={locate}
        onCollapse={close}
        {...props}
      />
    ));

  const flush = () => act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });

  const button = (text: string) => {
    const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find((item) =>
      (item.getAttribute("aria-label") ?? item.textContent)?.replace(/\s+/g, "").includes(text.replace(/\s+/g, ""))
    );
    if (!found) throw new Error(`找不到按钮：${text}`);
    return found;
  };
  const textarea = () => document.querySelector<HTMLTextAreaElement>("#canvas-agent-request")!;
  const typeRequest = (value: string) => {
    const element = textarea();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    act(() => {
      setter.call(element, value);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const submitForm = async () => {
    const form = document.querySelector<HTMLFormElement>(".agent-compose")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
  };
  const click = async (element: HTMLElement) => {
    await act(async () => element.click());
    await flush();
  };

  it("没有 DeepSeek Key 时用本地演示运行，确认后一次写入队列", async () => {
    mocks.runCanvasAgent.mockResolvedValue({ text: "请核对本次绘图任务。", plan });
    mocks.submitCanvasPlan.mockResolvedValue({ jobIds: ["job-a", "job-b"] });

    render({ hasDeepSeek: false });
    expect(document.body.textContent).toContain("本地工具演示");
    expect(container.querySelector(".agent-context")?.textContent).toContain("连接 DeepSeek 后统计");
    expect(textarea().placeholder).toContain("输入提示词");

    typeRequest("一只猫\n一只狗");
    await click(button("发送"));

    expect(mocks.runCanvasAgent).toHaveBeenCalledWith(expect.objectContaining({
      folder, source: null, request: "一只猫\n一只狗", history: []
    }));
    expect(document.body.textContent).toContain("2 个绘图任务");
    expect(document.body.textContent).toContain("预计绘图费用 ¥0.24");
    expect(document.body.textContent).toContain("一只狗");
    expect(button("确认生成2张")).toBeTruthy();

    await click(button("确认生成2张"));

    expect(mocks.submitCanvasPlan).toHaveBeenCalledExactlyOnceWith(plan);
    expect(document.body.textContent).toContain("已将 2 个任务加入「测试画布」的绘图队列。");
    expect(() => button("确认生成2张")).toThrow();

    await click(button("收起创作助手"));
    expect(close).toHaveBeenCalledOnce();
  });

  it("有 Key 时记录工具调用，并把上一轮对话带回模型", async () => {
    mocks.runCanvasAgent.mockImplementation(async ({ onTool }: { onTool: (name: string, detail: string) => void }) => {
      onTool("read_canvas", "已读取「测试画布」的 3 个任务");
      return { text: "当前有 3 个任务。" };
    });

    render();
    expect(document.body.textContent).toContain("创作要求");

    typeRequest("画布现在有什么？");
    await submitForm();

    expect(document.body.textContent).toContain("read_canvas");
    expect(document.body.textContent).toContain("当前有 3 个任务。");
    expect(document.body.textContent).toContain("画布现在有什么？");
    expect(textarea().value).toBe("");

    typeRequest("再画一只猫");
    await submitForm();

    expect(mocks.runCanvasAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      history: [
        { role: "user", content: "画布现在有什么？" },
        { role: "assistant", content: "当前有 3 个任务。" }
      ]
    }));
    expect(document.body.textContent).toContain("画布现在有什么？");
  });

  it("显示输入长度、实际 token 用量和随下一轮发送的历史上限", async () => {
    mocks.runCanvasAgent.mockImplementation(async ({ onUsage, request }: { onUsage: (usage: CanvasAgentUsage) => void; request: string }) => {
      onUsage({ messageCount: 4, promptTokens: 1234 });
      return { text: `收到 ${request}` };
    });
    render();
    const summary = container.querySelector<HTMLButtonElement>(".agent-context")!;
    expect(summary.textContent).toContain("历史 0/2 轮");
    expect(summary.textContent).toContain("模型 1M tokens");
    expect(textarea().maxLength).toBe(6000);

    typeRequest("第一轮");
    expect(container.querySelector(".agent-input-count")?.textContent).toBe("3 / 6,000 字符");
    await submitForm();
    expect(summary.textContent).toContain("历史 1/2 轮");
    expect(summary.textContent).toContain("上次输入 1,234 tokens");
    await click(summary);
    const details = container.querySelector<HTMLElement>(".agent-context-details")!;
    expect(summary.getAttribute("aria-expanded")).toBe("true");
    expect(details.hidden).toBe(false);
    expect(details.textContent).toContain("上次 4/16 条");

    for (const request of ["第二轮", "第三轮", "第四轮"]) {
      typeRequest(request);
      await submitForm();
    }
    expect(summary.textContent).toContain("历史 2/2 轮");
    expect(mocks.runCanvasAgent).toHaveBeenLastCalledWith(expect.objectContaining({
      history: [
        { role: "user", content: "第二轮" }, { role: "assistant", content: "收到 第二轮" },
        { role: "user", content: "第三轮" }, { role: "assistant", content: "收到 第三轮" }
      ]
    }));
    expect(container.textContent).toContain("收到 第一轮");
  });

  it("计划阶段可以退回输入框继续调整要求", async () => {
    mocks.runCanvasAgent.mockResolvedValue({ text: "请核对本次绘图任务。", plan });
    render();

    typeRequest("画两版");
    await submitForm();
    expect(document.body.textContent).toContain("一只猫");

    await click(button("调整要求"));

    expect(mocks.submitCanvasPlan).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("确认生成");
    expect(textarea().value).toBe("");
  });

  it("确认时服务已切换会保留方案并允许重试", async () => {
    mocks.runCanvasAgent.mockResolvedValue({ text: "请核对本次绘图任务。", plan });
    mocks.submitCanvasPlan.mockRejectedValueOnce(new Error("绘图服务已切换，请重新生成方案"));
    render();

    typeRequest("画两版");
    await submitForm();
    await click(button("确认生成2张"));

    expect(document.querySelector('[role="alert"]')?.textContent).toBe("绘图服务已切换，请重新生成方案");
    expect(document.body.textContent).toContain("一只猫");
    expect(button("确认生成2张").disabled).toBe(false);
  });

  it("选中的图片已被移出画布时阻止提交", async () => {
    render({ selection: { jobId: "job-x", url: "https://cdn.example/gone.png" } });

    expect(document.body.textContent).toContain("这张图已移出画布，请重新选择");
    typeRequest("接着画");
    expect(button("发送").disabled).toBe(true);
  });

  it("运行中可以停止并恢复输入", async () => {
    let capturedSignal: AbortSignal | undefined;
    mocks.runCanvasAgent.mockImplementation(({ signal }: { signal: AbortSignal }) => {
      capturedSignal = signal;
      return new Promise(() => {});
    });
    render();

    typeRequest("画一只猫");
    await click(button("发送"));
    expect(button("发送").disabled).toBe(true);
    expect(document.querySelector('[role="status"]')?.textContent).toBe("正在运行");

    await click(button("停止"));

    expect(capturedSignal?.aborted).toBe(true);
    expect(button("发送").disabled).toBe(false);
    expect(textarea().value).toBe("画一只猫");
  });

  it("入口图片存在时作为参考图传给助手", async () => {
    mocks.getCanvasImages.mockReturnValue([image]);
    mocks.runCanvasAgent.mockResolvedValue({ text: "好的。" });
    render({ jobs: [job], selection: { jobId: image.jobId, url: image.url } });

    const select = document.querySelector<HTMLSelectElement>('select[aria-label="参考图"]')!;
    expect(select.value).toBe("0");
    expect(select.options[1].textContent).toContain("参考图 · 图 2");

    typeRequest("保留主体，改成夜景");
    await submitForm();

    expect(mocks.runCanvasAgent).toHaveBeenCalledWith(expect.objectContaining({ source: image }));
  });

  it("是工作台内的面板，折叠和重开保留对话与未发送草稿", async () => {
    mocks.runCanvasAgent.mockResolvedValue({ text: "画布有一张图。" });
    render();
    typeRequest("看看画布");
    await submitForm();
    typeRequest("继续这张图");

    expect(container.querySelector("aside[aria-labelledby='canvas-agent-heading']")).not.toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    render({ open: false });
    expect(container.querySelector("aside")?.hidden).toBe(true);
    render();
    expect(container.querySelector("aside")?.hidden).toBe(false);
    expect(container.textContent).toContain("画布有一张图。");
    expect(textarea().value).toBe("继续这张图");
  });

  it("选择另一张图时保留原方案的参考图，确认后可定位实际任务", async () => {
    const older = { ...image, url: "https://cdn.example/old.png", version: 1 };
    const proposed = { ...plan, source: older };
    const created = { id: "job-a", folderId: folder.id, prompt: "一只猫", status: "running" } as DrawJob;
    mocks.getCanvasImages.mockImplementation((item: DrawJob) => item.id === job.id ? [older, image] : []);
    mocks.runCanvasAgent.mockResolvedValue({ text: "有两份方案。", plan: proposed });
    mocks.submitCanvasPlan.mockResolvedValue({ jobIds: [created.id, "job-b"] });
    render({ jobs: [job], selection: older });
    typeRequest("改成晚霞");
    await submitForm();

    render({ jobs: [job, created], selection: image });
    expect(container.textContent).toContain("本次使用参考图 V1");
    await click(button("确认生成2张"));
    expect(mocks.submitCanvasPlan).toHaveBeenCalledExactlyOnceWith(proposed);
    expect(container.textContent).toContain("绘制中");
    await click(button("在画布中定位：一只猫"));
    expect(locate).toHaveBeenCalledExactlyOnceWith(created);
  });
});
