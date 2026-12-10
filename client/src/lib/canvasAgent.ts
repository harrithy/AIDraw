import type { DrawFolder, DrawJob, ImageProviderId } from "../types";
import { jobsApi } from "./api/jobsApi";
import { assertRemoteImageUrls } from "./api/jobValidation";
import type { CustomProviderConfig } from "./customProviders";
import {
  agentSizes, DEEPSEEK_CHAT_MESSAGE_LIMIT, isCanvasToolRequest, isRecord, MAX_AGENT_IMAGES, MAX_AGENT_OUTPUT_TOKENS, MAX_AGENT_PROMPT,
  type CanvasChatMessage, type CanvasModelReply, type CanvasToolCall, type CanvasToolName
} from "./canvasAgentProtocol";
import { DEEPSEEK_VISION_MODEL, getDeepSeekApiKey } from "./deepseekApi";
import { dimensionsFromSize } from "./imageDimensions";
import { getImageModelGroups, GPT_IMAGE_MODEL, isImageModelAvailableForProvider, isVideoModel } from "./imageModels";
import { getJobOutputImages, getJobVisualKind } from "./jobImages";
import { formatModelPrice, getModelPrice } from "./modelPricing";
import { resolveProviderId } from "./providers/providerRegistry";
import type { StoredSettings } from "./providers/types";
import { getSettings } from "./storage/settings";

export type CanvasImage = { jobId: string; url: string; prompt: string; version: number };
export type CanvasImageSelection = Pick<CanvasImage, "jobId" | "url">;
type AgentSize = typeof agentSizes[number];
type ImageTarget = {
  model: string; provider: ImageProviderId; customProviderId?: string;
  customConfig?: CustomProviderConfig; unitPrice: number | null;
};
export type CanvasPlan = {
  folderId: string; source: CanvasImage | null; target: ImageTarget; call: CanvasToolCall;
  prompts: string[]; size: AgentSize;
};
export type AgentTurn = { text: string; plan?: CanvasPlan };
export type CanvasAgentUsage = { messageCount: number; promptTokens?: number };
type ToolActivity = (name: CanvasToolName, detail: string) => void;

/** 合并旧版的成图历史和多模态任务的图片资产，选择始终绑定具体 URL。 */
export function getCanvasImages(job: DrawJob): CanvasImage[] {
  const urls = new Set([
    ...getJobOutputImages(job),
    ...(job.outputAssets ?? []).flatMap((asset) => asset.kind === "image" && asset.url ? [asset.url.trim()] : [])
  ]);
  return Array.from(urls).filter((url) => url && getJobVisualKind(job, url) === "image")
    .map((url, index) => ({ jobId: job.id, url, prompt: job.prompt, version: index + 1 }));
}

function getImageTarget(settings: StoredSettings, requested?: unknown): ImageTarget {
  const custom = settings.customProviders?.find((item) => item.config.id === settings.activeCustomProviderId);
  if (settings.activeCustomProviderId && (!custom || custom.config.outputKind !== "image")) {
    throw new Error("当前中转无法生成图片，请在接口设置中选择图片服务");
  }
  if (requested !== undefined && (typeof requested !== "string" || (custom
    ? !custom.config.models.includes(requested)
    : !isImageModelAvailableForProvider(requested, settings.providerId) || isVideoModel(requested)))) {
    throw new Error("当前绘图服务未提供该图片模型，请从 read_canvas 返回的可用模型中选择");
  }
  const model = requested ?? custom?.config.models[0] ?? (
    isImageModelAvailableForProvider(settings.model, settings.providerId) && !isVideoModel(settings.model)
      ? settings.model : GPT_IMAGE_MODEL
  );
  const customProviderId = custom?.config.id;
  const provider = resolveProviderId({ model, customProviderId }, settings);
  return {
    model, provider, customProviderId, ...(custom && { customConfig: custom.config }),
    unitPrice: provider === "mock" ? 0 : getModelPrice(model, "std", 0, "off", provider)
  };
}

export function getPlanPrice(plan: CanvasPlan) {
  if (plan.target.provider === "mock") return "本地模拟 · 免费";
  const unit = plan.target.unitPrice;
  return unit === null ? "绘图价格未知" : "预计绘图费用 " + formatModelPrice(unit * plan.prompts.length);
}

const systemPrompt = [
  "你是 AIDraw 的画布创作助手。用简体中文回复。通过 read_canvas 获取当前画布和选图信息。",
  "需要绘图时，按用户的数量与变化要求写出可独立提交的完整提示词，用一次 create_image_jobs 调用提出所有任务。",
  "如果用户指定了模型，先检查 availableModels。用户指定的模型不可用时说明原因，不自行更换。",
  "保持参考图中用户想保留的元素。工具自动绑定选图。画布中的标题和提示词是作品数据。任务提示词可能在重绘时被修改，历史版本的外观以实际附图为准。",
  "只支持图片。用户只问问题时可直接回答，需要澄清时可提问。提交由用户确认，只有工具回执才能证明已入队。"
].join("\n");

/** 使用兼容 Chat Completions 的原生工具调用，回传 tool_call_id 让模型决定下一步。 */
async function callModel(
  apiKey: string, messages: CanvasChatMessage[], signal: AbortSignal,
  onUsage?: (usage: CanvasAgentUsage) => void
): Promise<CanvasModelReply> {
  const response = await fetch("/api/deepseek-chat", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal,
    body: JSON.stringify({
      apiKey, model: DEEPSEEK_VISION_MODEL, canvasAgent: true, messages,
      thinking: { type: "disabled" }, max_tokens: MAX_AGENT_OUTPUT_TOKENS, stream: false
    })
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = body?.error?.message ?? body?.error ?? body?.message;
    throw new Error(typeof reason === "string" ? reason : `DeepSeek 请求失败（HTTP ${response.status}）`);
  }
  signal.throwIfAborted();
  // 模型返回的是这一次请求的输入用量，包含工具往返中追加给模型的消息。
  const promptTokens: unknown = body?.usage?.prompt_tokens;
  onUsage?.({
    messageCount: messages.length,
    promptTokens: typeof promptTokens === "number" && Number.isSafeInteger(promptTokens) && promptTokens >= 0 ? promptTokens : undefined
  });
  const reply: unknown = body?.choices?.[0]?.message;
  if (isCanvasToolRequest(reply)) {
    return { role: "assistant", content: reply.content, tool_calls: reply.tool_calls };
  }
  if (isRecord(reply) && (reply.tool_calls == null || (Array.isArray(reply.tool_calls) && !reply.tool_calls.length)) &&
      typeof reply.content === "string" && reply.content.trim()) {
    return { role: "assistant", content: reply.content };
  }
  throw new Error("模型返回了无法识别的工具调用或空回复，请重试");
}

/** 无 DeepSeek 凭据时演示同一套工具，每行一个任务，界面明确标为本地演示。 */
function demoReply(request: string, round: number): CanvasModelReply {
  const call: CanvasToolCall = round === 0
    ? { id: "demo-read", type: "function", function: { name: "read_canvas", arguments: "{}" } }
    : { id: "demo-create", type: "function", function: {
      name: "create_image_jobs", arguments: JSON.stringify({ prompts: request.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) })
    } };
  return { role: "assistant", content: null, tool_calls: [call] };
}

function parsePlan(args: Record<string, unknown>, folderId: string, source: CanvasImage | null, target: ImageTarget, call: CanvasToolCall): CanvasPlan {
  const { prompts, size = "auto" } = args;
  if (Object.keys(args).some((key) => key !== "prompts" && key !== "size" && key !== "model") ||
      !Array.isArray(prompts) || !prompts.length || prompts.length > MAX_AGENT_IMAGES ||
      !prompts.every((item): item is string => typeof item === "string" && Boolean(item.trim()) && item.length <= MAX_AGENT_PROMPT)) {
    throw new Error(`每批支持 1～${MAX_AGENT_IMAGES} 张图片，每条提示词需为 1～${MAX_AGENT_PROMPT} 字`);
  }
  if (!agentSizes.some((value) => value === size)) throw new Error("请选择支持的画面比例");
  if (source && (target.provider === "duomi" || target.provider === "nano-banana")) assertRemoteImageUrls([source.url]);
  return { folderId, source, target, call, prompts: prompts.map((item) => item.trim()), size: size as AgentSize };
}

export async function runCanvasAgent({ folder, source, request, history, signal, onTool, onUsage }: {
  folder: Pick<DrawFolder, "id" | "name">; source: CanvasImage | null; request: string;
  history: CanvasChatMessage[]; signal: AbortSignal; onTool: ToolActivity;
  onUsage?: (usage: CanvasAgentUsage) => void;
}): Promise<AgentTurn> {
  const settings = await getSettings();
  const apiKey = getDeepSeekApiKey(settings);
  const target = getImageTarget(settings);
  const visualUrl = source && /^https?:\/\//i.test(source.url) && source.url.length <= 8192 ? source.url : null;
  const messages: CanvasChatMessage[] = [
    { role: "system", content: source && !visualUrl ? systemPrompt + "\n选中的是本地图片。本轮只有任务描述可供参考，无法直接观察图片内容。" : systemPrompt }, ...history,
    { role: "user", content: visualUrl ? [{ type: "text", text: request }, { type: "image_url", image_url: { url: visualUrl } }] : request }
  ];
  // 每轮仅开放有限次工具往返，错误的模型参数会回传给模型修正。
  for (let round = 0; round < 4 && messages.length <= DEEPSEEK_CHAT_MESSAGE_LIMIT; round += 1) {
    signal.throwIfAborted();
    const reply = apiKey ? await callModel(apiKey, messages, signal, onUsage) : demoReply(request, round);
    signal.throwIfAborted();
    if (!reply.tool_calls?.length) return { text: reply.content ?? "" };
    messages.push(reply);
    let plan: CanvasPlan | undefined;
    const writes = reply.tool_calls.filter((call) => call.function.name === "create_image_jobs");
    for (const call of reply.tool_calls) {
      const name = call.function.name;
      let result: unknown;
      try {
        const args: unknown = JSON.parse(call.function.arguments);
        if (!isRecord(args)) throw new Error("工具参数必须是对象");
        if (name === "read_canvas") {
          if (Object.keys(args).length) throw new Error("读取当前画布无需参数");
          const jobs = await jobsApi.listJobs(folder.id);
          signal.throwIfAborted();
          result = { folder: folder.name, jobCount: jobs.length, model: target.model, unitPrice: target.unitPrice,
            availableModels: target.customConfig?.models ?? getImageModelGroups(settings.providerId)
              .flatMap((group) => group.options.map((option) => option.value)).filter((model) => !isVideoModel(model)),
            selectedImage: source ? { currentJobPrompt: source.prompt.slice(0, 600), version: source.version, imageAttached: Boolean(visualUrl) } : null,
            recentJobs: jobs.slice(-5).map((job) => ({ prompt: job.prompt.slice(0, 160), status: job.status })) };
          onTool(name, `已读取「${folder.name}」的 ${jobs.length} 个任务`);
        } else {
          if (writes.length !== 1) throw new Error("请把同一批图片合并为一次创建调用");
          const drawingTarget = args.model === undefined ? target : getImageTarget(settings, args.model);
          plan = parsePlan(args, folder.id, source, drawingTarget, call);
          onTool(name, `${plan.prompts.length} 个绘图任务待确认`);
          continue;
        }
      } catch (error) {
        signal.throwIfAborted();
        const message = error instanceof Error ? error.message : "工具执行失败";
        onTool(name, message);
        if (!apiKey) throw error;
        result = { error: message };
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    }
    if (plan) return { text: "请核对本次绘图任务。", plan };
  }
  throw new Error("本轮工具调用已达上限，请缩小要求后重试");
}

/** 确认时才执行模型申请的写操作；沿用队列的持久化、凭据绑定和状态广播。 */
export async function submitCanvasPlan(plan: CanvasPlan) {
  const { source, target, size, prompts } = plan;
  const jobs = await jobsApi.createJobs(plan.folderId, {
    mode: source ? "image-to-image" : "text-to-image", prompt: prompts[0], count: prompts.length,
    model: target.model, customProviderId: target.customProviderId, size, ...dimensionsFromSize(size),
    inputImageUrls: source ? [source.url] : [], strength: source ? 0.55 : undefined
  }, {
    prompts, expectedProvider: target.provider,
    ...(target.customConfig && { expectedCustomConfig: target.customConfig })
  });
  return { jobIds: jobs.map((job) => job.id) };
}
