import { ArrowRight, Check, Folder, Image as ImageIcon, Loader2, WandSparkles, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DrawFolder, DrawJob } from "@/types";
import { getCanvasImages, getPlanPrice, runCanvasAgent, submitCanvasPlan, type CanvasImage, type CanvasPlan } from "@/lib/canvasAgent";
import type { CanvasChatMessage, CanvasToolName } from "@/lib/canvasAgentProtocol";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { RetryingImage } from "../ui/RetryingImage";
import "./CanvasAgentDialog.css";

type Props = {
  folder: DrawFolder; jobs: DrawJob[]; initialImage: { jobId: string; url: string } | null;
  hasDeepSeek: boolean; onClose: () => void;
};
type Activity = { name: CanvasToolName; detail: string };

export function CanvasAgentDialog({ folder, jobs, initialImage, hasDeepSeek, onClose }: Props) {
  const images = useMemo(() => jobs.filter((job) => job.folderId === folder.id).flatMap(getCanvasImages), [jobs, folder.id]);
  const [selection, setSelection] = useState(initialImage);
  const source = selection ? images.find((item) => item.jobId === selection.jobId && item.url === selection.url) ?? null : null;
  const sourceMissing = Boolean(selection && !source);
  const [input, setInput] = useState("");
  const [lastRequest, setLastRequest] = useState("");
  const [reply, setReply] = useState("");
  const [plan, setPlan] = useState<CanvasPlan | null>(null);
  const [busy, setBusy] = useState<"thinking" | "saving" | null>(null);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");
  const [activity, setActivity] = useState<Activity[]>([]);
  const history = useRef<CanvasChatMessage[][]>([]);
  const running = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => running.current?.abort(), []);

  const recordTool = (name: CanvasToolName, detail: string) => setActivity((items) => [...items, { name, detail }]);
  const remember = (turn: CanvasChatMessage[]) => { history.current = [...history.current.slice(-1), turn]; };
  const resolvePlan = (current: CanvasPlan, result: unknown) => {
    // 只保留完整对话轮次，下一次请求能看到对应工具回执，也不会截断一对调用和结果。
    remember([{ role: "user", content: lastRequest }, { role: "assistant", content: null, tool_calls: [current.call] },
      { role: "tool", tool_call_id: current.call.id, content: JSON.stringify(result) }]);
    setPlan(null);
  };

  const start = async () => {
    const request = input.trim();
    if (!request || sourceMissing || running.current || saving.current || plan) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy("thinking");
    setError("");
    setActivity([]);
    setReply("");
    setCompleted(false);
    setLastRequest(request);
    try {
      const result = await runCanvasAgent({
        folder, source, request, history: history.current.flat(), signal: controller.signal,
        onTool: (name, detail) => { if (!controller.signal.aborted) recordTool(name, detail); }
      });
      if (controller.signal.aborted) return;
      setReply(result.text);
      setPlan(result.plan ?? null);
      setInput("");
      if (!result.plan) remember([{ role: "user", content: request }, { role: "assistant", content: result.text }]);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "助手请求失败");
    } finally {
      if (running.current === controller) {
        running.current = null;
        if (!controller.signal.aborted) setBusy(null);
      }
    }
  };

  const approve = async () => {
    if (!plan || saving.current || sourceMissing) return;
    // 同一确认动作只能触发一次事务，失败则保留原方案供重试。
    saving.current = true;
    setBusy("saving");
    setError("");
    try {
      const receipt = await submitCanvasPlan(plan);
      resolvePlan(plan, receipt);
      const text = `已将 ${receipt.jobIds.length} 个任务加入「${folder.name}」的绘图队列。`;
      recordTool("create_image_jobs", text);
      setReply(text);
      setCompleted(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "加入绘图队列失败");
    } finally {
      saving.current = false;
      setBusy(null);
    }
  };

  /** 运行中允许停止：中止请求，忽略迟到的工具记录与失败结果。 */
  const cancel = () => {
    running.current?.abort();
    running.current = null;
    setBusy(null);
    setError("");
  };

  const changeSource = (image: CanvasImage | null) => {
    setSelection(image ? { jobId: image.jobId, url: image.url } : null);
    history.current = [];
    setReply(""); setActivity([]); setError(""); setCompleted(false); setLastRequest("");
  };
  const example = source
    ? ["保留参考图主体，改为傍晚的暖色逆光", "保留参考图主体，改为清晨的蓝色调"]
    : ["天台上的乐队海报，日落逆光，右上角留白", "夜街上的乐队海报，蓝色霓虹，右上角留白"];

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving.current) onClose(); }}>
      <DialogContent className="canvas-agent-dialog" onOpenAutoFocus={(event) => { event.preventDefault(); inputRef.current?.focus(); }}>
        <header className="agent-heading">
          <span className="agent-symbol"><WandSparkles size={23} aria-hidden="true" /></span>
          <div><DialogTitle>画布创作助手</DialogTitle>
            <DialogDescription><Folder size={13} aria-hidden="true" />{folder.name}<span>·</span>{hasDeepSeek ? "DeepSeek" : "本地工具演示"}</DialogDescription>
          </div>
        </header>

        <div className="agent-scroll">
          <label className="agent-source">
            {source ? <RetryingImage src={source.url} alt="已选中的参考图" /> : <ImageIcon size={22} aria-hidden="true" />}
            <span><strong>参考图</strong>
              <select aria-label="参考图" value={source ? String(images.indexOf(source)) : sourceMissing ? "missing" : ""}
                disabled={Boolean(plan || busy)} onChange={(event) => changeSource(event.target.value ? images[Number(event.target.value)] : null)}>
                <option value="">从文字开始</option>
                {sourceMissing ? <option value="missing">这张图已移出画布，请重新选择</option> : null}
                {images.map((item, index) => <option key={item.jobId + "/" + item.version} value={index}>{item.prompt.slice(0, 60)} · 图 {item.version}</option>)}
              </select>
            </span>
          </label>

          {lastRequest && (reply || busy) ? <p className="agent-request">{lastRequest}</p> : null}
          {activity.length ? <div className="agent-tools" aria-label="工具调用记录" aria-live="polite">
            {activity.map((item, index) => <div key={index}><Wrench size={13} aria-hidden="true" /><code>{item.name}</code><span>{item.detail}</span></div>)}
          </div> : null}
          {reply && !plan ? <p className="agent-reply" role="status">{completed ? <Check size={16} aria-hidden="true" /> : null}{reply}</p> : null}

          {plan ? <section className="agent-plan" aria-label="待确认的绘图任务">
            <div className="agent-plan-heading"><strong>{plan.prompts.length} 个绘图任务</strong><span>{getPlanPrice(plan)}</span></div>
            <small>{plan.target.provider !== "mock" ? "使用当前绘图服务 · " : ""}{plan.target.model} · {plan.size === "auto" ? "自动比例" : plan.size}</small>
            <ol>{plan.prompts.map((prompt, index) => <li key={index}>{prompt}</li>)}</ol>
          </section> : null}
          {error ? <p className="agent-error" role="alert">{error}</p> : null}
        </div>

        {plan ? <footer className="agent-footer">
          <Button variant="outline" disabled={Boolean(busy)} onClick={() => {
            resolvePlan(plan, { cancelled: true }); setReply(""); setError(""); setActivity([]);
            setInput(hasDeepSeek ? "" : plan.prompts.join("\n"));
            requestAnimationFrame(() => inputRef.current?.focus());
          }}>调整要求</Button>
          <Button disabled={Boolean(busy) || sourceMissing} onClick={() => void approve()}>
            {busy === "saving" ? <Loader2 className="spin" size={15} /> : <Check size={15} />}确认生成 {plan.prompts.length} 张
          </Button>
        </footer> : <form className="agent-compose" onSubmit={(event) => { event.preventDefault(); void start(); }}>
          <label htmlFor="canvas-agent-request">{hasDeepSeek ? "创作要求" : "本地演示每行生成一张图"}</label>
          <textarea id="canvas-agent-request" ref={inputRef} value={input} maxLength={6000} rows={3} disabled={Boolean(busy)}
            onChange={(event) => setInput(event.target.value)}
            placeholder={hasDeepSeek ? "描述想保留什么、改变什么，或询问当前画布…" : "输入提示词，或试用示例。配置 DeepSeek 后可用自然语言规划任务。"} />
          <footer className="agent-footer">
            {busy === "thinking" ? (
              <Button type="button" variant="outline" onClick={cancel}>停止</Button>
            ) : completed ? (
              <Button type="button" variant="outline" onClick={onClose}>查看画布</Button>
            ) : (
              <Button type="button" variant="ghost" disabled={Boolean(busy)} onClick={() => {
                setInput(hasDeepSeek ? `帮我做两版图片：${example.join("；")}。` : example.join("\n")); inputRef.current?.focus();
              }}>试用示例</Button>
            )}
            <Button type="submit" disabled={!input.trim() || Boolean(busy) || sourceMissing}>
              {busy ? <Loader2 className="spin" size={15} /> : <ArrowRight size={15} />}{busy ? "正在运行" : "运行助手"}
            </Button>
          </footer>
        </form>}
      </DialogContent>
    </Dialog>
  );
}
