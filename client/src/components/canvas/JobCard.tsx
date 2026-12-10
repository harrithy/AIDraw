import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Copy,
  Download,
  ImagePlus,
  Loader2,
  MoreHorizontal,
  PenLine,
  Play,
  RotateCcw,
  Sparkles,
  Trash2
} from "lucide-react";
import { memo, type CSSProperties, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { JobCardSize } from "../../lib/canvas";
import { downloadImage } from "../../lib/download";
import { formatDate } from "../../lib/format";
import type { ImageHostSettings } from "../../lib/imageHostConfig";
import { isKlingVideoModel, isNanoBananaModel, isVideoModel, supportsNanoBananaImageSize } from "../../lib/imageModels";
import { getJobOutputImages, getJobVisualKind } from "../../lib/jobImages";
import { statusLabel } from "../../lib/jobLabels";
import { formatModelPrice, getModelPrice } from "../../lib/modelPricing";
import { prefersReducedMotion } from "../../lib/motion";
import {
  getAttachmentVisibleLimit,
  getCollapsedAttachmentIndicator,
  getVisibleCardActionOrder,
  type CardActionId,
  type CardLayoutPreferences
} from "../../lib/uiPreferences";
import type { DrawJob } from "../../types";
import { MediaPreview } from "../modals/MediaPreview";
import { Button } from "../ui/button";
import { ImageHostUploadAction } from "../ui/ImageHostUploadAction";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "../ui/dialog";
import { Message } from "../ui/message";
import { RetryingImage } from "../ui/RetryingImage";
import { JobResultContent } from "./JobResultContent";
import { ContinueImageButton } from "./ContinueImageButton";

/** 同一任务多个版本之间的间距像素 */
const VERSION_GAP = 8;

/** JobCard 组件的 Props 类型 */
type JobCardProps = {
  job: DrawJob;
  cardSize: JobCardSize;
  index: number;
  total: number;
  posX: number;
  posY: number;
  isDragging: boolean;
  onMove: (jobId: string, direction: -1 | 1) => void;
  onPreview: (job: DrawJob) => void;
  onRetry: (jobId: string) => void;
  onEditRetry: (job: DrawJob) => void;
  onDelete?: (jobId: string) => void;
  onUploadLatestMedia?: (jobId: string, settings?: ImageHostSettings) => Promise<void>;
  onUseImage?: (url: string) => void;
  onContinueImage?: (job: DrawJob, url: string) => void;
  agentImageUrl?: string;
  cardPreferences: CardLayoutPreferences;
  /** 有展开内容或未结束的交互时，避免视口裁剪卸载卡片。 */
  onRetentionChange?: (jobId: string, retain: boolean) => void;
  /** 记录富结果卡片的真实高度，滚到长内容下半部分时仍能正确裁剪。 */
  onHeightChange?: (jobId: string, height: number) => void;
};

const statusIcon = (status: DrawJob["status"]) => {
  if (status === "running") return <Loader2 className="spin" size={16} />;
  if (status === "pending") return <Clock size={16} />;
  if (status === "failed") return <AlertCircle size={16} />;
  return <Sparkles size={16} />;
};

/**
 * 画布上的单个任务卡片组件。
 * 显示任务的提示词、状态、生成图片缩略图，并提供重试、下载、删除、
 * 重新绘制、拖拽排序等交互操作。使用 memo 避免无关更新引发的重渲染。
 */
export const JobCard = memo(function JobCard({
  job,
  cardSize,
  index,
  total,
  posX,
  posY,
  isDragging,
  onMove,
  onPreview,
  onRetry,
  onEditRetry,
  onDelete,
  onUploadLatestMedia,
  onUseImage,
  onContinueImage,
  agentImageUrl,
  cardPreferences,
  onRetentionChange,
  onHeightChange
}: JobCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [retryMenuOpen, setRetryMenuOpen] = useState(false);
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isUploadingLatest, setIsUploadingLatest] = useState(false);
  const [referencePreviewUrl, setReferencePreviewUrl] = useState<string | null>(null);
  const [attachmentsExpanded, setAttachmentsExpanded] = useState(false);
  const [resultPreviewOpen, setResultPreviewOpen] = useState(false);
  // 默认折叠历史版本：卡片只显示最新一张，点卡片右缘的展开按钮查看并对比新旧版本。
  // （如需默认展开并排显示所有版本，可把下面两个初始值改为 true。）
  const [versionsExpanded, setVersionsExpanded] = useState(false);
  const [renderHistory, setRenderHistory] = useState(false);
  const retainCard = versionsExpanded || renderHistory || attachmentsExpanded || resultPreviewOpen ||
    retryMenuOpen || uploadMenuOpen || showDeleteConfirm || referencePreviewUrl !== null || isDownloading || isUploadingLatest ||
    (toolsOpen && cardPreferences.toolbarBehavior !== "hover");
  useEffect(() => {
    onRetentionChange?.(job.id, retainCard);
  }, [job.id, retainCard, onRetentionChange]);
  useEffect(() => {
    const card = cardRef.current;
    if (!card || !onHeightChange) return;
    const observer = new ResizeObserver(([entry]) => {
      // 只跟踪高度，横向展开历史版本的逐帧宽度动画不触发画布重渲染。
      const height = entry?.borderBoxSize?.[0]?.blockSize ?? card.offsetHeight;
      onHeightChange(job.id, Math.ceil(height));
    });
    observer.observe(card);
    return () => observer.disconnect();
  }, [job.id, onHeightChange]);
  const versionAnimationRef = useRef<gsap.core.Tween | null>(null);
  const canRetry = job.status === "completed" || job.status === "failed";
  const outputImages = getJobOutputImages(job);
  const previousOutputCountRef = useRef(Math.max(1, outputImages.length));
  const currentImageUrl = outputImages[outputImages.length - 1];
  const hasRichResult = Boolean(job.outputAssets?.length || job.outputText !== undefined || job.outputData !== undefined);
  const isRichMediaOnly = Boolean(job.outputAssets?.length) &&
    job.outputAssets!.every((asset) => asset.kind === "image" || asset.kind === "video") &&
    job.outputText === undefined &&
    job.outputData === undefined;
  const currentAssetKind = getJobVisualKind(job, currentImageUrl);
  const isCurrentVideo = currentAssetKind === "video";
  const hasVisualPrimary = currentAssetKind === "image" || currentAssetKind === "video";
  const mediaLabel = isCurrentVideo ? "视频" : "图片";
  const hasMultipleVersions = outputImages.length > 1;
  const displayedVersions = hasMultipleVersions
    ? renderHistory
      ? outputImages.map((imageUrl, imageIndex) => ({
          imageUrl,
          versionNumber: imageIndex + 1
        }))
      : currentImageUrl
        ? [{ imageUrl: currentImageUrl, versionNumber: outputImages.length }]
        : []
    : [];
  const layoutVersionCount = hasMultipleVersions && versionsExpanded ? outputImages.length : 1;
  const expandedImageWidth =
    layoutVersionCount * cardSize.imageWidth + (layoutVersionCount - 1) * VERSION_GAP;
  const historyImageWidth =
    Math.max(1, displayedVersions.length) * cardSize.imageWidth + (Math.max(1, displayedVersions.length) - 1) * VERSION_GAP;
  const expandedOffsetX = expandedImageWidth - cardSize.imageWidth;
  const isRegenerating = Boolean(currentImageUrl) && (job.status === "pending" || job.status === "running");
  const sizeLabel = job.size || (job.width && job.height ? `${job.width}x${job.height}` : "auto");
  const usesNanoBanana = isNanoBananaModel(job.model);
  const qualityLabel = usesNanoBanana
    ? supportsNanoBananaImageSize(job.model)
      ? job.imageSize ?? "4K"
      : "自动"
    : job.thinking === "low" || job.thinking === "medium" || job.thinking === "high"
      ? job.thinking
      : "high";
  const referenceImages =
    job.mode === "image-to-image"
      ? (job.inputImageUrls?.length ? job.inputImageUrls : job.inputImageUrl ? [job.inputImageUrl] : [])
          .map((url) => url.trim())
          .filter(Boolean)
      : [];
  const configuredAttachmentLimit = getAttachmentVisibleLimit(cardPreferences);
  const attachmentVisibleLimit = Number.isFinite(configuredAttachmentLimit)
    ? configuredAttachmentLimit
    : Math.max(1, referenceImages.length);
  const stackThumbnailCount = Math.min(
    referenceImages.length,
    Number.isFinite(attachmentVisibleLimit) ? Math.max(1, Math.min(3, attachmentVisibleLimit)) : 3
  );
  const listThumbnailCount = Number.isFinite(attachmentVisibleLimit)
    ? Math.max(1, attachmentVisibleLimit)
    : referenceImages.length;
  const collapsedReferenceImages =
    cardPreferences.attachmentMode === "summary"
      ? referenceImages.slice(0, 1)
      : cardPreferences.attachmentMode === "stack"
        ? referenceImages.slice(0, stackThumbnailCount)
        : referenceImages.slice(0, listThumbnailCount);
  const displayedReferenceImages = attachmentsExpanded ? referenceImages : collapsedReferenceImages;
  const collapsedAttachmentIndicator = attachmentsExpanded
    ? null
    : getCollapsedAttachmentIndicator(
        cardPreferences.attachmentMode,
        referenceImages.length,
        displayedReferenceImages.length
      );
  const availableActionIds = new Set<CardActionId>([
    ...(canRetry ? (["retry"] as CardActionId[]) : []),
    "movePrevious",
    "moveNext",
    ...(currentImageUrl && hasVisualPrimary ? (["download", "copyLink"] as CardActionId[]) : []),
    ...(currentImageUrl && hasVisualPrimary && onUploadLatestMedia ? (["upload"] as CardActionId[]) : []),
    ...(currentImageUrl && currentAssetKind === "image" && onUseImage
      ? (["useAsReference"] as CardActionId[])
      : []),
    ...(onDelete ? (["delete"] as CardActionId[]) : [])
  ]);
  const visibleActionOrder = getVisibleCardActionOrder(cardPreferences, availableActionIds);
  const isToolbarExpanded = cardPreferences.toolbarBehavior === "always" || toolsOpen || (uploadMenuOpen && visibleActionOrder.includes("upload"));
  /** 模型预计价格：视频按查表/按秒，图片按固定单价；无 sound 字段的旧 Kling 任务按关闭（off）计 */
  const jobPrice = getModelPrice(
    job.model,
    job.thinking === "high" ? "pro" : "std",
    job.duration ?? (isKlingVideoModel(job.model) ? 5 : 10),
    job.sound ?? "off",
    job.provider ?? job.credentialProviderId
  );
  const jobPriceLabel = jobPrice === null ? "价格未知" : `约${formatModelPrice(jobPrice)}`;
  const klingSoundLabel = job.sound === "on" ? "有声" : job.sound === "off" ? "无声" : null;
  const cardStyle: CSSProperties &
    Record<
      | "--job-card-width"
      | "--job-card-base-width"
      | "--job-card-height"
      | "--job-image-width"
      | "--job-image-height"
      | "--job-expanded-offset"
      | "--job-expanded-image-width"
      | "--job-history-image-width"
      | "--job-version-count"
      | "--job-reference-thumb-size"
      | "--job-reference-visible-count"
      | "--job-reference-max-size",
      string
    > = {
    left: `calc(${posX}px - var(--job-expanded-offset))`,
    top: `${posY}px`,
    "--job-card-width": `calc(${cardSize.cardWidth}px + var(--job-expanded-offset))`,
    "--job-card-base-width": `${cardSize.cardWidth}px`,
    "--job-card-height": `${cardSize.cardHeight}px`,
    "--job-image-width": `${cardSize.imageWidth}px`,
    "--job-image-height": `${cardSize.imageHeight}px`,
    "--job-expanded-offset": `${expandedOffsetX}px`,
    "--job-expanded-image-width": `calc(${cardSize.imageWidth}px + var(--job-expanded-offset))`,
    "--job-history-image-width": `${historyImageWidth}px`,
    "--job-version-count": String(Math.max(1, displayedVersions.length)),
    "--job-reference-thumb-size": `${cardPreferences.attachmentThumbnailSize}px`,
    "--job-reference-visible-count": String(Math.max(1, attachmentVisibleLimit)),
    "--job-reference-max-size": `${
      Math.max(1, attachmentVisibleLimit) * cardPreferences.attachmentThumbnailSize +
      Math.max(0, attachmentVisibleLimit - 1) * 8 +
      12
    }px`
  };

  const { contextSafe } = useGSAP({ scope: cardRef });

  const toggleVersions = contextSafe(() => {
    const card = cardRef.current;
    const image = card?.querySelector<HTMLElement>(".job-image");
    if (!card || !image) return;

    const nextExpanded = !versionsExpanded;
    versionAnimationRef.current?.kill();

    if (prefersReducedMotion()) {
      flushSync(() => {
        setRenderHistory(nextExpanded);
        setVersionsExpanded(nextExpanded);
      });
      versionAnimationRef.current = null;
      return;
    }

    const cardStyles = window.getComputedStyle(card);
    const imageStyles = window.getComputedStyle(image);
    const currentCardWidth = Number.parseFloat(cardStyles.width);
    const currentImageWidth = Number.parseFloat(imageStyles.width);
    const currentOffset = Number.parseFloat(cardStyles.getPropertyValue("--job-expanded-offset"));
    const targetVersionCount = nextExpanded ? outputImages.length : 1;
    const targetImageWidth =
      targetVersionCount * cardSize.imageWidth + (targetVersionCount - 1) * VERSION_GAP;
    const targetOffset = targetImageWidth - cardSize.imageWidth;

    flushSync(() => {
      if (nextExpanded) setRenderHistory(true);
      setVersionsExpanded(nextExpanded);
    });

    versionAnimationRef.current = gsap.fromTo(
      card,
      {
        "--job-expanded-offset": `${
          Number.isFinite(currentOffset)
            ? currentOffset
            : Number.isFinite(currentCardWidth)
              ? currentCardWidth - cardSize.cardWidth
              : Number.isFinite(currentImageWidth)
                ? currentImageWidth - cardSize.imageWidth
                : expandedOffsetX
        }px`
      },
      {
        "--job-expanded-offset": `${targetOffset}px`,
        duration: 0.5,
        ease: "power2.inOut",
        overwrite: true,
        onComplete: () => {
          versionAnimationRef.current = null;
          if (!nextExpanded) setRenderHistory(false);
        }
      }
    );
  });

  const handleDownload = async () => {
    if (!currentImageUrl || isDownloading) return;

    setIsDownloading(true);
    try {
      await downloadImage(currentImageUrl, job.prompt, isCurrentVideo ? "video" : "image");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleUploadLatest = async (settings?: ImageHostSettings) => {
    if (!currentImageUrl || !onUploadLatestMedia || isUploadingLatest) return;

    setIsUploadingLatest(true);
    try {
      await onUploadLatestMedia(job.id, settings);
      Message.success(`最新${mediaLabel}已上传到图床`);
    } catch (error) {
      Message.error(error instanceof Error ? error.message : `上传最新${mediaLabel}失败`);
    } finally {
      setIsUploadingLatest(false);
    }
  };

  const handleCopyLink = async () => {
    if (!currentImageUrl) return;

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentImageUrl);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = currentImageUrl;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      Message.success(`已复制最新${mediaLabel}链接`);
    } catch (error) {
      Message.error(error instanceof Error ? error.message : "复制链接失败");
    }
  };

  const handleCopyPrompt = async () => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(job.prompt);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = job.prompt;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      Message.success("已复制标题");
    } catch (error) {
      Message.error(error instanceof Error ? error.message : "复制标题失败");
    }
  };

  // 重绘菜单打开时，点击卡片外部或按 Esc 关闭菜单
  useEffect(() => {
    if (!retryMenuOpen) return;

    const closeOnPointerDown = (event: PointerEvent) => {
      const card = cardRef.current;
      if (card && !card.contains(event.target as Node)) setRetryMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRetryMenuOpen(false);
    };

    document.addEventListener("pointerdown", closeOnPointerDown);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointerDown);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [retryMenuOpen]);

  // 工具栏收起时，一并关闭重绘菜单。
  useEffect(() => {
    if (!isToolbarExpanded) setRetryMenuOpen(false);
  }, [isToolbarExpanded]);

  useEffect(() => {
    setAttachmentsExpanded(false);
  }, [cardPreferences.attachmentMode, cardPreferences.attachmentMaxVisible]);

  useGSAP(
    () => {
      const previousCount = previousOutputCountRef.current;
      const nextCount = Math.max(1, outputImages.length);
      previousOutputCountRef.current = nextCount;
      if (!versionsExpanded || nextCount <= previousCount || prefersReducedMotion()) return;

      const card = cardRef.current;
      if (!card) return;

      const previousImageWidth = previousCount * cardSize.imageWidth + (previousCount - 1) * VERSION_GAP;
      const previousOffset = previousImageWidth - cardSize.imageWidth;

      versionAnimationRef.current?.kill();
      versionAnimationRef.current = gsap.fromTo(
        card,
        {
          "--job-expanded-offset": `${previousOffset}px`
        },
        {
          "--job-expanded-offset": `${expandedOffsetX}px`,
          duration: 0.5,
          ease: "power2.inOut",
          overwrite: true,
          onComplete: () => {
            versionAnimationRef.current = null;
          }
        }
      );
    },
    { dependencies: [outputImages.length], scope: cardRef }
  );

  useGSAP(
    () => {
      if (!isToolbarExpanded || prefersReducedMotion()) return;

      const toolButtons = gsap.utils.toArray<HTMLElement>(".job-actions button:not(.job-tools-toggle)");
      if (toolButtons.length === 0) return;

      gsap.fromTo(
        toolButtons,
        { y: -6, autoAlpha: 0 },
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.2,
          ease: "power2.out",
          stagger: 0.03,
          clearProps: "all"
        }
      );
    },
    { dependencies: [isToolbarExpanded], scope: cardRef }
  );

  const renderAction = (actionId: CardActionId) => {
    switch (actionId) {
      case "retry":
        return (
          <div className="job-retry-wrapper" key={actionId}>
            <button
              type="button"
              className={`job-retry-toggle${retryMenuOpen ? " is-open" : ""}`}
              onClick={() => setRetryMenuOpen((value) => !value)}
              title="重新绘制"
              aria-haspopup="menu"
              aria-expanded={retryMenuOpen}
            >
              <RotateCcw size={15} />
            </button>
            {retryMenuOpen ? (
              <div className="job-retry-menu" role="menu">
                {!job.capabilityId ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="job-retry-menu-item"
                    onClick={() => {
                      setRetryMenuOpen(false);
                      setToolsOpen(false);
                      onEditRetry(job);
                    }}
                  >
                    <PenLine size={14} />
                    <span>重新编辑</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  className="job-retry-menu-item"
                  onClick={() => {
                    setRetryMenuOpen(false);
                    onRetry(job.id);
                  }}
                >
                  <Play size={14} />
                  <span>继续</span>
                </button>
              </div>
            ) : null}
          </div>
        );
      case "movePrevious":
        return (
          <button key={actionId} type="button" onClick={() => onMove(job.id, -1)} disabled={index === 0} title="上移">
            <ArrowUp size={15} />
          </button>
        );
      case "moveNext":
        return (
          <button key={actionId} type="button" onClick={() => onMove(job.id, 1)} disabled={index === total - 1} title="下移">
            <ArrowDown size={15} />
          </button>
        );
      case "download":
        return (
          <button key={actionId} type="button" onClick={() => void handleDownload()} disabled={isDownloading} title={`下载${mediaLabel}`}>
            {isDownloading ? <Loader2 className="spin" size={15} /> : <Download size={15} />}
          </button>
        );
      case "copyLink":
        return (
          <button key={actionId} type="button" onClick={() => void handleCopyLink()} title={`复制最新${mediaLabel}链接`}>
            <Copy size={15} />
          </button>
        );
      case "upload":
        return (
          <ImageHostUploadAction
            key={actionId}
            label={`上传最新${mediaLabel}到图床`}
            busy={isUploadingLatest}
            iconSize={15}
            onUpload={(settings) => void handleUploadLatest(settings)}
            onMenuOpenChange={setUploadMenuOpen}
          />
        );
      case "useAsReference":
        return (
          <button key={actionId} type="button" onClick={() => onUseImage?.(currentImageUrl!)} title="作为参考图引用">
            <ImagePlus size={15} />
          </button>
        );
      case "delete":
        return (
          <button
            key={actionId}
            type="button"
            className="job-delete-btn"
            onClick={() => setShowDeleteConfirm(true)}
            title="删除盒子"
          >
            <Trash2 size={15} />
          </button>
        );
      default:
        return null;
    }
  };

  return (
    <article
      ref={cardRef}
      className={`job-card status-${job.status}${isToolbarExpanded ? " tools-open" : ""}${toolsOpen ? " tools-manually-open" : ""}${
        isDragging ? " card-dragging" : ""
      }${cardPreferences.attachmentVisible && referenceImages.length > 0 ? " has-references" : ""}${
        hasMultipleVersions ? " has-output-versions" : ""
      }${hasMultipleVersions && versionsExpanded ? " versions-expanded" : ""} toolbar-side-${
        cardPreferences.toolbarSide
      } toolbar-behavior-${cardPreferences.toolbarBehavior} attachment-side-${
        cardPreferences.attachmentSide
      } attachment-mode-${cardPreferences.attachmentMode}${attachmentsExpanded ? " attachments-expanded" : ""}`}
      data-job-id={job.id}
      style={cardStyle}
    >
      {cardPreferences.attachmentVisible && referenceImages.length > 0 ? (
        <div
          className="job-reference-strip"
          aria-label="参考图片"
          data-reference-count={referenceImages.length}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {displayedReferenceImages.map((imageUrl, imageIndex) => (
            <button
              key={`${imageUrl}-${imageIndex}`}
              type="button"
              className="job-reference-thumb"
              onClick={() => setReferencePreviewUrl(imageUrl)}
              title="放大参考图"
            >
              <RetryingImage
                src={imageUrl}
                alt={`参考图片 ${imageIndex + 1}`}
                loading="lazy"
                decoding="async"
              />
            </button>
          ))}
          {collapsedAttachmentIndicator ? (
            <button
              type="button"
              className={`job-reference-count${cardPreferences.attachmentMode === "stack" ? " is-stack-count" : ""}`}
              onClick={() => setAttachmentsExpanded(true)}
              aria-label={`展开全部 ${referenceImages.length} 张参考图片`}
              title="展开全部参考图片"
            >
              {collapsedAttachmentIndicator}
            </button>
          ) : attachmentsExpanded && referenceImages.length > 1 ? (
            <button
              type="button"
              className="job-reference-count is-collapse"
              onClick={() => setAttachmentsExpanded(false)}
              aria-label="收起参考图片"
              title="收起参考图片"
            >
              收起
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="job-card-header">
        <h3>
          <button
            type="button"
            className="job-card-title-button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => void handleCopyPrompt()}
            title="点击复制标题"
          >
            {job.prompt}
          </button>
        </h3>
      </div>

      <div
        className="job-actions"
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center"
        }}
        onMouseEnter={() => {
          if (cardPreferences.toolbarBehavior === "hover") setToolsOpen(true);
        }}
        onMouseLeave={() => {
          if (cardPreferences.toolbarBehavior === "hover") setToolsOpen(false);
        }}
        onFocus={() => {
          if (cardPreferences.toolbarBehavior === "hover") setToolsOpen(true);
        }}
        onBlur={(event) => {
          if (
            cardPreferences.toolbarBehavior === "hover" &&
            !event.currentTarget.contains(event.relatedTarget as Node | null)
          ) {
            setToolsOpen(false);
          }
        }}
      >
        <button
          type="button"
          className="job-tools-toggle"
          onClick={() => setToolsOpen((value) => !value)}
          aria-expanded={isToolbarExpanded}
          title={isToolbarExpanded ? "收起工具栏" : "展开工具栏"}
        >
          <MoreHorizontal size={15} />
        </button>
        {isToolbarExpanded ? visibleActionOrder.map(renderAction) : null}
      </div>

      <div className={`job-image ${currentImageUrl || hasRichResult ? "has-output" : ""}${hasMultipleVersions ? " has-versions" : ""}${hasRichResult ? " has-rich-result" : ""}${isRichMediaOnly ? " is-rich-media-only" : ""}`}>
        {/* 纯图片/视频任务存在多版本历史时，优先展示版本对比条；
            outputAssets 只保存最新一次的资产，直接用 JobResultContent 会丢掉旧版对比。 */}
        {hasRichResult && !(isRichMediaOnly && hasMultipleVersions) ? (
          <JobResultContent job={job} onPreviewOpenChange={setResultPreviewOpen} onRetry={onRetry} onEditRetry={onEditRetry}
            onDelete={onDelete} onUploadLatestMedia={onUploadLatestMedia} onUseImage={onUseImage}
            onContinueImage={onContinueImage} agentImageUrl={agentImageUrl} />
        ) : currentImageUrl ? (
          hasMultipleVersions ? (
            <div className="job-image-comparison">
              {displayedVersions.map(({ imageUrl, versionNumber }) => {
                const isLatest = versionNumber === outputImages.length;
                const isMediaVideo = getJobVisualKind(job, imageUrl) === "video";

                return (
                  <div className="job-version-cell" key={`${versionNumber}-${imageUrl}`}>
                    <button
                      type="button"
                      className={`job-image-version${isLatest ? " is-latest" : ""}`}
                      onClick={() => onPreview(job)}
                      title={isLatest ? `查看当前版本 V${versionNumber}` : `查看并对比 V${versionNumber}`}
                    >
                      {isMediaVideo ? (
                        <video src={imageUrl} autoPlay loop muted playsInline className="retrying-img is-loaded" />
                      ) : (
                        <RetryingImage src={imageUrl} alt={`${job.prompt}，版本 ${versionNumber}`} />
                      )}
                      <span>{isLatest ? "当前" : "上一版"} · V{versionNumber}</span>
                    </button>
                    {!isMediaVideo && onContinueImage ? <ContinueImageButton selected={agentImageUrl === imageUrl} onClick={() => onContinueImage(job, imageUrl)} /> : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              <button type="button" className="job-image-button" onClick={() => onPreview(job)} title="放大预览">
                {isCurrentVideo ? (
                  <video src={currentImageUrl} autoPlay loop muted playsInline className="retrying-img is-loaded" />
                ) : (
                  <RetryingImage key={currentImageUrl} src={currentImageUrl} alt={job.prompt} />
                )}
              </button>
              {!isCurrentVideo && onContinueImage ? <ContinueImageButton selected={agentImageUrl === currentImageUrl} onClick={() => onContinueImage(job, currentImageUrl)} /> : null}
            </>
          )
        ) : (
          <div className="job-placeholder">
            {job.remoteStatus === "uploading_reference" ? (
              <>
                <Loader2 className="spin" size={16} />
                <span>上传参考图中...</span>
              </>
            ) : (
              <>
                {statusIcon(job.status)}
                <span>{statusLabel[job.status]}</span>
              </>
            )}
          </div>
        )}
        {isRegenerating ? (
          <span className="job-regenerating-status">
            {job.status === "running" ? <Loader2 className="spin" size={13} /> : <Clock size={13} />}
            正在生成新版本
          </span>
        ) : null}
      </div>

      {hasMultipleVersions ? (
        <button
          type="button"
          className="job-version-toggle"
          onClick={toggleVersions}
          aria-expanded={versionsExpanded}
          title={versionsExpanded ? "收纳历史版本" : "向左展开历史版本"}
        >
          {versionsExpanded ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
        </button>
      ) : null}

      <div className="job-body">
        {job.capabilityId ? (
          <div className="job-capability-line">
            <strong>{job.model}</strong>
            <span>{job.estimatedPriceLabel ?? "以实际账单为准"}</span>
          </div>
        ) : null}
        <div className="job-meta-line" aria-label="任务参数">
          <span className="job-meta-item">
            <em>时间</em>
            <strong>{formatDate(job.createdAt)}</strong>
          </span>
          <span className="job-meta-item">
            <em>{isVideoModel(job.model) ? "时长" : usesNanoBanana ? "分辨率" : "质量"}</em>
            <strong>{isVideoModel(job.model) ? `${job.duration ?? (isKlingVideoModel(job.model) ? 5 : 10)}秒` : qualityLabel}</strong>
          </span>
          <span className="job-meta-item">
            <em>尺寸</em>
            <strong>{sizeLabel}</strong>
          </span>
          {jobPrice !== null ? (
            <span className="job-meta-item">
              <em>{klingSoundLabel ? "声音" : "价格"}</em>
              <strong>{klingSoundLabel ? `${klingSoundLabel} · ${jobPriceLabel}` : jobPriceLabel}</strong>
            </span>
          ) : null}
        </div>
        {job.errorMessage ? <small className="error-text">{job.errorMessage}</small> : null}
      </div>

      <MediaPreview
        items={referencePreviewUrl ? [{ url: referencePreviewUrl, alt: "参考图片" }] : []}
        onClose={() => setReferencePreviewUrl(null)}
        ariaLabel="参考图片预览"
      />

      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除确认</DialogTitle>
            <DialogDescription>
              确定要删除这个盒子吗？内部生成的图片与相关数据均将被清除。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteConfirm(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setShowDeleteConfirm(false);
                onDelete?.(job.id);
              }}
            >
              确定删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  );
});
