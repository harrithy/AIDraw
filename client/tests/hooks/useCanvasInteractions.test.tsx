import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useCanvasInteractions } from "@/hooks/useCanvasInteractions";
import { getPositionedJobs } from "@/lib/canvas";
import type { DrawFolder, DrawJob } from "@/types";

const updateFolder = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/api", () => ({ api: { updateFolder } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("缩放过渡未结束时，按当前绘制的位置换算任务中心", () => {
  const folder = { id: "folder", canvasZoom: 1, canvasPanX: -560, canvasPanY: 20 } as DrawFolder;
  const job = { id: "card", posX: 400, posY: 200, hasCustomPosition: true, width: 1024, height: 1024 } as DrawJob;
  const [positioned] = getPositionedJobs([job]);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  function TestCanvas() {
    const [folders, setFolders] = useState([folder]);
    const [jobs, setJobs] = useState([job]);
    const [, setNotice] = useState("");
    const { focusCanvasOnJob } = useCanvasInteractions({ activeFolder: folders[0], jobs, setFolders, setJobs, setNotice });
    return <div className="canvas-stage">
      <div className="canvas-board" style={{ transform: "matrix(1.1, 0, 0, 1.1, -200, -60)" }}>
        <article className="job-card" data-job-id={job.id} />
      </div>
      <button type="button" onClick={() => focusCanvasOnJob(positioned)}>定位</button>
    </div>;
  }

  try {
    act(() => root.render(<TestCanvas />));
    const stage = container.querySelector(".canvas-stage")!;
    const board = container.querySelector(".canvas-board")!;
    const card = container.querySelector(".job-card")!;
    // 画布仍以 1.1 倍绘制，并有窄屏布局带来的初始偏移。状态已经更新到了 1 倍。
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 600));
    vi.spyOn(board, "getBoundingClientRect").mockReturnValue(new DOMRect(-220, -50, 1100, 990));
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(220, 170, 110, 110));
    act(() => container.querySelector("button")!.click());
    expect(updateFolder).toHaveBeenCalledExactlyOnceWith(folder.id, {
      canvasPanX: expect.closeTo(-230, 6),
      canvasPanY: expect.closeTo(40, 6)
    });
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  }
});
