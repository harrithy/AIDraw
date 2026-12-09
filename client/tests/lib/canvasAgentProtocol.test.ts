import { describe, expect, it } from "vitest";
import {
  agentSizes,
  canvasAgentTools,
  isCanvasToolCall,
  isCanvasToolRequest,
  isCanvasToolResult,
  isRecord,
  MAX_AGENT_IMAGES,
  MAX_AGENT_PROMPT,
  type CanvasToolCall
} from "@/lib/canvasAgentProtocol";

const toolCall = (overrides: Record<string, unknown> = {}): unknown => ({
  id: "call-1",
  type: "function",
  function: { name: "read_canvas", arguments: "{}" },
  ...overrides
});

describe("画布助手工具协议", () => {
  it("只注册两个工具，并限制单批图片数量与提示词长度", () => {
    expect(canvasAgentTools.map((tool) => tool.function.name)).toEqual(["read_canvas", "create_image_jobs"]);
    const createTool = canvasAgentTools[1].function.parameters as {
      properties: { prompts: { minItems: number; maxItems: number; items: { maxLength: number } }; size: { enum: readonly string[] } };
      required: readonly string[];
    };
    expect(createTool.properties.prompts.minItems).toBe(1);
    expect(createTool.properties.prompts.maxItems).toBe(MAX_AGENT_IMAGES);
    expect(createTool.properties.prompts.items.maxLength).toBe(MAX_AGENT_PROMPT);
    expect(createTool.properties.size.enum).toEqual(agentSizes);
    expect(createTool.required).toEqual(["prompts"]);
  });

  it("识别合法工具调用，拒绝未注册工具与超长参数", () => {
    const valid: CanvasToolCall = {
      id: "call-1",
      type: "function",
      function: { name: "create_image_jobs", arguments: JSON.stringify({ prompts: ["一只猫"] }) }
    };
    expect(isCanvasToolCall(valid)).toBe(true);
    expect(isCanvasToolCall(toolCall())).toBe(true);
    expect(isCanvasToolCall(toolCall({ id: "" }))).toBe(false);
    expect(isCanvasToolCall(toolCall({ id: "x".repeat(129) }))).toBe(false);
    expect(isCanvasToolCall(toolCall({ type: "other" }))).toBe(false);
    expect(isCanvasToolCall(toolCall({ function: { name: "delete_canvas", arguments: "{}" } }))).toBe(false);
    expect(isCanvasToolCall(toolCall({ function: { name: "read_canvas", arguments: 42 } }))).toBe(false);
    expect(
      isCanvasToolCall(toolCall({ function: { name: "read_canvas", arguments: "x".repeat(24_001) } }))
    ).toBe(false);
    expect(isCanvasToolCall(null)).toBe(false);
    expect(isCanvasToolCall([])).toBe(false);
  });

  it("识别带工具调用的助手消息，限制单轮调用数量", () => {
    const request = (calls: unknown[], overrides: Record<string, unknown> = {}) => ({
      role: "assistant",
      content: null,
      tool_calls: calls,
      ...overrides
    });
    expect(isCanvasToolRequest(request([toolCall()]))).toBe(true);
    expect(isCanvasToolRequest(request([toolCall()], { content: "我来规划一下" }))).toBe(true);
    expect(isCanvasToolRequest(request([]))).toBe(false);
    expect(isCanvasToolRequest(request([toolCall(), toolCall({ id: "call-2" }), toolCall({ id: "call-3" }), toolCall({ id: "call-4" }), toolCall({ id: "call-5" })]))).toBe(false);
    expect(isCanvasToolRequest(request([toolCall({ function: { name: "unknown", arguments: "{}" } })]))).toBe(false);
    expect(isCanvasToolRequest(request([toolCall()], { content: { text: "对象内容" } }))).toBe(false);
    expect(isCanvasToolRequest(request([toolCall()], { role: "user" }))).toBe(false);
    expect(isCanvasToolRequest({ role: "assistant", content: "普通回复" })).toBe(false);
  });

  it("识别工具回执消息", () => {
    expect(isCanvasToolResult({ role: "tool", tool_call_id: "call-1", content: "{}" })).toBe(true);
    expect(isCanvasToolResult({ role: "tool", tool_call_id: "call-1", content: "" })).toBe(true);
    expect(isCanvasToolResult({ role: "tool", tool_call_id: "", content: "{}" })).toBe(false);
    expect(isCanvasToolResult({ role: "tool", tool_call_id: "x".repeat(129), content: "{}" })).toBe(false);
    expect(isCanvasToolResult({ role: "tool", tool_call_id: "call-1", content: 1 })).toBe(false);
    expect(isCanvasToolResult({ role: "assistant", tool_call_id: "call-1", content: "{}" })).toBe(false);
  });

  it("isRecord 只接受普通对象", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord("text")).toBe(false);
    expect(isRecord(3)).toBe(false);
  });
});
