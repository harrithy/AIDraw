/** 前后端共用的画布工具协议。工具清单由同源接口提供，模型只能操作当前画布。 */
export const MAX_AGENT_IMAGES = 8;
export const MAX_AGENT_PROMPT = 2000;
export const MAX_AGENT_INPUT_CHARS = 6000;
export const MAX_AGENT_HISTORY_TURNS = 2;
export const MAX_AGENT_OUTPUT_TOKENS = 4096;
export const DEEPSEEK_CHAT_MESSAGE_LIMIT = 16;
export const agentSizes = ["auto", "1:1", "3:2", "2:3", "16:9", "9:16"] as const;

export const canvasAgentTools = [
  {
    type: "function",
    function: {
      name: "read_canvas",
      description: "读取当前文件夹的任务概况、选中的成图版本和可用绘图模型。",
      parameters: { type: "object", properties: {}, additionalProperties: false }
    }
  },
  {
    type: "function",
    function: {
      name: "create_image_jobs",
      description: "请求创建一批图片任务，每条提示词生成一张。用户确认后入队，自动引用用户选中的那张成图。",
      parameters: {
        type: "object",
        properties: {
          prompts: { type: "array", minItems: 1, maxItems: MAX_AGENT_IMAGES, items: { type: "string", maxLength: MAX_AGENT_PROMPT } },
          model: { type: "string", description: "用户点名模型时填写 read_canvas 返回的可用模型 ID，省略则使用当前绘图模型。" },
          size: { type: "string", enum: agentSizes, description: "本批图片的宽高比，默认 auto。" }
        },
        required: ["prompts"],
        additionalProperties: false
      }
    }
  }
] as const;

export type CanvasToolName = typeof canvasAgentTools[number]["function"]["name"];
export type CanvasToolCall = { id: string; type: "function"; function: { name: CanvasToolName; arguments: string } };
export type CanvasModelReply = { role: "assistant"; content: string | null; tool_calls?: CanvasToolCall[] };
export type CanvasToolResult = { role: "tool"; tool_call_id: string; content: string };
export type CanvasChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[] }
  | CanvasModelReply | CanvasToolResult;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isToolId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 128;

/** 只回放已注册的工具调用，限制参数体积，并保留上游分配的调用 ID。 */
export const isCanvasToolCall = (value: unknown): value is CanvasToolCall => {
  if (!isRecord(value) || !isToolId(value.id) || value.type !== "function" || !isRecord(value.function)) return false;
  const fn = value.function;
  return canvasAgentTools.some((tool) => tool.function.name === fn.name) &&
    typeof fn.arguments === "string" && fn.arguments.length <= 24000;
};

export const isCanvasToolRequest = (value: unknown): value is CanvasModelReply & { tool_calls: CanvasToolCall[] } =>
  isRecord(value) && value.role === "assistant" && (value.content === null || typeof value.content === "string") &&
  Array.isArray(value.tool_calls) && value.tool_calls.length > 0 && value.tool_calls.length <= 4 &&
  value.tool_calls.every(isCanvasToolCall);

export const isCanvasToolResult = (value: unknown): value is CanvasToolResult =>
  isRecord(value) && value.role === "tool" && isToolId(value.tool_call_id) && typeof value.content === "string";
