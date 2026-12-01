import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ArrowUpRight, BookOpen, ChevronDown, Image as ImageIcon, ImagePlus, ImageUp, Loader2, LockKeyhole, Music, PenLine, Play, Plus, Shapes, Sparkles, Video, Wrench, X } from "lucide-react";
import { type ChangeEvent, type ClipboardEvent, type DragEvent, type FormEvent, type Ref, lazy, Suspense, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { ReferenceImageHostMenu } from "@/components/ui/ReferenceImageHostMenu";
import { Message } from "@/components/ui/message";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { MediaPreview } from "@/components/modals/MediaPreview";
import { PromptPolish } from "@/components/ui/prompt-polish";
import { useImageHostUploadSelection } from "@/hooks/useImageHostUploadSelection";
import type { ImageHostSettings } from "@/lib/imageHostConfig";
import { DuomiCapabilityFields } from "./DuomiCapabilityFields";
import {
  DUOMI_CATEGORY_LABELS,
  getDuomiCapabilitiesByCategory,
  getDuomiCapability,
  getDuomiCapabilityDefaultValues,
  isDuomiCapabilitySubmittable,
  type DuomiCapability,
  type DuomiCapabilityOutputKind
} from "../../lib/duomiCapabilities";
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
  getImageModelOption
} from "../../lib/imageModels";
import { uploadRegistry } from "../../lib/uploadRegistry";
import { hasReferenceImageDrag, readReferenceImageDrag } from "../../lib/referenceImageDrag";
import type { PublicCustomProvider } from "../../lib/customProviders";
import type { ImageDropTarget } from "../../hooks/usePageImageDrop";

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
import { prefersReducedMotion } from "../../lib/motion";
import type {
  ApiProviderId,
  CapabilityCategory,
  CreateJobPayload,
  DrawMode,
  DrawSize,
  NanoImageSize,
  PresetDrawSize
} from "../../types";
import type { ThinkingValue } from "../../types/ui";

const DuomiApiDocDialog = lazy(() =>
  import("../modals/DuomiApiDocDialog").then((module) => ({ default: module.DuomiApiDocDialog }))
);

/** 文件上传结果 */
type UploadResult = {
  id?: string;
  url: string;
  originalName: string;
  uploadKey?: string;
  isPendingUpload?: boolean;
  imageHostProfileId?: string;
};

type CreateJobPanelProps = {
  imageDropRef?: Ref<ImageDropTarget>;
  customProvider?: PublicCustomProvider;
  activeFolderId?: string | null;
  apiProviderId: ApiProviderId;
  isSubmitting: boolean;
  notice?: string;
  variant?: "panel" | "composer";
  /** 创作框折叠状态；传入后由父组件统一持久化。 */
  collapsed?: boolean;
  /** 创作框折叠状态变化回调。 */
  onCollapsedChange?: (collapsed: boolean) => void;
  usedImage?: string | null;
  onSubmit: (payload: CreateJobPayload) => Promise<void>;
  onUploadImage: (file: File, settings?: ImageHostSettings) => Promise<UploadResult>;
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

// 暂停多米能力入口，同时阻止旧草稿恢复到能力模式；保留实现供后续重新开放。
const DUOMI_CAPABILITIES_ENABLED = false;

const parseCustomDimension = (value: string) => Number.parseInt(value.trim(), 10);

const getImageFiles = (files: FileList | File[]) => Array.from(files).filter((file) => file.type.startsWith("image/"));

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

const getDraftKey = (folderId: string) => `aidraw-draft-${folderId}`;

interface FolderDraft {
  prompt: string;
  count: number;
  sizeMode: SizeMode;
  customWidth: string;
  customHeight: string;
  thinking: ThinkingValue;
  model: string;
  nanoImageSize: NanoImageSize;
  videoDuration?: number;
  sound?: KlingSound;
  inputImages: UploadResult[];
  creationMode?: "model" | "capability";
  capabilityCategory?: CapabilityCategory;
  capabilityId?: string;
  capabilityValues?: Record<string, unknown>;
}

const capabilityCategories = Object.keys(DUOMI_CATEGORY_LABELS) as CapabilityCategory[];

const capabilityStatusLabel: Record<DuomiCapability["status"], string> = {
  released: "可用",
  developing: "开发中",
  obsolete: "已废弃",
  disabled: "已停用"
};

const capabilityOutputKind = (
  outputKind: DuomiCapabilityOutputKind
): NonNullable<CreateJobPayload["outputKind"]> => {
  if (outputKind === "music") return "audio";
  if (outputKind === "lyrics") return "text";
  return outputKind;
};

const hasCapabilityValue = (value: unknown) => {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
};

const getCapabilityPrompt = (item: DuomiCapability, values: Record<string, unknown>, fallback: string) => {
  const primaryKeys = ["prompt", "user_prompt", "text", "title", "effect_scene"];
  const primaryValue = primaryKeys
    .map((key) => values[key])
    .find((value) => typeof value === "string" && value.trim());
  return (typeof primaryValue === "string" ? primaryValue.trim() : "") || fallback.trim() || item.name;
};

const normalizeDraftInputImages = (images: UploadResult[] | undefined): UploadResult[] => {
  if (!Array.isArray(images)) return [];
  const normalized: UploadResult[] = [];
  for (const image of images) {
    if (!image || typeof image.url !== "string") continue;
    if (image.uploadKey) {
      const resolvedUrl = uploadRegistry.getResolvedUrl(image.uploadKey);
      if (resolvedUrl) {
        normalized.push({ ...image, url: resolvedUrl, isPendingUpload: false });
        continue;
      }
      if (uploadRegistry.isUploadPending(image.uploadKey)) {
        normalized.push({ ...image, isPendingUpload: true });
        continue;
      }
    }
    if (isRemoteImageUrl(image.url)) {
      normalized.push({ ...image, isPendingUpload: false });
    }
  }
  return normalized;
};

const loadDraft = (folderId: string): FolderDraft | null => {
  try {
    const data = localStorage.getItem(getDraftKey(folderId));
    if (data) {
      const parsed = JSON.parse(data) as FolderDraft;
      return {
        ...parsed,
        inputImages: normalizeDraftInputImages(parsed.inputImages)
      };
    }
  } catch (e) {
    console.error("Error loading draft", e);
  }
  return null;
};

const saveDraft = (folderId: string, draft: FolderDraft) => {
  try {
    localStorage.setItem(getDraftKey(folderId), JSON.stringify(draft));
  } catch (e) {
    console.error("Error saving draft", e);
  }
};

const updateDraftUploadedImage = (
  folderId: string | null | undefined,
  uploadKey: string,
  resolvedUrl: string | null
) => {
  if (!folderId) return;
  try {
    const raw = localStorage.getItem(getDraftKey(folderId));
    if (!raw) return;
    const parsed = JSON.parse(raw) as FolderDraft;
    if (!Array.isArray(parsed.inputImages)) return;
    const nextImages =
      resolvedUrl === null
        ? parsed.inputImages.filter((item) => item.uploadKey !== uploadKey)
        : parsed.inputImages.map((item) =>
            item.uploadKey === uploadKey
              ? { ...item, url: resolvedUrl, isPendingUpload: false }
              : item
          );
    localStorage.setItem(getDraftKey(folderId), JSON.stringify({ ...parsed, inputImages: nextImages }));
  } catch (e) {
    console.error("Error updating draft uploaded image", e);
  }
};

export function CreateJobPanel({
  imageDropRef,
  customProvider,
  activeFolderId,
  apiProviderId,
  isSubmitting,
  notice,
  variant = "panel",
  collapsed,
  onCollapsedChange,
  usedImage,
  onSubmit,
  onUploadImage,
  onImageUsed
}: CreateJobPanelProps) {
  const panelRef = useRef<HTMLFormElement | null>(null);
  const { profiles, selectedProfileId, setSelectedProfileId, selectedHost } = useImageHostUploadSelection();
  const [prompt, setPrompt] = useState("");
  const [count, setCount] = useState(1);
  const [sizeMode, setSizeMode] = useState<SizeMode>("auto");
  const [customWidth, setCustomWidth] = useState("1024");
  const [customHeight, setCustomHeight] = useState("1024");
  const [thinking, setThinking] = useState<ThinkingValue>("high");
  const [model, setModel] = useState<string>(GPT_IMAGE_MODEL);
  const [nanoImageSize, setNanoImageSize] = useState<NanoImageSize>("4K");
  const [videoDuration, setVideoDuration] = useState<number>(10);
  const [sound, setSound] = useState<KlingSound>("on");
  const [inputImages, setInputImages] = useState<UploadResult[]>([]);
  const [creationMode, setCreationMode] = useState<"model" | "capability">("model");
  const [capabilityCategory, setCapabilityCategory] = useState<CapabilityCategory>("image");
  const [capabilityId, setCapabilityId] = useState("image.gpt-image-2");
  const [capabilityValues, setCapabilityValues] = useState<Record<string, unknown>>({});
  const [previewImage, setPreviewImage] = useState<UploadResult | null>(null);
  const isUploading = inputImages.some((image) => Boolean(image.isPendingUpload));
  const [isDragActive, setIsDragActive] = useState(false);
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const isCollapsed = collapsed ?? internalCollapsed;
  const setCollapsed = (nextCollapsed: boolean) => {
    if (collapsed === undefined) setInternalCollapsed(nextCollapsed);
    onCollapsedChange?.(nextCollapsed);
  };
  const [isDocOpen, setIsDocOpen] = useState(false);
  const hasOpenedDocRef = useRef(false);
  if (isDocOpen) hasOpenedDocRef.current = true;
  const dragDepthRef = useRef(0);
  const promptTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const currentMode: DrawMode = inputImages.length > 0 ? "image-to-image" : "text-to-image";
  const isNanoBanana = !customProvider && isNanoBananaModel(model);
  const isGrokVideo = !customProvider && isGrokVideoModel(model);
  const isKlingVideo = !customProvider && isKlingVideoModel(model);
  const isVideo = customProvider ? customProvider.config.outputKind === "video" : isVideoModel(model);
  const usesCapability = !customProvider && DUOMI_CAPABILITIES_ENABLED && apiProviderId === "duomi" && creationMode === "capability";
  const categoryCapabilities = useMemo(() => getDuomiCapabilitiesByCategory(capabilityCategory), [capabilityCategory]);
  const selectedCapability = getDuomiCapability(capabilityId) ?? categoryCapabilities[0];
  const isDuomiNanoBanana = apiProviderId === "duomi" && isNanoBanana;
  const supportsNanoImageSize = !customProvider && supportsNanoBananaImageSize(model);
  const imageModelGroups = customProvider ? [{ label: customProvider.config.name, options: customProvider.config.models.map((value) => ({ label: value, value })) }] : getImageModelGroups(apiProviderId);
  const currentModelOption = customProvider ? { label: model, value: model } : getImageModelOption(model, apiProviderId);
  const currentSizeOptions = customProvider ? gptSizeOptions : isKlingVideo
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

  const currentVideoDurationOptions = customProvider ? [5, 10, 15, 20, 30].map((value) => ({ label: value + " 秒", value })) : isKlingVideo
    ? klingVideoDurationOptions
    : model === GROK_VIDEO_MODEL_1_5
      ? grokVideo15DurationOptions
      : grokVideoBaseDurationOptions;

  /** 模型预计价格：Kling/GROK 视频按查表或按秒，图片模型按固定单价；无价格时返回 null */
  const modelPrice = customProvider ? null : getModelPrice(model, thinking === "high" ? "pro" : "std", videoDuration, sound);

  const isUpdatingDraftRef = useRef(false);

  // Load draft when activeFolderId changes
  useEffect(() => {
    if (!activeFolderId) return;

    isUpdatingDraftRef.current = true;
    const draft = loadDraft(activeFolderId);
    if (draft) {
      setPrompt(draft.prompt ?? "");
      setCount(draft.count ?? 1);
      setSizeMode(draft.sizeMode ?? "auto");
      setCustomWidth(draft.customWidth ?? "1024");
      setCustomHeight(draft.customHeight ?? "1024");
      setThinking(qualityOptions.includes(draft.thinking) ? draft.thinking : "high");
      setModel(customProvider?.config.models.includes(draft.model) || isSupportedImageModel(draft.model) ? draft.model : customProvider?.config.models[0] ?? GPT_IMAGE_MODEL);
      setNanoImageSize(draft.nanoImageSize ?? "4K");
      setVideoDuration(draft.videoDuration ?? 10);
      setSound(draft.sound ?? "on");
      setInputImages(draft.inputImages ?? []);
      setCreationMode(DUOMI_CAPABILITIES_ENABLED && draft.creationMode === "capability" && apiProviderId === "duomi" ? "capability" : "model");
      const restoredCategory = (draft.capabilityCategory ?? "image") as CapabilityCategory;
      setCapabilityCategory(
        getDuomiCapabilitiesByCategory(restoredCategory).length > 0 ? restoredCategory : "image"
      );
      setCapabilityId(draft.capabilityId ?? "image.gpt-image-2");
      setCapabilityValues(draft.capabilityValues ?? {});
    } else {
      setPrompt("");
      setCount(1);
      setSizeMode("auto");
      setCustomWidth("1024");
      setCustomHeight("1024");
      setThinking("high");
      setModel(GPT_IMAGE_MODEL);
      setNanoImageSize("4K");
      setVideoDuration(10);
      setSound("on");
      setInputImages([]);
      setCreationMode("model");
      setCapabilityCategory("image");
      setCapabilityId("image.gpt-image-2");
      setCapabilityValues({});
    }

    const timer = setTimeout(() => {
      isUpdatingDraftRef.current = false;
    }, 0);
    return () => clearTimeout(timer);
  }, [activeFolderId]);

  // Save draft when form fields change
  useEffect(() => {
    if (!activeFolderId || isUpdatingDraftRef.current) return;

    saveDraft(activeFolderId, {
      prompt,
      count,
      sizeMode,
      customWidth,
      customHeight,
      thinking,
      model,
      nanoImageSize,
      videoDuration,
      sound,
      inputImages,
      creationMode,
      capabilityCategory,
      capabilityId,
      capabilityValues
    });
  }, [
    activeFolderId,
    prompt,
    count,
    sizeMode,
    customWidth,
    customHeight,
    thinking,
    model,
    nanoImageSize,
    videoDuration,
    sound,
    inputImages,
    creationMode,
    capabilityCategory,
    capabilityId,
    capabilityValues
  ]);

  useEffect(() => {
    if ((!DUOMI_CAPABILITIES_ENABLED || apiProviderId !== "duomi") && creationMode === "capability") setCreationMode("model");
  }, [apiProviderId, creationMode]);

  useEffect(() => {
    if (selectedCapability?.category === capabilityCategory) return;
    const nextCapability = categoryCapabilities[0];
    if (!nextCapability) {
      // 草稿可能引用了已下线的分类/能力（分类下已无可用能力），回退到首个仍有能力的分类。
      const fallbackCategory = capabilityCategories.find(
        (category) => getDuomiCapabilitiesByCategory(category).length > 0
      );
      if (fallbackCategory && fallbackCategory !== capabilityCategory) {
        setCapabilityCategory(fallbackCategory);
      }
      return;
    }
    setCapabilityId(nextCapability.id);
    setCapabilityValues(getDuomiCapabilityDefaultValues(nextCapability));
  }, [capabilityCategory, categoryCapabilities, capabilityCategories, selectedCapability]);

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
    if (customProvider) {
      if (!customProvider.config.models.includes(model)) setModel(customProvider.config.models[0]);
      return;
    }
    if (!isImageModelAvailableForProvider(model, apiProviderId)) {
      setModel(GPT_IMAGE_MODEL);
    }
  }, [apiProviderId, model, customProvider]);

  useEffect(() => {
    if (usedImage) {
      setInputImages((current) => {
        if (current.some((img) => img.url === usedImage)) return current;
        return [
          ...current,
          { url: usedImage, originalName: "参考图片" }
        ];
      });
      onImageUsed?.();
    }
  }, [usedImage, onImageUsed]);

  // 卸载时释放仍停留在面板内的本地预览 object URL，避免画布会话切换过程中泄漏。
  useEffect(
    () => () => {
      setInputImages((current) => {
        current.forEach((image) => {
          if (image.url.startsWith("blob:")) {
            URL.revokeObjectURL(image.url);
          }
        });
        return current;
      });
    },
    []
  );

  // 展开时先出现输入面板，再带出上方参数栏；不改动外层的定位 transform。
  useGSAP(() => {
    if (variant !== "composer" || isCollapsed || !panelRef.current) return;
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.timeline({ defaults: { ease: "power3.out", clearProps: "transform,opacity,visibility" } })
        .from(".composer-surface", { y: 28, scale: 0.975, autoAlpha: 0, duration: 0.48, transformOrigin: "50% 100%" }, 0)
        .from(".composer-floating-controls", { y: 16, autoAlpha: 0, duration: 0.4 }, 0.08)
        .from(".composer-secondary-actions, .composer-submit-actions", { y: 8, autoAlpha: 0, stagger: 0.05, duration: 0.32 }, 0.18);
    }, panelRef);
    return () => media.revert();
  }, { dependencies: [variant, isCollapsed], scope: panelRef, revertOnUpdate: true });

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const modeSensitiveFields = panelRef.current
        ? Array.from(panelRef.current.querySelectorAll<HTMLElement>(".mode-sensitive"))
        : [];

      if (modeSensitiveFields.length > 0) {
        gsap.fromTo(
          modeSensitiveFields,
          { y: -6, autoAlpha: 0 },
          { y: 0, autoAlpha: 1, duration: 0.28, ease: "power2.out", clearProps: "transform,visibility" }
        );
      }
    },
    { dependencies: [currentMode, inputImages.length], scope: panelRef }
  );

  const uploadFiles = (files: File[]) => {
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

    const draftFolderId = activeFolderId;

    const newItems: UploadResult[] = filesToUpload.map((file) => {
      const uploadKey = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const previewUrl = URL.createObjectURL(file);

      const startUpload = () =>
        onUploadImage(file, selectedHost).then((uploaded) => {
          updateDraftUploadedImage(draftFolderId, uploadKey, uploaded.url);
          setInputImages((current) =>
            current.map((item) =>
              item.uploadKey === uploadKey
                ? { ...item, url: uploaded.url, isPendingUpload: false }
                : item
            )
          );
          return uploaded.url;
        });

      const uploadPromise = startUpload().catch((err) => {
        Message.error(err instanceof Error ? err.message : "图片添加失败");
        updateDraftUploadedImage(draftFolderId, uploadKey, null);
        setInputImages((current) => current.filter((item) => item.uploadKey !== uploadKey));
        throw err;
      });

      uploadRegistry.registerUpload(uploadKey, uploadPromise, startUpload);

      return {
        id: uploadKey,
        url: previewUrl,
        originalName: file.name || "参考图片",
        uploadKey,
        isPendingUpload: true,
        imageHostProfileId: selectedProfileId
      };
    });

    setInputImages((current) => [...current, ...newItems]);
  };

  const uploadImage = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length > 0) {
      void uploadFiles(files);
      event.target.value = "";
    }
  };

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
    if (usesCapability) {
      Message.error("请切换到模型模式添加参考图");
      return;
    }
    setCollapsed(false);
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

  const removeImage = (idOrUrl: string) => {
    setInputImages((current) => {
      const target = current.find((image) => (image.id ? image.id === idOrUrl : image.url === idOrUrl));
      // 仅在没有后台上传进行中时释放 object URL，且不主动从 uploadRegistry 删除记录，
      // 防止已入队任务在等待同一 uploadKey 时报「找不到该参考图的上传任务」。
      if (target?.url.startsWith("blob:") && (!target.uploadKey || !uploadRegistry.isUploadPending(target.uploadKey))) {
        URL.revokeObjectURL(target.url);
      }
      return current.filter((image) => (image.id ? image.id !== idOrUrl : image.url !== idOrUrl));
    });
  };

  const addReferenceImageUrl = (rawValue: string, originalName?: string) => {
    const url = rawValue.trim();
    if (!url) {
      return;
    }
    if (!isRemoteImageUrl(url)) {
      Message.error("参考图片 URL 需要以 http:// 或 https:// 开头");
      return;
    }
    if (inputImages.some((image) => image.url === url)) return;
    if (isDuomiNanoBanana && inputImages.length >= MAX_NANO_BANANA_REFERENCE_IMAGES) {
      Message.error(`NANO-BANANA 最多支持 ${MAX_NANO_BANANA_REFERENCE_IMAGES} 张参考图`);
      return;
    }

    const hostname = new URL(url).hostname;
    const refId = `url-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setInputImages((current) =>
      current.some((image) => image.url === url) || (isDuomiNanoBanana && current.length >= MAX_NANO_BANANA_REFERENCE_IMAGES)
        ? current
        : [
            ...current,
            {
              id: refId,
              url,
              originalName: originalName || hostname || "参考图片 URL"
            }
          ]
    );
  };

  /** 流式润写回填提示词：每次增量更新后把输入框滚动到底部，保证最新内容可见。 */
  const handlePolishedPrompt = (value: string) => {
    setPrompt(value);
    requestAnimationFrame(() => {
      const el = promptTextareaRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const nextPrompt = prompt.trim();
    if (!usesCapability && !nextPrompt) {
      Message.error("请先填写提示词");
      return;
    }

    if (isDuomiNanoBanana && inputImages.length > MAX_NANO_BANANA_REFERENCE_IMAGES) {
      Message.error(`NANO-BANANA 最多支持 ${MAX_NANO_BANANA_REFERENCE_IMAGES} 张参考图`);
      return;
    }

    if (usesCapability) {
      if (!selectedCapability) {
        Message.error("请选择能力");
        return;
      }
      if (!isDuomiCapabilitySubmittable(selectedCapability)) {
        Message.error(`${selectedCapability.name}当前${capabilityStatusLabel[selectedCapability.status]}，不能提交`);
        return;
      }
      const missingField = selectedCapability.fields.find(
        (field) => field.required && !hasCapabilityValue(capabilityValues[field.key] ?? field.defaultValue)
      );
      if (missingField) {
        Message.error(`请填写${missingField.label}`);
        return;
      }

      const normalizedParams = Object.fromEntries(
        selectedCapability.fields
          .map((field) => [field.key, capabilityValues[field.key] ?? field.defaultValue] as const)
          .filter(([, value]) => value !== undefined && value !== "")
      );
      await onSubmit({
        mode: "text-to-image",
        prompt: getCapabilityPrompt(selectedCapability, normalizedParams, nextPrompt),
        width: 1024,
        height: 1024,
        size: "auto",
        count: 1,
        thinking: "high",
        model: selectedCapability.name,
        capabilityId: selectedCapability.id,
        category: selectedCapability.category,
        outputKind: capabilityOutputKind(selectedCapability.outputKind),
        capabilityParams: normalizedParams,
        estimatedPriceLabel: selectedCapability.priceLabel
      });
      return;
    }

    const resolvedImages = inputImages.map((image) => {
      const resolvedUrl = image.uploadKey ? uploadRegistry.getResolvedUrl(image.uploadKey) : undefined;
      return resolvedUrl ? { ...image, url: resolvedUrl, isPendingUpload: false } : image;
    });
    const inputImageUrls = resolvedImages.map((image) => image.url);
    const pendingUploads = resolvedImages
      .filter((img) => img.uploadKey && !isRemoteImageUrl(img.url) && uploadRegistry.hasUpload(img.uploadKey))
      .map((img) => ({
        placeholderUrl: img.url,
        uploadKey: img.uploadKey!,
        imageHostProfileId: img.imageHostProfileId
      }));
    const pendingUploadKeys = pendingUploads.map((item) => item.uploadKey);

    const resolvedSizeMode = currentSizeOptions.some((option) => option.value === sizeMode) ? sizeMode : "auto";
    const width = parseCustomDimension(customWidth);
    const height = parseCustomDimension(customHeight);
    const maxAspectRatio = !customProvider && apiProviderId === "grsai" && isGptImageVipModel(model) ? 3 : undefined;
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

    await onSubmit({
      customProviderId: customProvider?.config.id,
      mode: currentMode,
      prompt: nextPrompt,
      inputImageUrl: inputImageUrls[0],
      inputImageUrls,
      pendingUploadKeys: pendingUploadKeys.length > 0 ? pendingUploadKeys : undefined,
      pendingUploads: pendingUploads.length > 0 ? pendingUploads : undefined,
      width: 1024,
      height: 1024,
      size: requestSize,
      count,
      strength: currentMode === "image-to-image" ? 0.55 : undefined,
      thinking,
      model,
      imageSize: supportsNanoImageSize ? nanoImageSize : undefined,
      duration: isVideo ? videoDuration : undefined,
      sound: isKlingVideo ? sound : undefined
    });
  };

  const imageHostMenu = (
    <ReferenceImageHostMenu
      profiles={profiles}
      value={selectedProfileId}
      onChange={setSelectedProfileId}
    />
  );

  const imageAttachments = inputImages.length ? (
    <div className="composer-attachments mode-sensitive" aria-label="参考图片">
      {inputImages.map((image) => {
        const attachmentKey = image.id || image.uploadKey || image.url;
        return (
          <div className="composer-attachment" key={attachmentKey}>
            <button type="button" className="composer-attachment-preview" onClick={() => setPreviewImage(image)} title="放大预览" aria-label={`预览 ${image.originalName}`}>
              <img src={image.url} alt={image.originalName} />
              {image.isPendingUpload ? (
                <span className="composer-attachment-uploading" title="后台上传中...">
                  <Loader2 className="spin" size={12} />
                </span>
              ) : null}
            </button>
            <Button type="button" variant="secondary" size="icon-xs" onClick={() => removeImage(image.id || image.url)} aria-label={`移除 ${image.originalName}`}>
              <X />
            </Button>
          </div>
        );
      })}
    </div>
  ) : null;

  const renderQualitySelect = (id?: string, side: "top" | "bottom" = "bottom") => (
    <Select value={thinking} onValueChange={(value) => setThinking(value as ThinkingValue)}>
      <SelectTrigger id={id} aria-label="Quality" className="composer-select-trigger">
        <SelectValue>{thinking}</SelectValue>
      </SelectTrigger>
      <SelectContent side={side} sideOffset={6} position="popper" align="start" className="composer-select-content">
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

  const renderSizeSelect = (id?: string, side: "top" | "bottom" = "bottom") => (
    <Select value={sizeMode} onValueChange={(value) => setSizeMode(value as SizeMode)}>
      <SelectTrigger id={id} aria-label={isVideo || isNanoBanana ? "比例" : "Size"} className="composer-select-trigger">
        <SelectValue>{currentSizeOptions.find((option) => option.value === sizeMode)?.label ?? "auto"}</SelectValue>
      </SelectTrigger>
      <SelectContent side={side} sideOffset={6} position="popper" align="start" className="composer-select-content size-select-content">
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

  const renderNanoImageSizeSelect = (id?: string, side: "top" | "bottom" = "bottom") => (
    <Select key={model} value={nanoImageSize} onValueChange={(value) => setNanoImageSize(value as NanoImageSize)}>
      <SelectTrigger id={id} aria-label="分辨率" className="composer-select-trigger">
        <span data-slot="select-value">{nanoImageSize}</span>
      </SelectTrigger>
      <SelectContent side={side} sideOffset={6} position="popper" align="start" className="composer-select-content">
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

  const renderVideoDurationSelect = (id?: string, side: "top" | "bottom" = "bottom") => (
    <Select value={String(videoDuration)} onValueChange={(val) => setVideoDuration(Number(val))}>
      <SelectTrigger id={id} aria-label="时长" className="composer-select-trigger">
        <SelectValue>{currentVideoDurationOptions.find((opt) => opt.value === videoDuration)?.label ?? `${videoDuration}秒`}</SelectValue>
      </SelectTrigger>
      <SelectContent side={side} sideOffset={6} position="popper" align="start" className="composer-select-content">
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

  const renderSoundSwitch = (id?: string) => (
    <Switch
      id={id}
      checked={sound === "on"}
      onCheckedChange={(checked) => setSound(checked ? "on" : "off")}
      aria-label="音画同步"
      title={sound === "on" ? "关闭音画同步" : "开启音画同步"}
    />
  );

  const renderModelSelect = (id?: string, side: "top" | "bottom" = "bottom") => (
    <Select value={model} onValueChange={(value) => {
      // Radix 表单同步可能在挂载时发出空值，避免覆盖草稿恢复的模型。
      if (value) setModel(value);
    }}>
      <SelectTrigger id={id} aria-label="模型" className="composer-select-trigger">
        <SelectValue>{currentModelOption?.label ?? model}</SelectValue>
      </SelectTrigger>
      <SelectContent side={side} sideOffset={6} position="popper" align="start" className="composer-select-content model-select-content">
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

  const renderCreationMode = () =>
    !customProvider && apiProviderId === "duomi" ? (
      <div className="capability-mode-switch" aria-label="创作方式">
        <Button
          type="button"
          variant={creationMode === "model" ? "default" : "ghost"}
          aria-pressed={creationMode === "model"}
          size="sm"
          onClick={() => setCreationMode("model")}
        >
          <Sparkles data-icon="inline-start" />
          模型
        </Button>
        <Button
          type="button"
          variant={creationMode === "capability" ? "default" : "ghost"}
          aria-pressed={creationMode === "capability"}
          size="sm"
          disabled={!DUOMI_CAPABILITIES_ENABLED}
          title={DUOMI_CAPABILITIES_ENABLED ? undefined : "多米能力暂未开放"}
          onClick={() => setCreationMode("capability")}
        >
          {DUOMI_CAPABILITIES_ENABLED ? <Shapes data-icon="inline-start" /> : <LockKeyhole data-icon="inline-start" />}
          多米能力
        </Button>
      </div>
    ) : null;

  const renderCapabilityPanel = (side: "top" | "bottom" = "bottom") => {
    if (!usesCapability || !selectedCapability) return null;
    const providers = Array.from(new Set(categoryCapabilities.map((item) => item.provider)));

    return (
      <section className="duomi-capability-panel" aria-label="多米能力配置">
        <div className="duomi-capability-header">
          <div className="duomi-category-tabs" role="tablist" aria-label="能力分类">
            {capabilityCategories.map((category) => {
              const Icon = category === "image" ? ImageIcon : category === "video" ? Video : category === "music" ? Music : Wrench;
              return (
                <button
                  key={category}
                  type="button"
                  role="tab"
                  aria-selected={capabilityCategory === category}
                  className={capabilityCategory === category ? "selected" : ""}
                  onClick={() => setCapabilityCategory(category)}
                >
                  <Icon size={14} />
                  <span>{DUOMI_CATEGORY_LABELS[category]}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-1 min-w-0 justify-end">
            <Select
              value={selectedCapability.id}
              onValueChange={(value) => {
                const nextCapability = getDuomiCapability(value);
                if (!nextCapability) return;
                setCapabilityId(value);
                setCapabilityValues(getDuomiCapabilityDefaultValues(nextCapability));
              }}
            >
              <SelectTrigger aria-label="多米能力" className="duomi-capability-trigger flex-1 max-w-[280px]">
                <SelectValue>{selectedCapability.name}</SelectValue>
              </SelectTrigger>
              <SelectContent side={side} sideOffset={6} position="popper" align="start" className="duomi-capability-select-content">
                {providers.map((provider) => (
                  <SelectGroup key={provider}>
                    <SelectLabel>{provider}</SelectLabel>
                    {categoryCapabilities
                      .filter((item) => item.provider === provider)
                      .map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          <span className="duomi-capability-option">
                            <strong>{item.name}</strong>
                            <small>{item.priceLabel} · {capabilityStatusLabel[item.status]}</small>
                          </span>
                        </SelectItem>
                      ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="duomi-doc-btn flex-shrink-0 h-10 px-3 gap-1.5 font-semibold"
              onClick={() => setIsDocOpen(true)}
              title="查看多米 API 官方接口使用文档"
            >
              <BookOpen size={15} className="text-[var(--green)]" />
              <span className="hidden sm:inline text-xs">文档</span>
            </Button>
          </div>
        </div>

        <div className={`duomi-capability-summary status-${selectedCapability.status}`}>
          <div className="duomi-summary-header flex items-center justify-between w-full flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="duomi-provider-tag">{selectedCapability.provider}</span>
              <strong className="duomi-price-highlight">{selectedCapability.priceLabel}</strong>
              <em className="duomi-status-badge">{capabilityStatusLabel[selectedCapability.status]}</em>
            </div>
            {selectedCapability.priceNote ? <span className="duomi-price-note">{selectedCapability.priceNote}</span> : null}
          </div>
          {selectedCapability.description ? <p className="duomi-desc">{selectedCapability.description}</p> : null}
        </div>

        <DuomiCapabilityFields
          capability={selectedCapability}
          values={capabilityValues}
          onChange={(key, value) => setCapabilityValues((current) => ({ ...current, [key]: value }))}
        />

        {hasOpenedDocRef.current ? (
          <Suspense fallback={null}>
            <DuomiApiDocDialog open={isDocOpen} onOpenChange={setIsDocOpen} />
          </Suspense>
        ) : null}
      </section>
    );
  };

  const referencePreview = (
    <MediaPreview
      items={previewImage ? [{ url: previewImage.url, alt: previewImage.originalName }] : []}
      onClose={() => setPreviewImage(null)}
      ariaLabel="参考图片预览"
      title={previewImage?.originalName}
      description="参考图片"
    />
  );

  if (variant === "composer") {
    if (isCollapsed) {
      return (
        <button
          type="button"
          className="create-panel composer-panel composer-collapsed cursor-pointer flex items-center justify-between"
          onClick={() => setCollapsed(false)}
          title="展开创作面板"
          data-layout-obstacle="composer"
        >
          <span className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors">
            <PenLine size={16} />
            <span>写下一个新想法…</span>
          </span>
        </button>
      );
    }

    return (
      <>
        <form
          ref={panelRef}
          className="create-panel composer-panel"
          data-layout-obstacle="composer"
          onSubmit={submit}
          onDragEnter={dragImages}
          onDragOver={holdDraggedImages}
          onDragLeave={leaveDraggedImages}
          onDrop={dropImages}
          noValidate
        >
          <div className="composer-floating-controls">
            {!usesCapability ? <div className={`composer-fields ${!isNanoBanana && sizeMode === "custom" ? "has-custom-size" : ""}`} data-tour="composer-options">
              <Field orientation="horizontal">
                <FieldLabel htmlFor="composer-count">数量</FieldLabel>
                <Input
                  id="composer-count"
                  type="number"
                  min={1}
                  max={8}
                  value={count}
                  onChange={(event) => setCount(Math.min(8, Math.max(1, Number(event.target.value) || 1)))}
                />
              </Field>
              <Field orientation="horizontal">
                <FieldLabel htmlFor="composer-quality">{isVideo ? "时长" : isNanoBanana ? "分辨率" : "质量"}</FieldLabel>
                {isVideo
                  ? renderVideoDurationSelect("composer-quality", "top")
                  : isNanoBanana && supportsNanoImageSize
                    ? renderNanoImageSizeSelect("composer-quality", "top")
                    : isNanoBanana
                      ? <Input id="composer-quality" value="自动" readOnly aria-label="分辨率" />
                      : apiProviderId === "grsai"
                        ? <Input id="composer-quality" value="自动" readOnly aria-label="Quality" />
                        : renderQualitySelect("composer-quality", "top")}
              </Field>
              <Field orientation="horizontal">
                <FieldLabel htmlFor="composer-size">{isVideo || isNanoBanana ? "比例" : "尺寸"}</FieldLabel>
                {renderSizeSelect("composer-size", "top")}
              </Field>
              {!isNanoBanana && sizeMode === "custom" ? (
                <>
                  <Field orientation="horizontal" className="custom-size-field">
                    <FieldLabel htmlFor="composer-custom-width">宽</FieldLabel>
                    <Input
                      id="composer-custom-width"
                      inputMode="numeric"
                      min={16}
                      max={3840}
                      step={16}
                      type="number"
                      value={customWidth}
                      onChange={(event) => setCustomWidth(event.target.value)}
                    />
                  </Field>
                  <Field orientation="horizontal" className="custom-size-field">
                    <FieldLabel htmlFor="composer-custom-height">高</FieldLabel>
                    <Input
                      id="composer-custom-height"
                      inputMode="numeric"
                      min={16}
                      max={3840}
                      step={16}
                      type="number"
                      value={customHeight}
                      onChange={(event) => setCustomHeight(event.target.value)}
                    />
                  </Field>
                </>
              ) : null}
              <Field orientation="horizontal">
                <FieldLabel htmlFor="composer-model">模型</FieldLabel>
                {renderModelSelect("composer-model", "top")}
              </Field>
              {isKlingVideo ? (
                <Field orientation="horizontal" className="kling-sound-field">
                  <FieldLabel htmlFor="composer-sound">音画同步</FieldLabel>
                  {renderSoundSwitch("composer-sound")}
                </Field>
              ) : null}
              {modelPrice !== null ? (
                <div className="kling-price-pill" title={`预计价格：${formatModelPrice(modelPrice)}`}>
                  <span>预计</span>
                  <strong>{formatModelPrice(modelPrice)}</strong>
                </div>
              ) : null}
            </div> : (
              <div className="duomi-capability-active-label">
                <Shapes size={15} />
                <span>{selectedCapability?.name}</span>
              </div>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="composer-collapse-button"
              onClick={() => setCollapsed(true)}
              title="收起面板"
            >
              <ChevronDown size={18} />
            </Button>
          </div>

          <div className="composer-surface">
            {renderCreationMode()}
            {usesCapability ? renderCapabilityPanel("top") : null}
            {!usesCapability ? <Field className="composer-input-field">
              <FieldLabel htmlFor="composer-prompt" className="sr-only">提示词</FieldLabel>
              <InputGroup className={`composer-input-shell ${inputImages.length > 0 ? "has-attachments" : ""}${isDragActive ? " is-dragging" : ""}`} onPaste={pasteImages} data-tour="composer">
                {imageAttachments}
                <InputGroupTextarea
                  id="composer-prompt"
                  ref={promptTextareaRef}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  onPaste={pasteImages}
                  placeholder="描述你想生成的画面"
                />
                <InputGroupAddon align="block-end" className="composer-actions">
                  <div className="composer-secondary-actions">
                    <div className="composer-attach-group">
                      <Button type="button" variant="ghost" size="icon" className="composer-attach" asChild title="上传参考图片">
                        <label>
                          <input className="sr-only" type="file" accept="image/*" multiple onChange={uploadImage} />
                          {isUploading ? <Loader2 className="spin" /> : <Plus />}
                        </label>
                      </Button>
                      {imageHostMenu}
                    </div>
                    <PromptPolish
                      text={prompt}
                      onPolished={handlePolishedPrompt}
                      images={inputImages.map((image) => image.url)}
                    />
                  </div>
                  <div className="composer-submit-actions">
                    {notice && notice !== "准备就绪" ? (
                      <div className="composer-notice-inline" title={inputImages.length > 0 ? "检测到图片，将自动使用图生图" : notice}>
                        {inputImages.length > 0 ? "图生图模式" : notice}
                      </div>
                    ) : null}
                    <Button className="composer-submit" type="submit" disabled={isSubmitting}>
                      <span>{isSubmitting ? "加入中" : "加入队列"}</span>
                      {isSubmitting ? <Loader2 className="spin" data-icon="inline-end" /> : <ArrowUpRight data-icon="inline-end" />}
                    </Button>
                  </div>
                </InputGroupAddon>
              </InputGroup>
            </Field> : (
              <div className="duomi-capability-submit-row">
                <span>{selectedCapability?.priceLabel}</span>
                <Button
                  className="composer-submit"
                  type="submit"
                  disabled={isSubmitting || !selectedCapability || !isDuomiCapabilitySubmittable(selectedCapability)}
                >
                  {isSubmitting ? <Loader2 className="spin" data-icon="inline-start" /> : <Play data-icon="inline-start" />}
                  <span>{isSubmitting ? "加入中" : "加入队列"}</span>
                </Button>
              </div>
            )}
          </div>
        </form>
        {referencePreview}
      </>
    );
  }

  if (usesCapability) {
    return (
      <>
        <form ref={panelRef} className="create-panel" onSubmit={submit} noValidate>
          {renderCreationMode()}
          <div className="panel-title">
            <div>
              <p className="eyebrow">多米能力</p>
              <h2>{selectedCapability?.name ?? "选择能力"}</h2>
            </div>
            <Shapes size={24} />
          </div>
          {renderCapabilityPanel()}
          <Button
            type="submit"
            disabled={isSubmitting || !selectedCapability || !isDuomiCapabilitySubmittable(selectedCapability)}
          >
            {isSubmitting ? <Loader2 className="spin" data-icon="inline-start" /> : <Play data-icon="inline-start" />}
            {isSubmitting ? "加入中" : "加入能力任务队列"}
          </Button>
        </form>
        {referencePreview}
      </>
    );
  }

  return (
    <>
    <form
      ref={panelRef}
      className="create-panel"
      onSubmit={submit}
      onDragEnter={dragImages}
      onDragOver={holdDraggedImages}
      onDragLeave={leaveDraggedImages}
      onDrop={dropImages}
      noValidate
    >
      {renderCreationMode()}
      <div className="panel-title">
        <div>
          <p className="eyebrow">{isVideo ? "视频任务" : "绘图任务"}</p>
          <h2>{isVideo ? "创建视频" : "创建绘制"}</h2>
        </div>
        <Play size={24} />
      </div>

      <div className="reference-upload-group">
        <div className="reference-upload-tile">
          <label className={`upload-box${isDragActive ? " is-dragging" : ""}${inputImages.length > 0 ? " has-attachments" : ""}`}>
            <input type="file" accept="image/*" multiple onChange={uploadImage} />
            {isUploading ? <Loader2 className="spin" size={22} /> : <ImagePlus size={22} />}
            {inputImages.length === 0 && <span>上传参考图片</span>}
          </label>
          {imageHostMenu}
        </div>

        {imageAttachments}
      </div>

      <Field>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel>提示词</FieldLabel>
          <PromptPolish
            text={prompt}
            onPolished={handlePolishedPrompt}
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

      <div className="form-grid">
        <Field>
          <FieldLabel>数量</FieldLabel>
          <Input
            type="number"
            min={1}
            max={8}
            value={count}
            onChange={(event) => setCount(Math.min(8, Math.max(1, Number(event.target.value) || 1)))}
          />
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
          <FieldLabel>模型</FieldLabel>
          {renderModelSelect()}
        </Field>
      </div>

      {isKlingVideo ? (
        <div className="form-grid">
          <Field>
            <FieldLabel>音画同步</FieldLabel>
            {renderSoundSwitch()}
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



      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="spin" data-icon="inline-start" /> : <ImageUp data-icon="inline-start" />}
        {isSubmitting ? "加入中" : "加入绘制队列"}
      </Button>
    </form>
    {referencePreview}
    </>
  );
}
