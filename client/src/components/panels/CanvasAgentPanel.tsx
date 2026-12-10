import { ArrowRight, ArrowUp, Check, ChevronDown, ImagePlus, Images, Layers, Loader2, LocateFixed, WandSparkles, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DrawFolder, DrawJob } from "@/types";
import { getCanvasImages, getPlanPrice, runCanvasAgent, submitCanvasPlan, type CanvasAgentUsage, type CanvasImage, type CanvasImageSelection, type CanvasPlan } from "@/lib/canvasAgent";
import {
  DEEPSEEK_CHAT_MESSAGE_LIMIT, MAX_AGENT_HISTORY_TURNS, MAX_AGENT_INPUT_CHARS, MAX_AGENT_OUTPUT_TOKENS,
  type CanvasChatMessage, type CanvasToolName
} from "@/lib/canvasAgentProtocol";
import { DEEPSEEK_VISION_CONTEXT_WINDOW } from "@/lib/deepseekApi";
import { statusLabel } from "@/lib/jobLabels";
import { Button } from "../ui/button";
import { RetryingImage } from "../ui/RetryingImage";
import "./CanvasAgentPanel.css";

type Props = {
  folder: DrawFolder;
  jobs: DrawJob[];
  open: boolean;
  hasDeepSeek: boolean;
  selection: CanvasImageSelection | null;
  onSelectImage: (selection: CanvasImageSelection | null) => void;
  onLocateJob: (job: DrawJob) => void;
  onCollapse: () => void;
};

type Turn = {
  id: number;
  request: string;
  reference: CanvasImage | null;
  tools: Array<{ name: CanvasToolName; detail: string }>;
  response?: string;
  plan?: CanvasPlan;
  jobIds?: string[];
  error?: string;
};

const isSameImage = (image: CanvasImage, selection: CanvasImageSelection) =>
  image.jobId === selection.jobId && image.url === selection.url;
const formatCount = new Intl.NumberFormat("zh-CN");

/** 工作台侧栏与画布共用同一个文件夹，折叠时保留对话和当前请求。 */
export function CanvasAgentPanel({ folder, jobs, open, hasDeepSeek, selection, onSelectImage, onLocateJob, onCollapse }: Props) {
  const { jobsById, images, latestImageByJob } = useMemo(() => {
    const jobsById = new Map<string, DrawJob>();
    const latestImageByJob = new Map<string, CanvasImage>();
    const images: CanvasImage[] = [];
    for (const job of jobs) {
      if (job.folderId !== folder.id) continue;
      jobsById.set(job.id, job);
      const results = getCanvasImages(job);
      const latest = results.at(-1);
      if (latest) latestImageByJob.set(job.id, latest);
      images.push(...results);
    }
    return { jobsById, images, latestImageByJob };
  }, [jobs, folder.id]);
  const sourceIndex = selection ? images.findIndex((image) => isSameImage(image, selection)) : -1;
  const source = images[sourceIndex] ?? null;
  const sourceMissing = Boolean(selection && !source);
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<CanvasChatMessage[][]>([]);
  const [lastUsage, setLastUsage] = useState<CanvasAgentUsage>();
  const [contextOpen, setContextOpen] = useState(false);
  const [busy, setBusy] = useState<"thinking" | "saving" | null>(null);
  const lastTurn = turns.at(-1);
  const plan = lastTurn?.plan;
  const planSource = plan?.source;
  const planSourceMissing = Boolean(planSource && !images.some((image) => isSameImage(image, planSource)));
  const usage = hasDeepSeek ? lastUsage : undefined;
  const running = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const nextTurnId = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const latestPlanRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => {
    if (open) headingRef.current?.focus({ preventScroll: true });
  }, [open]);
  useLayoutEffect(() => {
    const stream = streamRef.current;
    if (!open || !stream) return;
    // 再次打开时保留对话。长方案先对齐方案顶部，确认按钮始终可以操作。
    stream.scrollTop = contextOpen ? 0 : latestPlanRef.current ? latestPlanRef.current.offsetTop - 10 : stream.scrollHeight;
  }, [open, contextOpen, lastTurn?.id, lastTurn?.response, lastTurn?.error, plan]);

  const updateTurn = (id: number, update: (turn: Turn) => Partial<Turn>) => {
    setTurns((current) => current.map((turn) => turn.id === id ? { ...turn, ...update(turn) } : turn));
  };
  const remember = (turn: CanvasChatMessage[]) => setHistory((current) => [...current, turn].slice(-MAX_AGENT_HISTORY_TURNS));

  const resolvePlan = (turn: Turn, current: CanvasPlan, result: { jobIds: string[] } | { cancelled: true }) => {
    // 每条回执保留它的工具调用 ID。下一次请求继续沿用这轮对话。
    remember([
      { role: "user", content: turn.request },
      { role: "assistant", content: null, tool_calls: [current.call] },
      { role: "tool", tool_call_id: current.call.id, content: JSON.stringify(result) }
    ]);
  };

  const start = async () => {
    const request = input.trim();
    if (!request || sourceMissing || running.current || saving.current || plan) return;
    const controller = new AbortController();
    const id = ++nextTurnId.current;
    running.current = controller;
    setTurns((current) => [...current, { id, request, reference: source, tools: [] }]);
    setInput("");
    setBusy("thinking");
    try {
      const result = await runCanvasAgent({
        folder, source, request, history: history.flat(), signal: controller.signal,
        onUsage: (reported) => { if (!controller.signal.aborted) setLastUsage(reported); },
        onTool: (name, detail) => {
          if (!controller.signal.aborted) updateTurn(id, (turn) => ({ tools: [...turn.tools, { name, detail }] }));
        }
      });
      if (controller.signal.aborted) return;
      updateTurn(id, () => result.plan ? { plan: result.plan } : { response: result.text });
      if (!result.plan) remember([{ role: "user", content: request }, { role: "assistant", content: result.text }]);
    } catch (reason) {
      if (controller.signal.aborted) return;
      updateTurn(id, () => ({ error: reason instanceof Error ? reason.message : "助手请求失败" }));
      setInput((current) => current || request);
    } finally {
      if (running.current === controller) {
        running.current = null;
        setBusy(null);
      }
    }
  };

  const approve = async () => {
    if (!lastTurn || !plan || saving.current || planSourceMissing) return;
    saving.current = true;
    setBusy("saving");
    updateTurn(lastTurn.id, () => ({ error: undefined }));
    try {
      const receipt = await submitCanvasPlan(plan);
      resolvePlan(lastTurn, plan, receipt);
      updateTurn(lastTurn.id, () => ({
        plan: undefined, jobIds: receipt.jobIds,
        response: `已将 ${receipt.jobIds.length} 个任务加入「${folder.name}」的绘图队列。`
      }));
    } catch (reason) {
      // 事务失败时保留原方案，可以按原参数重试。
      updateTurn(lastTurn.id, () => ({ error: reason instanceof Error ? reason.message : "加入绘图队列失败" }));
    } finally {
      saving.current = false;
      setBusy(null);
    }
  };

  const adjust = () => {
    if (!lastTurn || !plan || saving.current) return;
    resolvePlan(lastTurn, plan, { cancelled: true });
    updateTurn(lastTurn.id, () => ({ plan: undefined, error: undefined, response: "方案已撤回。可以补充要求后重新生成。" }));
    setInput(hasDeepSeek ? "" : plan.prompts.join("\n"));
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const cancel = () => {
    if (!lastTurn || !running.current) return;
    running.current.abort();
    running.current = null;
    updateTurn(lastTurn.id, () => ({ response: "已停止本轮请求。" }));
    setInput(lastTurn.request);
    setBusy(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const copyExample = () => {
    const directions = source
      ? ["保留参考图主体，改成暖色逆光", "保留参考图主体，改成清晨蓝调"]
      : ["天台乐队海报，日落逆光，右上角留白", "夜街乐队海报，蓝色霓虹，右上角留白"];
    setInput(hasDeepSeek ? "帮我做两版，" + directions.join("。另一个版本是") + "。" : directions.join("\n"));
    inputRef.current?.focus();
  };

  return (
    <aside id="canvas-agent-panel" className="canvas-agent-panel" aria-labelledby="canvas-agent-heading" hidden={!open}>
      <header className="agent-panel-header">
        <span className="agent-panel-icon"><WandSparkles size={19} aria-hidden="true" /></span>
        <div className="agent-panel-title">
          <h2 id="canvas-agent-heading" ref={headingRef} tabIndex={-1}>创作助手</h2>
          <span title={folder.name}>{folder.name}</span>
        </div>
        <span className="agent-engine" data-connected={hasDeepSeek}>{hasDeepSeek ? "DeepSeek" : "本地工具演示"}</span>
        <Button variant="ghost" size="icon-sm" className="agent-icon-button" aria-label="收起创作助手" title="收起创作助手" onClick={onCollapse}>
          <X aria-hidden="true" />
        </Button>
        <button type="button" className="agent-context" aria-expanded={contextOpen} aria-controls="canvas-agent-context-details"
          onClick={() => setContextOpen((current) => !current)}>
          <span className="agent-context-label"><Layers size={14} aria-hidden="true" />上下文</span>
          <span className="agent-context-state">
            {hasDeepSeek ? <span>历史 {history.length}/{MAX_AGENT_HISTORY_TURNS} 轮</span> : null}
            <span>{usage?.promptTokens !== undefined
              ? `上次输入 ${formatCount.format(usage.promptTokens)} tokens`
              : hasDeepSeek ? `模型 ${DEEPSEEK_VISION_CONTEXT_WINDOW}` : "连接 DeepSeek 后统计"}</span>
          </span>
          <ChevronDown size={13} aria-hidden="true" className="agent-context-chevron" />
        </button>
      </header>

      <div className="agent-stream" ref={streamRef} role="region" aria-label="创作对话" tabIndex={0}>
        <section id="canvas-agent-context-details" className="agent-context-details" aria-label="上下文详情" hidden={!contextOpen}>
          <dl>
            <div><dt>DeepSeek Flash 模型窗口</dt><dd>{DEEPSEEK_VISION_CONTEXT_WINDOW}</dd></div>
            <div><dt>请求消息</dt><dd>{usage ? `上次 ${usage.messageCount}/${DEEPSEEK_CHAT_MESSAGE_LIMIT} 条` : `最多 ${DEEPSEEK_CHAT_MESSAGE_LIMIT} 条`}</dd></div>
            <div><dt>单条输入</dt><dd>{formatCount.format(MAX_AGENT_INPUT_CHARS)} 字符</dd></div>
            <div><dt>单次模型输出</dt><dd>{formatCount.format(MAX_AGENT_OUTPUT_TOKENS)} tokens</dd></div>
          </dl>
          {usage?.promptTokens === undefined && usage ? <p>模型回执未包含输入用量。</p> : null}
          <p>每次发送最近 {MAX_AGENT_HISTORY_TURNS} 轮已结束的对话和当前要求。消息上限包含系统消息、工具调用和工具回执。</p>
        </section>
        {turns.length === 0 ? (
          <div className="agent-start">
            <h3>{source ? "这张图，想怎么改？" : "你想创作什么？"}</h3>
            <p>{hasDeepSeek ? (source ? "说说哪些细节要保留，哪些地方要改。" : "写下一个想法，或从画布选一张图继续。") : "本地演示每行生成一张图。"}</p>
            <button type="button" className="agent-example" onClick={copyExample}>
              <Images size={16} aria-hidden="true" />{source ? "试用示例 · 同一张图做两种光线" : "试用示例 · 做两版乐队海报"}<ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        ) : turns.map((turn) => (
          <article className="agent-turn" key={turn.id} aria-label="对话轮次">
            <div className="agent-user-message">
              {turn.reference ? <span className="agent-message-source"><RetryingImage src={turn.reference.url} alt="" />参考图 V{turn.reference.version}</span> : null}
              <p>{turn.request}</p>
            </div>
            <div className="agent-assistant-message">
              {turn.tools.length > 0 ? (
                <details className="agent-tools">
                  <summary><ChevronDown size={14} aria-hidden="true" />工具调用 · {turn.tools.length} 次</summary>
                  <ul>{turn.tools.map((item, index) => <li key={index}><code>{item.name}</code><span>{item.detail}</span></li>)}</ul>
                </details>
              ) : null}
              {turn.plan ? (
                <section className="agent-plan" ref={latestPlanRef} aria-label="待确认的绘图任务">
                  <div className="agent-plan-heading">
                    <span className="agent-plan-icon"><Images size={18} aria-hidden="true" /></span>
                    <div><h3>生成方案</h3><p>{turn.plan.prompts.length} 个绘图任务 · {turn.plan.size === "auto" ? "自动比例" : turn.plan.size}</p></div>
                  </div>
                  <p className="agent-plan-model">{turn.plan.target.model}</p>
                  <ol>{turn.plan.prompts.map((prompt, index) => <li key={index}>{prompt}</li>)}</ol>
                </section>
              ) : null}
              {turn.response ? <p className="agent-reply" role={turn === lastTurn ? "status" : undefined}>{turn.jobIds ? <Check size={15} aria-hidden="true" /> : null}{turn.response}</p> : null}
              {turn.jobIds?.some((id) => jobsById.has(id)) ? (
                <ul className="agent-results" aria-label="绘图任务结果">
                  {turn.jobIds.map((id) => {
                    const job = jobsById.get(id);
                    if (!job) return null;
                    const resultImage = latestImageByJob.get(id);
                    return <li key={id}><button type="button" className="agent-result" onClick={() => onLocateJob(job)}
                      aria-label={`在画布中定位：${job.prompt}`} title="在画布中定位">
                      <span className="agent-result-image">
                        {resultImage ? <RetryingImage src={resultImage.url} alt="" /> :
                          job.status === "running" ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Images size={16} aria-hidden="true" />}
                      </span>
                      <span className="agent-result-text"><strong>{job.prompt}</strong><span data-status={job.status}>{statusLabel[job.status]}</span></span>
                      <LocateFixed size={16} aria-hidden="true" />
                    </button></li>;
                  })}
                </ul>
              ) : null}
              {turn === lastTurn && busy === "thinking" ? <p className="agent-busy" role="status"><Loader2 size={15} className="spin" aria-hidden="true" />正在运行</p> : null}
              {turn.error ? <p className="agent-error" role="alert">{turn.error}</p> : null}
            </div>
          </article>
        ))}
      </div>

      {plan ? (
        <footer className="agent-review">
          <div className="agent-review-information">
            <strong>{getPlanPrice(plan)}</strong>
            <span className="agent-message-source">
              {planSource ? <RetryingImage src={planSource.url} alt="" /> : null}
              {planSource ? `本次使用参考图 V${planSource.version}` : "本次从文字生成"}
            </span>
          </div>
          {planSourceMissing ? <p className="agent-error" role="alert">本次参考图已移出画布，请调整要求。</p> : null}
          <div className="agent-review-actions">
            <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={adjust}>调整要求</Button>
            <Button type="button" className="agent-primary-button" disabled={Boolean(busy) || planSourceMissing} onClick={() => void approve()}>
              {busy === "saving" ? <Loader2 className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />}确认生成 {plan.prompts.length} 张
            </Button>
          </div>
        </footer>
      ) : (
        <form className="agent-compose" onSubmit={(event) => { event.preventDefault(); void start(); }}>
          <div className="agent-attachment">
            <span className="agent-attachment-image">{source ? <RetryingImage src={source.url} alt="已选中的参考图" /> : <ImagePlus size={17} aria-hidden="true" />}</span>
            <label className="agent-reference-picker">
              <span>参考图{source ? ` · V${source.version}` : ""}</span>
              <select aria-label="参考图" value={source ? String(sourceIndex) : sourceMissing ? "missing" : ""}
                onChange={(event) => onSelectImage(event.target.value ? images[Number(event.target.value)] : null)}>
                <option value="">从文字开始</option>
                {sourceMissing ? <option value="missing" disabled>这张图已移出画布，请重新选择</option> : null}
                {images.map((item, index) => <option key={item.jobId + "/" + item.version} value={index}>{item.prompt.slice(0, 60)} · 图 {item.version}</option>)}
              </select>
              <ChevronDown size={14} className="agent-reference-chevron" aria-hidden="true" />
            </label>
            {source ? <Button variant="ghost" size="icon-sm" type="button" className="agent-icon-button" aria-label="定位参考图所在任务" title="定位参考图所在任务"
              onClick={() => { const job = jobsById.get(source.jobId); if (job) onLocateJob(job); }}>
              <LocateFixed aria-hidden="true" />
            </Button> : null}
            {selection ? <Button variant="ghost" size="icon-sm" type="button" className="agent-icon-button" aria-label="移除参考图" title="移除参考图" onClick={() => onSelectImage(null)}>
              <X aria-hidden="true" />
            </Button> : null}
          </div>
          <div className="agent-input-box">
            <label className="sr-only" htmlFor="canvas-agent-request">创作要求</label>
            <textarea id="canvas-agent-request" ref={inputRef} value={input} maxLength={MAX_AGENT_INPUT_CHARS} rows={2} disabled={Boolean(busy)}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void start();
                }
              }}
              placeholder={hasDeepSeek ? "描述你想做的画面或修改…" : "输入提示词，每行生成一张图"} />
            <div className="agent-compose-actions">
              {busy === "thinking" ? <Button type="button" variant="ghost" onClick={cancel}>停止</Button> : input.length ? (
                <span className="agent-input-count" title="输入长度">{formatCount.format(input.length)} / {formatCount.format(MAX_AGENT_INPUT_CHARS)} 字符</span>
              ) : <span className="agent-shortcut">Ctrl / ⌘ + Enter</span>}
              <Button type="submit" className="agent-primary-button" disabled={!input.trim() || Boolean(busy) || sourceMissing}>
                <ArrowUp aria-hidden="true" />发送
              </Button>
            </div>
          </div>
        </form>
      )}
    </aside>
  );
}
