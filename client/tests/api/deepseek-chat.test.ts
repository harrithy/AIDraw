import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import handler from "../../api/deepseek-chat";
import { canvasAgentTools } from "@/lib/canvasAgentProtocol";

const toolCall = (id: string, name = "read_canvas", args = "{}") => ({
  id,
  type: "function",
  function: { name, arguments: args }
});

const assistantRequest = (calls: unknown[]) => ({ role: "assistant", content: null, tool_calls: calls });
const toolResult = (id: string, content = "{}") => ({ role: "tool", tool_call_id: id, content });
const user = (content: string) => ({ role: "user", content });

const validHistory = [
  user("读一下当前画布"),
  assistantRequest([toolCall("call-read")]),
  toolResult("call-read", JSON.stringify({ folder: "画布" })),
  user("按刚才的方案生成两张图")
];

const payload = (overrides: Record<string, unknown> = {}) => ({
  apiKey: "sk-test",
  model: "deepseek-v4-flash-vision-exp",
  messages: [user("画一张猫")],
  thinking: { type: "disabled" },
  max_tokens: 4096,
  stream: false,
  canvasAgent: true,
  ...overrides
});

describe("DeepSeek 代理的画布工具模式", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response(
      JSON.stringify({
        choices: [{ message: { role: "assistant", content: "好的" } }],
        usage: { prompt_tokens: 840, completion_tokens: 31, total_tokens: 871 }
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    ));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const call = async (body: unknown) => {
    const req = Object.assign(Readable.from([JSON.stringify(body)]), {
      method: "POST",
      headers: {},
      socket: { remoteAddress: "203.0.113.77" }
    }) as unknown as IncomingMessage;
    const end = vi.fn();
    const res = Object.assign(
      { statusCode: 0, headersSent: false, setHeader: vi.fn(), end },
      {}
    ) as unknown as ServerResponse;
    await handler(req, res);
    const raw = end.mock.calls[0]?.[0];
    return { status: (res as unknown as { statusCode: number }).statusCode, payload: raw ? JSON.parse(String(raw)) : null };
  };

  const upstreamBody = (index = 0) => JSON.parse(String((fetchMock.mock.calls[index]?.[1] as RequestInit).body));

  it("开启画布工具时注入工具清单，并透传完整的调用与回执历史", async () => {
    const result = await call(payload({ messages: validHistory }));

    expect(result.status).toBe(200);
    expect(result.payload.usage).toEqual({ prompt_tokens: 840, completion_tokens: 31, total_tokens: 871 });
    expect(fetchMock).toHaveBeenCalledOnce();
    const upstream = upstreamBody();
    expect(upstream.tools).toEqual(canvasAgentTools);
    expect(upstream.messages).toEqual(validHistory);
    expect(upstream.stream).toBe(false);
  });

  it("普通润写请求不注入任何工具", async () => {
    const result = await call(payload({ canvasAgent: undefined, messages: validHistory.slice(0, 1) }));

    expect(result.status).toBe(200);
    expect(upstreamBody()).not.toHaveProperty("tools");
    expect(upstreamBody().messages).toEqual([user("读一下当前画布")]);
  });

  it.each([
    ["未开启画布工具却带 tool_calls", payload({ canvasAgent: undefined, messages: validHistory })],
    ["工具调用缺少回执", payload({ messages: validHistory.slice(0, 2) })],
    ["回执找不到对应调用", payload({ messages: [user("读画布"), toolResult("call-missing")] })],
    ["回执 ID 与调用不匹配", payload({
      messages: [user("读画布"), assistantRequest([toolCall("call-read")]), toolResult("call-other")]
    })],
    ["调用未完成就插入新的用户消息", payload({
      messages: [user("读画布"), assistantRequest([toolCall("call-read")]), user("继续")]
    })],
    ["使用未注册的工具名", payload({
      messages: [user("删除画布"), assistantRequest([toolCall("call-1", "delete_canvas")]), toolResult("call-1")]
    })],
    ["单轮工具调用超过 4 个", payload({
      messages: [user("读画布"), assistantRequest([
        toolCall("call-1"), toolCall("call-2"), toolCall("call-3"), toolCall("call-4"), toolCall("call-5")
      ])]
    })],
    ["工具参数超过 24000 字符", payload({
      messages: [user("读画布"), assistantRequest([toolCall("call-1", "read_canvas", "x".repeat(24_001))])]
    })],
    ["工具回执内容不是字符串", payload({
      messages: [user("读画布"), assistantRequest([toolCall("call-1")]), { role: "tool", tool_call_id: "call-1", content: 1 }]
    })]
  ])("拒绝不合法的工具历史：%s", async (_title, body) => {
    const result = await call(body);

    expect(result.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("多轮调用必须先全部回执才能继续下一轮", async () => {
    const twoCalls = [
      user("读画布并生成"),
      assistantRequest([toolCall("call-1"), toolCall("call-2", "create_image_jobs", JSON.stringify({ prompts: ["猫"] }))]),
      toolResult("call-1"),
      toolResult("call-2", JSON.stringify({ jobIds: ["job-a"] })),
      user("再生成一张狗")
    ];

    expect((await call(payload({ messages: twoCalls }))).status).toBe(200);
    expect(upstreamBody().messages).toEqual(twoCalls);
  });

  it("超过 16 条消息或缺少 Key 时直接拒绝", async () => {
    const tooMany = Array.from({ length: 17 }, (_, index) => user(`第 ${index} 条`));
    expect((await call(payload({ messages: tooMany }))).status).toBe(400);
    expect((await call(payload({ apiKey: "  " }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("上游错误按原状态码返回，方便前端展示模型原因", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "模型维护中" } }), {
      status: 503,
      headers: { "Content-Type": "application/json" }
    }));

    const result = await call(payload());

    expect(result.status).toBe(503);
    expect(result.payload).toEqual({ error: { message: "模型维护中" } });
  });
});
