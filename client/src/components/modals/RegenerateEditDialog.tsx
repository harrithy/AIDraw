import { ImagePlus, Loader2, X } from "lucide-react";
import {
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { ReferenceImageHostMenu } from "@/components/ui/ReferenceImageHostMenu";
import { Input } from "@/components/ui/input";
import { Message } from "@/components/ui/message";
import { PromptPolish } from "@/components/ui/prompt-polish";
import { Textarea } from "@/components/ui/textarea";
import { useImageHostUploadSelection } from "@/hooks/useImageHostUploadSelection";
import type { ImageHostSettings } from "@/lib/imageHostConfig";
import { hasReferenceImageDrag, readReferenceImageDrag } from "../../lib/referenceImageDrag";
import { syncJobReferenceUploads } from "../../lib/pendingReferenceUploads";
import type { ImageDropTarget } from "../../hooks/usePageImageDrop";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import {
  GPT_IMAGE_MODEL,
  GROK_VIDEO_MODEL_1_5,
  MAX_NANO_BANANA_REFERENCE_IMAGES,
  getImageModelGroups,
  isGptImageVipModel,
  isGrokVideoModel,
  isImageModelAvailableForProvider,
  isKlingVideoModel,
  isNanoBananaModel,
  isSupportedImageModel,
  supportsExtendedNanoAspectRatios,
  supportsNanoBananaImageSize,
  isVideoModel,
  getImageModelOption,
  type SupportedImageModel
} from "../../lib/imageModels";

const grokVideoSizeOptions: Array<{ label: string; value: SizeMode }> = [
  { label: "16:9", value: "16:9" },
  { label: "9:16", value: "9:16" },
  { label: "1:1", value: "1:1" },
  { label: "3:2", value: "3:2" },
  { label: "2:3", value: "2:3" }
];

const klingVideoSizeOptions: Array<{ label: string; value: SizeMode }> = [
  { label: "16:9", value: "16:9" },
  { label: "9:16", value: "9:16" },
  { label: "1:1", value: "1:1" }
];

const klingVideoDurationOptions: Array<{ label: string; value: number }> = [
  { label: "5 秒", value: 5 },
  { label: "10 秒", value: 10 }
];

const grokVideo15DurationOptions: Array<{ label: string; value: number }> = [
  { label: "6 秒 (¥0.30)", value: 6 },
  { label: "10 秒 (¥0.50 - 默认)", value: 10 },
  { label: "15 秒 (¥0.75)", value: 15 }
];

const grokVideoBaseDurationOptions: Array<{ label: string; value: number }> = [
  { label: "6 秒 (¥0.24)", value: 6 },
  { label: "10 秒 (¥0.40 - 默认)", value: 10 },
  { label: "15 秒 (¥0.60)", value: 15 },
  { label: "20 秒 (¥0.80)", value: 20 },
  { label: "25 秒 (¥1.00)", value: 25 },
  { label: "30 秒 (¥1.20)", value: 30 }
];
import { getCustomSizeError, getCustomSizeSuggestion } from "../../lib/customImageSize";
import { type KlingSound } from "../../lib/klingPricing";
import { formatModelPrice, getModelPrice } from "../../lib/modelPricing";
import type { ApiProviderId, DrawJob, DrawSize, NanoImageSize, PresetDrawSize } from "../../types";
import type { ThinkingValue } from "../../types/ui";

type UploadResult = {
  url: string;
  originalName: string;
};

/**
 * 重绘编辑参数，覆盖原任务的提示词、模型、尺寸等字段。
 * 用于 RegenerateEditDialog 的 onConfirm 回调。
 */
export type RegenerateEdits = {
  prompt: string;
  model: string;
  size: DrawSize;
  thinking: ThinkingValue;
  imageSize?: NanoImageSize;
  duration?: number;
  sound?: KlingSound;
  inputImageUrls: string[];
};

type RegenerateEditDialogProps = {
  imageDropRef?: Ref<ImageDropTarget>;
  apiProviderId: ApiProviderId;
  open: boolean;
  job: DrawJob | null;
  isSubmitting: boolean;
  onClose: () => void;
  onUploadImage: (file: File, settings?: ImageHostSettings) => Promise<UploadResult>;
  onConfirm: (jobId: string, edits: RegenerateEdits) => Promise<void>;
  usedImage?: string | null;
  onImageUsed?: () => void;
};

type SizeMode = PresetDrawSize | "custom";

const gptSizeOptions: Array<{ label: string; value: SizeMode }> = [
  { label: "auto", value: "auto" },
  { label: "1024x1024", value: "1024x1024" },
  { label: "1792x1024", value: "1792x1024" },
  { label: "1024x1792", value: "1024x1792" },
  { label: "自定义宽x高", value: "custom" },
  { label: "1:1", value: "1:1" },
  { label: "3:2", value: "3:2" },
  { label: "2:3", value: "2:3" },
  { label: "16:9", value: "16:9" },
  { label: "9:16", value: "9:16" },
  { label: "1:2", value: "1:2" },
  { label: "2:1", value: "2:1" },
  { label: "4:3", value: "4:3" },
  { label: "3:4", value: "3:4" },
  { label: "5:4", value: "5:4" },
  { label: "4:5", value: "4:5" }
];

const nanoAspectRatioOptions: Array<{ label: string; value: SizeMode }> = [
  { label: "auto", value: "auto" },
  { label: "1:1", value: "1:1" },
  { label: "2:3", value: "2:3" },
  { label: "3:2", value: "3:2" },
  { label: "3:4", value: "3:4" },
  { label: "4:3", value: "4:3" },
  { label: "4:5", value: "4:5" },
  { label: "5:4", value: "5:4" },
  { label: "9:16", value: "9:16" },
  { label: "16:9", value: "16:9" },
  { label: "21:9", value: "21:9" }
];

const extendedNanoAspectRatioOptions: Array<{ label: string; value: SizeMode }> = [
  ...nanoAspectRatioOptions,
  { label: "1:4", value: "1:4" },
  { label: "4:1", value: "4:1" },
  { label: "1:8", value: "1:8" },
  { label: "8:1", value: "8:1" }
];

const grsaiGptSizeOptions: Array<{ label: string; value: SizeMode }> = [
  { label: "auto", value: "auto" },
  { label: "1024x1024", value: "1024x1024" },
  ...gptSizeOptions.filter((option) => option.value.includes(":")),
  { label: "21:9", value: "21:9" },
  { label: "9:21", value: "9:21" }
];
const grsaiGptVipSizeOptions = gptSizeOptions.filter(
  (option) => option.value === "auto" || option.value === "custom" || /^\d+x\d+$/.test(option.value)
);

const qualityOptions: ThinkingValue[] = ["high", "medium", "low"];
const nanoImageSizeOptions: NanoImageSize[] = ["1K", "2K", "4K"];

const parseCustomDimension = (value: string) => Number.parseInt(value.trim(), 10);

const getImageFiles = (files: FileList | File[]) =>
  Array.from(files).filter((file) => file.type.startsWith("image/"));

const hasDraggedImage = (event: DragEvent<HTMLElement>) => {
  const items = Array.from(event.dataTransfer.items ?? []);
  if (items.length > 0) {
    return items.some((item) => item.kind === "file" && item.type.startsWith("image/"));
  }
  return getImageFiles(event.dataTransfer.files).length > 0;
};

const isRemoteImageUrl = (value: string) => {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * 把已保存的 job.size 反推成编辑器里的尺寸模式 + 自定义宽高
 * 自定义尺寸（`宽x高`）拆出宽高供输入框预填，预设值直接用作 sizeMode
 */
const deriveSizeState = (size: DrawSize | undefined) => {
  const value = (size ?? "auto") as string;
  const custom = /^(\d+)x(\d+)$/.exec(value);
  if (custom) {
    return { sizeMode: "custom" as SizeMode, customWidth: custom[1], customHeight: custom[2] };
  }
  return { sizeMode: (value || "auto") as SizeMode, customWidth: "1024", customHeight: "1024" };
};

/** 标准化 thinking 值到合法枚举范围，无效值退回 "high"。 */
const normalizeThinking = (value: DrawJob["thinking"]): ThinkingValue =>
  value === "high" || value === "medium" || value === "low" ? value : "high";

/**
 * 重绘编辑对话框。
 * 任务完成或失败后，允许修改提示词、模型、尺寸、参考图等参数后重新生成。
 * 接收外部素材拖拽，保留本地上传、粘贴及模型参数编辑。
 */
export function RegenerateEditDialog({
  imageDropRef,
  apiProviderId,
  open,
  job,
  isSubmitting,
  onClose,
  onUploadImage,
  onConfirm,
  usedImage,
  onImageUsed
}: RegenerateEditDialogProps) {
  const { profiles, selectedProfileId, setSelectedProfileId, selectedHost } = useImageHostUploadSelection();
  const [prompt, setPrompt] = useState("");
  const [sizeMode, setSizeMode] = useState<SizeMode>("auto");
  const [customWidth, setCustomWidth] = useState("1024");
  const [customHeight, setCustomHeight] = useState("1024");
  const [thinking, setThinking] = useState<ThinkingValue>("high");
  const [model, setModel] = useState<string>(GPT_IMAGE_MODEL);
  const [nanoImageSize, setNanoImageSize] = useState<NanoImageSize>("4K");
  const [videoDuration, setVideoDuration] = useState<number>(10);
  const [sound, setSound] = useState<KlingSound>("on");
  const [inputImages, setInputImages] = useState<UploadResult[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const dragDepthRef = useRef(0);
  const promptTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const custom = job?.customProviderConfig;
  const isNanoBanana = !custom && isNanoBananaModel(model);
  const isGrokVideo = !custom && isGrokVideoModel(model);
  const isKlingVideo = !custom && isKlingVideoModel(model);
  const isVideo = custom ? custom.outputKind === "video" : isVideoModel(model);
  const isDuomiNanoBanana = apiProviderId === "duomi" && isNanoBanana;
  const supportsNanoImageSize = !custom && supportsNanoBananaImageSize(model);
  const imageModelGroups = custom ? [{ label: custom.name, options: custom.models.map((value) => ({ label: value, value })) }] : getImageModelGroups(apiProviderId);
  const currentModelOption = custom ? { label: model, value: model } : getImageModelOption(model, apiProviderId);
  const currentSizeOptions = custom ? gptSizeOptions : isKlingVideo
    ? klingVideoSizeOptions
    : isGrokVideo
      ? grokVideoSizeOptions
      : isNanoBanana
        ? apiProviderId === "grsai" && supportsExtendedNanoAspectRatios(model)
          ? extendedNanoAspectRatioOptions
          : nanoAspectRatioOptions
        : apiProviderId === "grsai" && isGptImageVipModel(model)
          ? grsaiGptVipSizeOptions
          : apiProviderId === "grsai"
            ? grsaiGptSizeOptions
            : gptSizeOptions;

  const currentVideoDurationOptions = custom ? [5, 10, 15, 20, 30].map((value) => ({ label: value + " 秒", value })) : isKlingVideo
    ? klingVideoDurationOptions
    : model === GROK_VIDEO_MODEL_1_5
      ? grokVideo15DurationOptions
      : grokVideoBaseDurationOptions;

  /** 模型预计价格：Kling/GROK 视频按查表或按秒，图片模型按固定单价；无价格时返回 null */
  const modelPrice = custom ? null : getModelPrice(model, thinking === "high" ? "pro" : "std", videoDuration, sound);

  // 打开或切换到另一个任务时，用该任务的当前参数预填表单
  useEffect(() => {
    if (!job) return;
    setPrompt(job.prompt);
    setThinking(normalizeThinking(job.thinking));
    setModel(job.customProviderId || isSupportedImageModel(job.model) ? job.model : GPT_IMAGE_MODEL);
    setNanoImageSize(job.imageSize ?? "4K");
    setVideoDuration(job.duration ?? (isKlingVideoModel(job.model) ? 5 : 10));
    setSound(job.sound ?? "off");
    const derived = deriveSizeState(job.size);
    setSizeMode(derived.sizeMode);
    setCustomWidth(derived.customWidth);
    setCustomHeight(derived.customHeight);
    const { inputImageUrls: urls } = syncJobReferenceUploads(
      job.inputImageUrls,
      job.inputImageUrl,
      job.pendingUploads,
      job.pendingUploadKeys
    );
    setInputImages(
      urls
        .filter((url) => isRemoteImageUrl(url))
        .map((url) => ({ url, originalName: "参考图片" }))
    );
    dragDepthRef.current = 0;
    setIsDragActive(false);
  }, [job]);

  // 模型切换后，若当前 sizeMode 不在新模型的可选项里，回退到 16:9 或 auto
  useEffect(() => {
    if (!currentSizeOptions.some((option) => option.value === sizeMode)) {
      setSizeMode(isVideo ? "16:9" : "auto");
    }
  }, [currentSizeOptions, sizeMode, isVideo]);

  useEffect(() => {
    if (isVideo && !currentVideoDurationOptions.some((opt) => opt.value === videoDuration)) {
      setVideoDuration(isKlingVideo ? 5 : 10);
    }
  }, [isVideo, isKlingVideo, currentVideoDurationOptions, videoDuration]);

  useEffect(() => {
    if (custom) return;
    if (!isImageModelAvailableForProvider(model, apiProviderId)) {
      setModel(GPT_IMAGE_MODEL);
    }
  }, [apiProviderId, model, custom]);

  const uploadFiles = async (files: File[]) => {
    const imageFiles = getImageFiles(files);
    if (imageFiles.length === 0) return;

    let filesToUpload = imageFiles;
    if (isDuomiNanoBanana) {
      const remaining = MAX_NANO_BANANA_REFERENCE_IMAGES - inputImages.length;
      if (remaining <= 0) {
        Message.error(`NANO-BANANA 最多支持 ${MAX_NANO_BANANA_REFERENCE_IMAGES} 张参考图`);
        return;
      }
      if (imageFiles.length > remaining) {
        Message.error(`NANO-BANANA 最多支持 ${MAX_NANO_BANANA_REFERENCE_IMAGES} 张参考图，已保留前 ${remaining} 张`);
        filesToUpload = imageFiles.slice(0, remaining);
      }
    }

    try {
      setIsUploading(true);
      const uploaded = await Promise.all(filesToUpload.map((file) => onUploadImage(file, selectedHost)));
      setInputImages((current) => [...current, ...uploaded]);
    } catch (error) {
      Message.error(error instanceof Error ? error.message : "图片添加失败");
    } finally {
      setIsUploading(false);
    }
  };

  const uploadImage = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) {
      void uploadFiles(files);
      event.target.value = "";
    }
  };

  const addReferenceImageUrl = useCallback((rawValue: string, originalName?: string) => {
    const url = rawValue.trim();
    if (!url) return;
    if (!isRemoteImageUrl(url)) {
      Message.error("参考图片 URL 需要以 http:// 或 https:// 开头");
      return;
    }
    if (inputImages.some((image) => image.url === url)) return;
    if (isUploading || isSubmitting) {
      Message.error("正在处理图片，请稍后再添加参考图");
      return;
    }
    if (isDuomiNanoBanana && inputImages.length >= MAX_NANO_BANANA_REFERENCE_IMAGES) {
      Message.error(`NANO-BANANA 最多支持 ${MAX_NANO_BANANA_REFERENCE_IMAGES} 张参考图`);
      return;
    }
    const hostname = new URL(url).hostname;
    setInputImages((current) =>
      current.some((image) => image.url === url) || (isDuomiNanoBanana && current.length >= MAX_NANO_BANANA_REFERENCE_IMAGES)
        ? current
        : [...current, { url, originalName: originalName || hostname || "参考图片 URL" }]
    );
  }, [inputImages, isUploading, isSubmitting, isDuomiNanoBanana]);

  // 外部素材的「用作参考图」按钮也交给当前编辑器处理，兼容触屏操作。
  useEffect(() => {
    if (!open || !usedImage) return;
    addReferenceImageUrl(usedImage);
    onImageUsed?.();
  }, [open, usedImage, onImageUsed, addReferenceImageUrl]);

  // 放开素材面板的焦点访问后，Tab 仍只在编辑器和素材面板之间循环。
  useEffect(() => {
    if (!open) return;
    const cycleEditingFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented || document.querySelector(".media-preview-panel, [role='listbox'], .reference-host-menu, [data-slot='dialog-content']:not(.regenerate-edit-dialog)")) return;
      const controls = Array.from(document.querySelectorAll<HTMLElement>(
        ".regenerate-edit-dialog button, .regenerate-edit-dialog input, .regenerate-edit-dialog textarea, .is-reference-source button, .is-reference-source input"
      )).filter((element) => !element.matches(":disabled, [tabindex='-1']") && element.getClientRects().length > 0);
      if (controls.length === 0) return;
      const index = controls.indexOf(document.activeElement as HTMLElement);
      const nextIndex = index < 0 ? (event.shiftKey ? controls.length - 1 : 0)
        : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
      event.preventDefault();
      controls[nextIndex]?.focus();
    };
    document.addEventListener("keydown", cycleEditingFocus);
    return () => document.removeEventListener("keydown", cycleEditingFocus);
  }, [open]);

  const pasteImages = (event: ClipboardEvent<HTMLElement>) => {
    const pastedText = event.clipboardData.getData("text").trim();
    const filesFromItems = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    const files = filesFromItems.length > 0 ? filesFromItems : Array.from(event.clipboardData.files);
    const imageFiles = getImageFiles(files);
    if (imageFiles.length === 0) {
      if (pastedText && isRemoteImageUrl(pastedText)) {
        event.preventDefault();
        event.stopPropagation();
        addReferenceImageUrl(pastedText);
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void uploadFiles(imageFiles);
  };

  const dragImages = (event: DragEvent<HTMLElement>) => {
    if (!hasDraggedImage(event) && !hasReferenceImageDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    dragDepthRef.current += 1;
    setIsDragActive(true);
  };

  const holdDraggedImages = (event: DragEvent<HTMLElement>) => {
    if (!isDragActive && !hasDraggedImage(event) && !hasReferenceImageDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
  };

  const leaveDraggedImages = (event: DragEvent<HTMLElement>) => {
    if (!isDragActive && !hasDraggedImage(event) && !hasReferenceImageDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragActive(false);
  };

  const addDroppedImages = (transfer: DataTransfer) => {
    dragDepthRef.current = 0;
    setIsDragActive(false);
    if (!open || !job) return;
    if (isUploading || isSubmitting) {
      Message.error("正在处理图片，请稍后再添加参考图");
      return;
    }
    if (hasReferenceImageDrag(transfer) && transfer.files.length === 0) {
      const image = readReferenceImageDrag(transfer);
      if (image) addReferenceImageUrl(image.url, image.originalName);
      else Message.error("请拖入有效的图片素材");
      return;
    }
    const imageFiles = getImageFiles(transfer.files);
    if (imageFiles.length === 0) {
      Message.error("只支持拖拽图片文件");
      return;
    }
    void uploadFiles(imageFiles);
  };

  const dropImages = (event: DragEvent<HTMLElement>) => {
    if (!hasReferenceImageDrag(event.dataTransfer) && event.dataTransfer.files.length === 0 && !hasDraggedImage(event)) return;
    event.preventDefault();
    event.stopPropagation();
    addDroppedImages(event.dataTransfer);
  };

  useImperativeHandle(imageDropRef, () => ({ addDroppedImages }));

  const removeImage = (url: string) => {
    setInputImages((current) => current.filter((image) => image.url !== url));
  };

  /** 流式润写回填提示词：每次增量更新后把输入框滚动到底部，保证最新内容可见。 */
  const handlePolished = (value: string) => {
    setPrompt(value);
    requestAnimationFrame(() => {
      const el = promptTextareaRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!job) return;

    const nextPrompt = prompt.trim();
    if (!nextPrompt) {
      Message.error("请先填写提示词");
      return;
    }
    if (isUploading) {
      Message.error("正在上传图片，请稍后再试");
      return;
    }
    if (isDuomiNanoBanana && inputImages.length > MAX_NANO_BANANA_REFERENCE_IMAGES) {
      Message.error(`NANO-BANANA 最多支持 ${MAX_NANO_BANANA_REFERENCE_IMAGES} 张参考图`);
      return;
    }

    const resolvedSizeMode = currentSizeOptions.some((option) => option.value === sizeMode) ? sizeMode : "auto";
    const width = parseCustomDimension(customWidth);
    const height = parseCustomDimension(customHeight);
    const maxAspectRatio = apiProviderId === "grsai" && isGptImageVipModel(model) ? 3 : undefined;
    const customSizeError = resolvedSizeMode === "custom" ? getCustomSizeError(width, height, maxAspectRatio) : "";
    if (customSizeError) {
      const suggestion = getCustomSizeSuggestion(width, height);
      Message.error(
        customSizeError,
        suggestion
          ? {
              action: {
                label: "填充",
                onClick: () => {
                  if (suggestion.width !== undefined) setCustomWidth(String(suggestion.width));
                  if (suggestion.height !== undefined) setCustomHeight(String(suggestion.height));
                }
              }
            }
          : undefined
      );
      return;
    }

    const requestSize: DrawSize = isVideo
      ? (resolvedSizeMode === "custom" || resolvedSizeMode === "auto" ? "16:9" : resolvedSizeMode)
      : resolvedSizeMode === "custom"
        ? `${width}x${height}`
        : resolvedSizeMode;

    await onConfirm(job.id, {
      prompt: nextPrompt,
      model,
      size: requestSize,
      thinking,
      imageSize: supportsNanoImageSize ? nanoImageSize : undefined,
      duration: isVideo ? videoDuration : undefined,
      sound: isKlingVideo ? sound : undefined,
      inputImageUrls: inputImages.map((image) => image.url)
    });
  };

  const renderVideoDurationSelect = () => (
    <Select value={String(videoDuration)} onValueChange={(val) => setVideoDuration(Number(val))}>
      <SelectTrigger aria-label="时长" className="composer-select-trigger">
        <SelectValue>{currentVideoDurationOptions.find((opt) => opt.value === videoDuration)?.label ?? `${videoDuration}秒`}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="composer-select-content">
        <SelectGroup>
          {currentVideoDurationOptions.map((opt) => (
            <SelectItem key={opt.value} value={String(opt.value)} className="composer-select-item">
              {opt.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );

  const renderQualitySelect = () => (
    <Select value={thinking} onValueChange={(value) => setThinking(value as ThinkingValue)}>
      <SelectTrigger aria-label="Quality" className="composer-select-trigger">
        <SelectValue>{thinking}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="composer-select-content">
        <SelectGroup>
          {qualityOptions.map((option) => (
            <SelectItem key={option} value={option} className="composer-select-item">
              {option}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );

  const renderSizeSelect = () => (
    <Select value={sizeMode} onValueChange={(value) => setSizeMode(value as SizeMode)}>
      <SelectTrigger aria-label={isVideo || isNanoBanana ? "比例" : "Size"} className="composer-select-trigger">
        <SelectValue>{currentSizeOptions.find((option) => option.value === sizeMode)?.label ?? "auto"}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="composer-select-content size-select-content">
        <SelectGroup>
          {currentSizeOptions.map((option) => (
            <SelectItem key={option.value} value={option.value} className="composer-select-item">
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );

  const renderNanoImageSizeSelect = () => (
    <Select key={model} value={nanoImageSize} onValueChange={(value) => setNanoImageSize(value as NanoImageSize)}>
      <SelectTrigger aria-label="分辨率" className="composer-select-trigger">
        <span data-slot="select-value">{nanoImageSize}</span>
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="composer-select-content">
        <SelectGroup>
          {nanoImageSizeOptions.map((option) => (
            <SelectItem key={option} value={option} className="composer-select-item">
              {option}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );

  const renderSoundSelect = () => (
    <Select value={sound} onValueChange={(value) => setSound(value as KlingSound)}>
      <SelectTrigger aria-label="音画同步" className="composer-select-trigger">
        <SelectValue>{sound === "on" ? "开启" : "关闭"}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="composer-select-content">
        <SelectGroup>
          <SelectItem value="on" className="composer-select-item">开启（有声）</SelectItem>
          <SelectItem value="off" className="composer-select-item">关闭（无声）</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );

  const renderModelSelect = () => (
    <Select value={model} onValueChange={(value) => setModel(value as SupportedImageModel)}>
      <SelectTrigger aria-label="模型" className="composer-select-trigger">
        <SelectValue>{currentModelOption?.label ?? model}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="composer-select-content model-select-content">
        {imageModelGroups.map((group) => (
          <SelectGroup key={group.label}>
            <SelectLabel className="model-select-label">{group.label}</SelectLabel>
            {group.options.map((option) => (
              <SelectItem key={option.value} value={option.value} className="composer-select-item">
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <Dialog modal={false} open={open} onOpenChange={(next) => { if (!next && !isSubmitting) onClose(); }}>
      {/* 单独遮罩保留背景隔离，同时允许原有素材面板高于遮罩接收拖拽。 */}
      {open ? createPortal(<div className="regenerate-edit-backdrop" aria-hidden="true" />, document.body) : null}
      <DialogContent
        showCloseButton={!isSubmitting}
        className="regenerate-edit-dialog sm:max-w-lg"
        onInteractOutside={(event) => {
          const target = event.target;
          // 素材列表与公共图片预览属于编辑流程，不触发外部点击关闭。
          if (document.querySelector(".uploaded-image-delete-dialog") ||
            (target instanceof Element && target.closest(".uploaded-image-library-anchor, .image-preview-backdrop"))) {
            event.preventDefault();
          }
        }}
        onEscapeKeyDown={(event) => {
          if (document.querySelector(".media-preview-panel")) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{isVideo ? "重新编辑并生成视频" : "重新编辑并绘制"}</DialogTitle>
          <DialogDescription>修改参数后重新生成，结果会作为新版本更新到当前任务卡片。</DialogDescription>
        </DialogHeader>

        <form
          className="regenerate-edit-form"
          onSubmit={submit}
          onDragEnter={dragImages}
          onDragOver={holdDraggedImages}
          onDragLeave={leaveDraggedImages}
          onDrop={dropImages}
          noValidate
        >
          <Field>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel>提示词</FieldLabel>
              <PromptPolish
                text={prompt}
                onPolished={handlePolished}
                images={inputImages.map((image) => image.url)}
              />
            </div>
            <Textarea
              ref={promptTextareaRef}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onPaste={pasteImages}
              placeholder="描述你想生成的画面"
            />
          </Field>

          <div className={`reference-upload-group${isDragActive ? " is-dragging" : ""}`} aria-label="参考图拖放区域">
            <div className="reference-upload-tile">
              <label className={`upload-box${isDragActive ? " is-dragging" : ""}${inputImages.length > 0 ? " has-attachments" : ""}`}>
                <input type="file" accept="image/*" multiple onChange={uploadImage} />
                {isUploading ? <Loader2 className="spin" size={20} /> : <ImagePlus size={20} />}
                {inputImages.length === 0 && <span>上传参考图片</span>}
              </label>
              <ReferenceImageHostMenu
                profiles={profiles}
                value={selectedProfileId}
                onChange={setSelectedProfileId}
                disabled={isUploading || isSubmitting}
              />
            </div>

            {inputImages.length > 0 ? (
              <div className="composer-attachments" aria-label="参考图片">
                {inputImages.map((image) => (
                  <div className="composer-attachment" key={image.url}>
                    <img src={image.url} alt={image.originalName} />
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon-xs"
                      onClick={() => removeImage(image.url)}
                      aria-label={`移除 ${image.originalName}`}
                    >
                      <X />
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="form-grid">
            <Field>
              <FieldLabel>{isVideo ? "时长" : isNanoBanana ? "分辨率" : "Quality"}</FieldLabel>
              {isVideo
                ? renderVideoDurationSelect()
                : isNanoBanana && supportsNanoImageSize
                  ? renderNanoImageSizeSelect()
                  : isNanoBanana
                    ? <Input value="自动" readOnly aria-label="分辨率" />
                    : apiProviderId === "grsai"
                      ? <Input value="自动" readOnly aria-label="Quality" />
                      : renderQualitySelect()}
            </Field>
            <Field>
              <FieldLabel>{isVideo || isNanoBanana ? "比例" : "Size"}</FieldLabel>
              {renderSizeSelect()}
            </Field>
          </div>

          {!isNanoBanana && sizeMode === "custom" ? (
            <div className="form-grid">
              <Field>
                <FieldLabel>自定义宽</FieldLabel>
                <Input
                  inputMode="numeric"
                  min={16}
                  max={3840}
                  step={16}
                  type="number"
                  value={customWidth}
                  onChange={(event) => setCustomWidth(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel>自定义高</FieldLabel>
                <Input
                  inputMode="numeric"
                  min={16}
                  max={3840}
                  step={16}
                  type="number"
                  value={customHeight}
                  onChange={(event) => setCustomHeight(event.target.value)}
                />
              </Field>
            </div>
          ) : null}

          {isKlingVideo ? (
            <div className="form-grid">
              <Field>
                <FieldLabel>音画同步</FieldLabel>
                {renderSoundSelect()}
              </Field>
              <Field>
                <FieldLabel>预计价格</FieldLabel>
                <div className="kling-price-value">{formatModelPrice(modelPrice)}</div>
              </Field>
            </div>
          ) : modelPrice !== null ? (
            <Field>
              <FieldLabel>预计价格</FieldLabel>
              <div className="kling-price-value">{formatModelPrice(modelPrice)}</div>
            </Field>
          ) : null}

          <Field>
            <FieldLabel>模型</FieldLabel>
            {renderModelSelect()}
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              取消
            </Button>
            <Button type="submit" disabled={isSubmitting || isUploading}>
              {isSubmitting ? <Loader2 className="spin" data-icon="inline-start" /> : <ImagePlus data-icon="inline-start" />}
              {isSubmitting ? "绘制中" : "重新绘制"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
