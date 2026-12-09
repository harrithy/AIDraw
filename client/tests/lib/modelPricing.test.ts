import { describe, expect, it } from "vitest";
import { formatModelPrice, getGrokVideoDurationOptions, getModelPrice } from "@/lib/modelPricing";

describe("getModelPrice", () => {
  describe("图片模型（固定单价，按张计费）", () => {
    it("gpt-image-2 固定 0.10 元", () => {
      expect(getModelPrice("gpt-image-2", "std", 0, "off")).toBe(0.10);
    });

    it.each([
      "gpt-image-2.5-flare", "gpt-image-2.5-sunburst",
      "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"
    ])("%s 每张 0.12 元", (model) => {
      expect(getModelPrice(model, "std", 0, "off", "duomi")).toBe(0.12);
    });

    it("nano-banana（gemini）系列单价", () => {
      expect(getModelPrice("gemini-2.5-flash-image", "std", 0, "off")).toBe(0.05);
      expect(getModelPrice("gemini-3-pro-image-preview", "std", 0, "off")).toBe(0.15);
      expect(getModelPrice("gemini-3.1-flash-image-preview", "std", 0, "off")).toBe(0.1);
      expect(getModelPrice("gemini-3.1-flash-lite-image-preview", "std", 0, "off")).toBe(0.05);
      expect(getModelPrice("gemini-nano-banana-2.1", "std", 0, "off")).toBe(0.08);
      expect(formatModelPrice(getModelPrice("gemini-nano-banana-3", "std", 0, "off", "duomi"))).toBe("¥0.10");
    });
  });

  describe("GROK 视频（按秒计费）", () => {
    it("时长选项显示与任务估价相同的金额", () => {
      expect(getGrokVideoDurationOptions("grok-video")).toContainEqual({ value: 30, label: "30 秒 (¥1.80)" });
      expect(getGrokVideoDurationOptions("grok-video-1.5")).toContainEqual({ value: 10, label: "10 秒 (¥1.00 - 默认)" });
    });

    it("grok-video 0.06 元/秒", () => {
      expect(getModelPrice("grok-video", "std", 6, "off")).toBe(0.36);
      expect(getModelPrice("grok-video", "std", 10, "off")).toBe(0.6);
      expect(getModelPrice("grok-video", "std", 30, "off")).toBe(1.8);
    });

    it("grok-video-1.5 0.10 元/秒", () => {
      expect(getModelPrice("grok-video-1.5", "std", 6, "off")).toBe(0.6);
      expect(getModelPrice("grok-video-1.5", "std", 10, "off")).toBe(1);
      expect(getModelPrice("grok-video-1.5", "std", 15, "off")).toBe(1.5);
    });

    it("duration 非法时返回 null", () => {
      expect(getModelPrice("grok-video", "std", NaN, "off")).toBeNull();
      expect(getModelPrice("grok-video-1.5", "std", Infinity, "off")).toBeNull();
      expect(getModelPrice("grok-video", "std", -5, "off")).toBeNull();
    });
  });

  describe("Kling 视频（委托 klingPricing）", () => {
    it("转发 kling 价格", () => {
      expect(getModelPrice("kling-v1", "std", 5, "on")).toBe(0.8);
      expect(getModelPrice("kling-v3", "std", 5, "off")).toBe(2.4);
    });
  });

  describe("服务商", () => {
    it.each(["grsai", "custom", "mock", "deepseek"] as const)("%s 不使用多米价格", (provider) => {
      expect(getModelPrice("gpt-image-2", "std", 0, "off", provider)).toBeNull();
    });

    it("多米专用适配器使用多米价格", () => {
      expect(getModelPrice("gemini-2.5-flash-image", "std", 0, "off", "nano-banana")).toBe(0.05);
      expect(getModelPrice("kling-v3", "std", 5, "off", "kling")).toBe(2.4);
    });
  });

  describe("未知模型", () => {
    it("返回 null", () => {
      expect(getModelPrice("kling-v9", "std", 5, "off")).toBeNull();
      expect(getModelPrice("gpt-image-2-vip", "std", 0, "off")).toBeNull();
      expect(getModelPrice("nano-banana", "std", 0, "off")).toBeNull();
    });
  });
});

describe("formatModelPrice", () => {
  it("复用 kling 的价格格式化", () => {
    expect(formatModelPrice(null)).toBe("价格未知");
    expect(formatModelPrice(0.06)).toBe("¥0.06");
    expect(formatModelPrice(0.3)).toBe("¥0.30");
  });
});
