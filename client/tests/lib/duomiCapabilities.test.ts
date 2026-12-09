import { describe, expect, it } from "vitest";
import {
  DUOMI_CAPABILITIES,
  getDuomiCapabilitiesByCategory,
  getDuomiCapability,
  getDuomiCapabilityPriceLabel,
  isDuomiCapabilitySubmittable
} from "@/lib/duomiCapabilities";

describe("多米能力注册表", () => {
  it.each(["image.nano-banana.generate", "image.nano-banana.edit"])("%s 可提交 Nano Banana 3 并显示每次 ¥0.10", (id) => {
    const capability = getDuomiCapability(id)!;
    const model = "gemini-nano-banana-3";
    expect(capability.fields.find((field) => field.key === "model")?.options).toContainEqual({ label: model, value: model });
    expect(getDuomiCapabilityPriceLabel(capability, { model })).toBe("¥0.10/次");
  });
  it("能力 ID 唯一且覆盖全部一级分类", () => {
    expect(DUOMI_CAPABILITIES).toHaveLength(57);
    expect(new Set(DUOMI_CAPABILITIES.map((item) => item.id)).size).toBe(DUOMI_CAPABILITIES.length);
    expect(["image", "video", "music", "tool"].every((category) =>
      getDuomiCapabilitiesByCategory(category as never).length > 0
    )).toBe(true);
  });

  it("异步与同步协议数量匹配文档索引", () => {
    expect(DUOMI_CAPABILITIES.filter((item) => item.query.strategy === "none")).toHaveLength(5);
    expect(DUOMI_CAPABILITIES.filter((item) => item.query.strategy !== "none")).toHaveLength(52);
  });

  it("保留停用和开发中能力的风险状态", () => {
    expect(getDuomiCapability("video.pix.generate")?.status).toBe("disabled");
    expect(getDuomiCapability("image.kling.try-on")?.status).toBe("disabled");
    expect(isDuomiCapabilitySubmittable(getDuomiCapability("image.kling.try-on")!)).toBe(false);
    expect(getDuomiCapability("video.seedance.generate")?.status).toBe("developing");
  });

  it("显示 GPT Image 与 GROK 的现行费率及视频参数", () => {
    expect(getDuomiCapability("image.gpt-image-2")?.priceLabel).toBe("¥0.10 - ¥0.12/张");
    const grok = getDuomiCapability("video.grok.generate");
    expect(grok?.priceLabel).toBe("¥0.06 - ¥0.10/秒");
    expect(grok?.fields.find((field) => field.key === "image_urls")?.max).toBe(7);
    const veoQuality = getDuomiCapability("video.veo.generate")?.fields.find((field) => field.key === "quality");
    expect(veoQuality?.options?.map((option) => option.value)).toEqual(["720p", "1080p"]);
  });

  it("每项能力均有来源、价格、创建协议和认证配置", () => {
    for (const item of DUOMI_CAPABILITIES) {
      expect(item.sourceDocId).toMatch(/^(api|doc)-/);
      expect(item.priceLabel.length).toBeGreaterThan(0);
      expect(item.create.path.startsWith("/")).toBe(true);
      expect(item.auth.style.length).toBeGreaterThan(0);
    }
  });

  it("保留文档中的特殊鉴权和异步创建路径", () => {
    expect(getDuomiCapability("image.midjourney.blend")?.auth).toEqual({
      style: "key-header",
      name: "key"
    });
    expect(getDuomiCapability("image.midjourney.blend")?.fields[0]).toMatchObject({
      key: "base64Array",
      type: "url-list",
      required: true
    });
    expect(getDuomiCapability("music.suno.upload")?.auth).toEqual({
      style: "key-header",
      name: "key"
    });
    expect(getDuomiCapability("video.seedance.generate")?.auth).toEqual({ style: "authorization" });
    expect(getDuomiCapability("image.gpt-image-2")?.create.path).toBe(
      "/v1/images/generations?async=true"
    );
  });

  it("使用文档声明的 wire 类型，而不是 UI 布尔值", () => {
    const pixAudio = getDuomiCapability("video.pix.generate")?.fields.find(
      (field) => field.key === "audio"
    );
    const sunoGptPrompt = getDuomiCapability("music.suno.generate")?.fields.find(
      (field) => field.key === "gpt_description_prompt"
    );
    const sunoMetadata = getDuomiCapability("music.suno.generate")?.fields.find(
      (field) => field.key === "metadata"
    );
    const klingSound = getDuomiCapability("video.kling.text")?.fields.find(
      (field) => field.key === "sound"
    );

    expect(pixAudio).toMatchObject({ type: "select", defaultValue: 1 });
    expect(pixAudio?.options?.map((option) => option.value)).toEqual([0, 1]);
    // 文档已下线 custom_mode，新字段为 gpt_description_prompt 与 metadata
    expect(getDuomiCapability("music.suno.generate")?.fields.find((field) => field.key === "custom_mode")).toBeUndefined();
    expect(sunoGptPrompt).toMatchObject({ type: "text" });
    expect(sunoMetadata).toMatchObject({ type: "json" });
    expect(klingSound?.options?.map((option) => option.value)).toEqual(["on", "off"]);
    expect(
      getDuomiCapability("video.pika.text")?.fields.find((field) => field.key === "model")?.type
    ).toBe("number");
    expect(
      getDuomiCapability("video.kling.dm-text")?.fields.find((field) => field.key === "cfg")?.type
    ).toBe("text");
    expect(
      getDuomiCapability("video.kling.multi-image")?.fields.find(
        (field) => field.key === "duration"
      )
    ).toMatchObject({ type: "text", defaultValue: "5" });
  });

  it("覆盖关键必填字段、回调和 SUNO 后处理参数", () => {
    const requiredFields = (capabilityId: string) =>
      getDuomiCapability(capabilityId)?.fields.filter((field) => field.required).map((field) => field.key);

    expect(requiredFields("image.kling.generate")).toEqual(["model_name", "prompt"]);
    expect(requiredFields("video.runway.image")).toContain("options");
    expect(requiredFields("video.luma.generate")).toContain("image_url");
    expect(requiredFields("video.pika.reference")).toContain("sfx");
    expect(requiredFields("music.suno.concat")).toContain("callback_url");

    for (const capabilityId of [
      "video.runway.video",
      "video.luma.extend",
      "video.pika.text",
      "video.pika.image",
      "video.pika.reference",
      "video.kling.dm-image",
      "video.kling.dm-extend",
      "video.kling.effects",
      "audio.kling.text-effect",
      "audio.kling.video-effect"
    ]) {
      expect(requiredFields(capabilityId)).toContain("callback_url");
    }

    expect(getDuomiCapability("music.suno.speed")?.fields.map((field) => field.key)).toEqual([
      "task_id",
      "speed_multiplier",
      "keep_pitch",
      "title"
    ]);
    expect(getDuomiCapability("music.suno.crop")?.fields.map((field) => field.key)).toEqual([
      "task_id",
      "crop_start_s",
      "crop_end_s",
      "is_crop_remove"
    ]);
    expect(getDuomiCapability("music.suno.timing")?.fields.map((field) => field.key)).toEqual([
      "task_id",
      "clip_id"
    ]);
    expect(getDuomiCapability("music.suno.midi")?.fields.map((field) => field.key)).toEqual([
      "task_id",
      "clip_id"
    ]);
  });

  it("覆盖官方主体分页查询与 SUNO 配乐/人声扩展", () => {
    const presets = getDuomiCapability("tool.kling.presets-elements");
    expect(presets?.create).toMatchObject({
      method: "GET",
      path: "/api/video/kling/v1/general/presets-elements"
    });
    expect(presets?.query.strategy).toBe("none");
    expect(presets?.fields.map((field) => field.key)).toEqual(["pageNum", "pageSize"]);
    expect(presets?.fields.find((field) => field.key === "pageSize")?.defaultValue).toBe(30);

    const underpainting = getDuomiCapability("music.suno.underpainting");
    expect(underpainting?.fixedParams).toEqual({
      mv: "chirp-bluejay",
      task: "underpainting",
      prompt: "",
      override_fields: ["prompt", "tags"]
    });
    expect(underpainting?.create.contentType).toBe("multipart/form-data");
    expect(underpainting?.query.strategy).toBe("shared");
    expect(underpainting?.fields.map((field) => field.key)).toEqual([
      "underpainting_clip_id",
      "tags",
      "underpainting_start_s",
      "underpainting_end_s",
      "title",
      "callback_url"
    ]);

    const overpainting = getDuomiCapability("music.suno.overpainting");
    expect(overpainting?.fixedParams).toEqual({
      mv: "chirp-bluejay",
      task: "overpainting",
      override_fields: ["prompt", "tags"]
    });
    expect(overpainting?.fields.map((field) => field.key)).toEqual([
      "overpainting_clip_id",
      "prompt",
      "tags",
      "overpainting_start_s",
      "overpainting_end_s",
      "title",
      "callback_url"
    ]);
  });

  it("停止提交 Sora 新任务，保留历史任务的时长和查询协议", () => {
    const sora = getDuomiCapability("video.sora.generate")!;
    expect(isDuomiCapabilitySubmittable(sora)).toBe(false);
    expect(sora.priceLabel).toBe("已停用");
    expect(sora.query).toMatchObject({ method: "GET", path: "/v1/videos/tasks/{task_id}" });
    const soraDuration = sora.fields.find((field) => field.key === "duration");
    expect(soraDuration?.type).toBe("select");
    expect(soraDuration?.options?.map((option) => option.value)).toEqual([4, 8, 10, 12, 15, 25]);
    expect(soraDuration?.defaultValue).toBe(4);
  });

  it("修正 GPT 尺寸枚举和 PIX 音色列表", () => {
    const gptSize = getDuomiCapability("image.gpt-image-2")?.fields.find((field) => field.key === "size");
    expect(gptSize?.type).toBe("select");
    expect(gptSize?.defaultValue).toBe("auto");
    expect(gptSize?.options?.map((option) => option.value)).toContain("1024x1024");

    const gptModel = getDuomiCapability("image.gpt-image-2")?.fields.find(
      (field) => field.key === "model"
    );
    expect(gptModel?.type).toBe("select");
    expect(gptModel?.defaultValue).toBe("gpt-image-2");
    expect(gptModel?.options?.map((option) => option.value)).toEqual([
      "gpt-image-2",
      "gpt-image-2.5-flare",
      "gpt-image-2.5-sunburst",
      "gpt-image-2.6-flare",
      "gpt-image-2.6-sunburst"
    ]);

    const pixSpeaker = getDuomiCapability("video.pix.generate")?.fields.find(
      (field) => field.key === "lip_sync_tts_speaker_id"
    );
    expect(pixSpeaker?.type).toBe("select");
    expect(pixSpeaker?.options?.map((option) => option.value)).toEqual([
      "Auto",
      "14",
      "6",
      "13",
      "2",
      "4",
      "12",
      "11",
      "10",
      "5",
      "1",
      "9",
      "3",
      "8",
      "7"
    ]);
  });
});
