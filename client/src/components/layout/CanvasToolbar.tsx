import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowRight, Cat, Check, ChevronDown, CircleHelp, Clock, Copy, Folder, Github, Image, Images, LayoutGrid, ListFilter, LocateFixed, Maximize2, Megaphone, Moon, MoreHorizontal, RefreshCw, Search, Settings, SlidersHorizontal, Sun, Trash2, WandSparkles, X, ZoomIn, ZoomOut } from "lucide-react";
import type { LayoutDirection } from "../../lib/canvas";
import type { ImageHostSettings } from "../../lib/imageHostConfig";
import { getJobOutputImages, getJobVisualKind } from "../../lib/jobImages";
import { matchJobSearch, splitHighlight, type JobSearchMatch } from "../../lib/jobSearch";
import type { DrawFolder, DrawJob, UploadedImage } from "../../types";
import { GlobalAssetLibrary } from "../panels/GlobalAssetLibrary";
import { LocalImage } from "../ui/LocalImage";

/** CanvasToolbar 组件的 Props 类型 */
type CanvasToolbarProps = {
  /** 当前画布缩放比例 */
  zoom: number;
  /** 全部文件夹当前保留的生成图片总数，包含重绘历史。 */
  generatedImageCount: number;
  /** 是否处于深色模式 */
  darkMode: boolean;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onResetCanvas: () => void;
  /** 当前文件夹是否已有可跳转的生成结果 */
  hasLatestOutput: boolean;
  onJumpToLatestOutput: () => void;
  onSortByTime: () => void;
  onOpenApiSettings: () => void;
  onOpenAgent?: () => void;
  agentOpen?: boolean;
  onOpenPersonalization: () => void;
  onOpenGuide: () => void;
  /** 打开版本更新公告弹窗 */
  onOpenAnnouncement?: () => void;
  /** 未读的版本更新公告数量 */
  unreadAnnouncementsCount?: number;
  onSortByName: () => void;
  onToggleTheme: () => void;
  /** Mugi 桌宠是否开启 */
  petEnabled: boolean;
  /** 切换桌宠开关 */
  onTogglePet: () => void;
  /** 生成失败任务数量 */
  failedJobsCount?: number;
  /** 一键清理失败任务回调 */
  onClearFailedJobs?: () => void;
  /** 应用排版模板回调 */
  onApplyLayout?: (direction: LayoutDirection, gridColumns: number) => void;
  /** 搜索关键词 */
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  /** 当前画布上的所有任务，用于搜索过滤 */
  jobs: DrawJob[];
  /** 全局所有任务列表（跨文件夹），用于全局搜索 */
  allJobs?: DrawJob[];
  /** 文件夹列表，用于展示任务归属与跨文件夹跳转 */
  folders?: DrawFolder[];
  /** 点击搜索结果项的回调（跳转定位） */
  onSelectJob?: (job: DrawJob) => void;
  /** 全局所有素材列表（跨文件夹共通） */
  allUploadedImages?: UploadedImage[];
  /** 全局素材是否正在加载 */
  isAllImagesLoading?: boolean;
  /** 使用素材作为参考图回调 */
  onUseImage?: (url: string) => void;
  /** 删除素材记录回调 */
  onDeleteImage?: (imageId: string) => Promise<void>;
  /** 直接上传新素材到素材库回调 */
  onUploadImage?: (file: File, imageHost?: ImageHostSettings) => Promise<UploadedImage>;
  /** 是否展示素材库入口（遵循偏好设置） */
  showAssetLibrary?: boolean;
  /** 渲染在工具栏最左端的自定义内容（如文件夹导入/导出按钮） */
  children?: React.ReactNode;
};

/** 未归属任何文件夹时展示的默认文件夹名（同时参与搜索匹配）。 */
const DEFAULT_FOLDER_LABEL = "默认文件夹";

/** 命中来源字段对应的展示文案。 */
const SEARCH_SOURCE_LABELS = {
  negativePrompt: "反向提示词",
  folder: "文件夹名"
} as const;

/** 按搜索命中下标渲染文本，命中字符包裹为高亮标记。 */
function HighlightedText({ text, indices }: { text: string; indices: number[] | null | undefined }) {
  return (
    <>
      {splitHighlight(text, indices).map((segment, index) =>
        segment.hit ? (
          <mark key={index} className="search-hit">
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        )
      )}
    </>
  );
}

/**
 * 画布工具栏组件。
 * 提供缩放控制、画布重置、排序模式切换、深色模式切换、
 * API 设置入口、新手引导入口、总素材库及任务模糊搜索功能。
 */
export function CanvasToolbar({
  zoom,
  generatedImageCount,
  darkMode,
  onZoomOut,
  onZoomIn,
  onResetCanvas,
  hasLatestOutput,
  onJumpToLatestOutput,
  onSortByTime,
  onOpenApiSettings,
  onOpenAgent,
  agentOpen = false,
  onOpenPersonalization,
  onOpenGuide,
  onOpenAnnouncement,
  unreadAnnouncementsCount,
  onSortByName,
  onToggleTheme,
  petEnabled,
  onTogglePet,
  failedJobsCount,
  onClearFailedJobs,
  onApplyLayout,
  searchQuery,
  onSearchQueryChange,
  jobs,
  allJobs = [],
  folders = [],
  onSelectJob,
  allUploadedImages = [],
  isAllImagesLoading = false,
  onUseImage,
  onDeleteImage,
  onUploadImage,
  showAssetLibrary = true,
  children
}: CanvasToolbarProps) {
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [assetLibraryOpen, setAssetLibraryOpen] = useState(false);
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>(() => {
    return (window.localStorage.getItem("aidraw-layout-direction") as LayoutDirection) || "horizontal";
  });
  const [gridCols, setGridCols] = useState<number>(() => {
    const saved = Number(window.localStorage.getItem("aidraw-layout-columns"));
    return Number.isFinite(saved) && saved >= 1 ? saved : 3;
  });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const layoutMenuRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  // 原生 details 保留键盘操作；点击外部、选择操作或按 Escape 时收起菜单。
  useEffect(() => {
    const closeMenus = (event: Event) => {
      const target = event.target as HTMLElement | null;
      const isEscape = event instanceof KeyboardEvent && event.key === "Escape";
      if (event.type === "keydown" && !isEscape) return;
      toolbarRef.current?.querySelectorAll<HTMLDetailsElement>("details[open]").forEach((details) => {
        if (isEscape || !details.contains(target) || target?.closest("button")) {
          details.open = false;
          if (isEscape) {
            event.preventDefault();
            details.querySelector("summary")?.focus();
          }
        }
      });
    };
    document.addEventListener("click", closeMenus);
    document.addEventListener("keydown", closeMenus);
    return () => {
      document.removeEventListener("click", closeMenus);
      document.removeEventListener("keydown", closeMenus);
    };
  }, []);

  // 点击外部或按 Esc 关闭排版菜单
  useEffect(() => {
    if (!layoutMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (layoutMenuRef.current && !layoutMenuRef.current.contains(e.target as Node)) {
        setLayoutMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLayoutMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [layoutMenuOpen]);

  // 当外部传入的 searchQuery 发生改变时，自动将搜索栏展开
  useEffect(() => {
    if (searchQuery) {
      setIsSearchExpanded(true);
    }
  }, [searchQuery]);

  // 当搜索框展开时，自动聚焦到输入框
  useEffect(() => {
    if (isSearchExpanded && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isSearchExpanded]);

  const handleClearOrCollapse = () => {
    if (searchQuery) {
      onSearchQueryChange("");
      if (inputRef.current) {
        inputRef.current.focus();
      }
    } else {
      setIsSearchExpanded(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setIsSearchExpanded(false);
      onSearchQueryChange("");
    } else if (e.key === "Enter" && matchingJobs.length > 0) {
      onSelectJob?.(matchingJobs[0]);
      setIsSearchExpanded(false);
    }
  };

  const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    // 检查焦点是否移出了搜索框容器（包括输入框和清除按钮）
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      if (!searchQuery) {
        setIsSearchExpanded(false);
      }
    }
  };

  const folderNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    folders?.forEach((folder) => {
      map[folder.id] = folder.name;
    });
    return map;
  }, [folders]);

  const searchJobs = useMemo(() => {
    return allJobs && allJobs.length > 0 ? allJobs : jobs;
  }, [allJobs, jobs]);

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [] as { job: DrawJob; match: JobSearchMatch }[];

    return searchJobs
      .map((job) => ({
        job,
        match: matchJobSearch(job, folderNameMap[job.folderId] || DEFAULT_FOLDER_LABEL, searchQuery)
      }))
      .filter((result): result is { job: DrawJob; match: JobSearchMatch } => result.match !== null);
  }, [searchJobs, searchQuery, folderNameMap]);

  const matchingJobs = useMemo(() => searchResults.map((result) => result.job), [searchResults]);

  return (
    <div ref={toolbarRef} className="canvas-toolbar floating-toolbar" data-layout-obstacle="toolbar" aria-label="画布工具栏">
      <div className="tool-group toolbar-zoom">
        <button type="button" onClick={onZoomOut} title="缩小">
          <ZoomOut size={17} />
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={onZoomIn} title="放大">
          <ZoomIn size={17} />
        </button>
        <button type="button" onClick={onResetCanvas} title="重置画布">
          <Maximize2 size={17} />
        </button>
        <button
          type="button"
          onClick={onJumpToLatestOutput}
          disabled={!hasLatestOutput}
          title={hasLatestOutput ? "跳到最新图片或视频盒子" : "当前文件夹暂无生成结果"}
          aria-label={hasLatestOutput ? "跳到最新图片或视频盒子" : "当前文件夹暂无生成结果"}
        >
          <LocateFixed size={17} />
        </button>
      </div>

      <div
        className={`search-group${isSearchExpanded ? " expanded" : ""}`}
        onClick={() => {
          if (!isSearchExpanded) setIsSearchExpanded(true);
        }}
        onBlur={handleBlur}
        tabIndex={-1} // 允许容器及子代接收 FocusEvent 的 relatedTarget 检测
      >
        <div className="search-icon" title={!isSearchExpanded ? "全局搜索提示词" : undefined}>
          <Search size={17} />
        </div>
        <input
          ref={inputRef}
          type="text"
          placeholder="全局搜索提示词喵..."
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          onKeyDown={handleKeyDown}
          className="search-input"
        />
        {isSearchExpanded && (
          <button
            type="button"
            className="search-clear-btn"
            onClick={(e) => {
              e.stopPropagation(); // 阻止容器点击事件再次触发导致重新 Focus
              handleClearOrCollapse();
            }}
            title={searchQuery ? "清空搜索" : "收起搜索"}
          >
            <X size={11} />
          </button>
        )}

        <div 
          className={`search-dropdown ${isSearchExpanded && searchQuery.trim() ? "open" : ""}`} 
          onMouseDown={(e) => e.preventDefault()}
        >
            {searchResults.length === 0 ? (
              <div className="search-dropdown-empty">没有匹配结果喵...</div>
            ) : (
              <ul className="search-dropdown-list">
                {searchResults.map(({ job, match }) => {
                  const folderName = folderNameMap[job.folderId] || DEFAULT_FOLDER_LABEL;
                  // 提示词没有命中时，明确提示用户是哪一项命中的（反向提示词 / 文件夹名）
                  const fallbackSource = !match.promptIndices
                    ? match.negativePromptIndices
                      ? SEARCH_SOURCE_LABELS.negativePrompt
                      : match.folderIndices
                        ? SEARCH_SOURCE_LABELS.folder
                        : null
                    : null;
                  return (
                    <li
                      key={job.id}
                      className="search-dropdown-item"
                      onClick={() => {
                        onSelectJob?.(job);
                        setIsSearchExpanded(false);
                      }}
                    >
                      <div className="search-dropdown-image">
                        {(() => {
                          const resultUrl = getJobOutputImages(job).at(-1);
                          if (!resultUrl) return <div className="search-dropdown-placeholder" />;
                          return getJobVisualKind(job, resultUrl) === "video" ? (
                            <video src={resultUrl} muted playsInline preload="metadata" aria-label="视频结果" />
                          ) : (
                            <LocalImage src={resultUrl} alt="图片结果" />
                          );
                        })()}
                      </div>
                      <div className="search-dropdown-content">
                        <div className="search-dropdown-prompt" title={job.prompt}>
                          <HighlightedText text={job.prompt} indices={match.promptIndices} />
                        </div>
                        {match.negativePromptIndices ? (
                          <div
                            className="search-dropdown-negative"
                            title={`反向提示词: ${job.negativePrompt}`}
                          >
                            <span className="search-dropdown-negative-label">反向</span>
                            <span className="search-dropdown-negative-text">
                              <HighlightedText
                                text={job.negativePrompt}
                                indices={match.negativePromptIndices}
                              />
                            </span>
                          </div>
                        ) : null}
                        <div className="search-dropdown-meta">
                          {fallbackSource ? (
                            <span className="search-hit-source" title={`命中${fallbackSource}`}>
                              {fallbackSource}
                            </span>
                          ) : null}
                          <span className="search-dropdown-folder" title={`所在文件夹: ${folderName}`}>
                            <Folder size={11} />
                            <span>
                              <HighlightedText text={folderName} indices={match.folderIndices} />
                            </span>
                          </span>
                          <span className="search-dropdown-time">
                            {new Date(job.createdAt).toLocaleString()}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="search-dropdown-copy"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigator.clipboard.writeText(job.prompt);
                          setCopiedId(job.id);
                          setTimeout(() => setCopiedId(null), 2000);
                        }}
                        title="复制提示词"
                      >
                        {copiedId === job.id ? <Check size={14} style={{ color: "var(--green)" }} /> : <Copy size={14} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
      </div>

      <div className="tool-group">
        <details className="toolbar-menu toolbar-organize">
          <summary title="整理画布" aria-label="整理画布"><ListFilter size={17} /><span>整理</span><ChevronDown size={12} /></summary>
          <div className="toolbar-menu-content">
        <span className="toolbar-menu-heading">整理画布</span>
        {children}
        <button type="button" onClick={onSortByTime} title="按生成时间排序">
          <Clock size={17} /><span>按生成时间排序</span>
        </button>
        <button type="button" onClick={onSortByName} title="按提示词排序">
          <RefreshCw size={17} /><span>按提示词排序</span>
        </button>
        {onClearFailedJobs && (
          <button
            type="button"
            className={`toolbar-clear-failed-btn ${(failedJobsCount ?? 0) > 0 ? "has-failed" : ""}`}
            onClick={onClearFailedJobs}
            disabled={(failedJobsCount ?? 0) === 0}
            title={(failedJobsCount ?? 0) > 0 ? `一键清理失败盒子 (共 ${failedJobsCount} 个)` : "暂无生成失败的盒子"}
            aria-label={(failedJobsCount ?? 0) > 0 ? `一键清理失败盒子 (共 ${failedJobsCount} 个)` : "暂无生成失败的盒子"}
          >
            <Trash2 size={17} />
            <span>清理失败任务</span>
            {(failedJobsCount ?? 0) > 0 && (
              <span className="toolbar-badge-count">
                {(failedJobsCount ?? 0) > 99 ? "99+" : failedJobsCount}
              </span>
            )}
          </button>
        )}
          </div>
        </details>

        {onApplyLayout && (
          <div className="layout-menu-wrapper" ref={layoutMenuRef}>
            <button
              type="button"
              className={`toolbar-layout-btn ${layoutMenuOpen ? "is-open" : ""}`}
              onClick={() => setLayoutMenuOpen((v) => !v)}
              title="重置排版与布局模板"
              aria-label="重置排版与布局模板"
              aria-expanded={layoutMenuOpen}
            >
              <LayoutGrid size={17} />
            </button>

            {layoutMenuOpen && (
              <div className="layout-popover-menu" role="dialog" aria-label="排版布局设置">
                <div className="layout-popover-header">
                  <strong>画布排版与重置</strong>
                  <small>一键规范所有盒子间距并对齐</small>
                </div>

                <div className="layout-options-grid">
                  <button
                    type="button"
                    className={`layout-option-card ${layoutDirection === "horizontal" ? "active" : ""}`}
                    onClick={() => {
                      setLayoutDirection("horizontal");
                      window.localStorage.setItem("aidraw-layout-direction", "horizontal");
                    }}
                  >
                    <div className="layout-option-icon">
                      <ArrowRight size={17} />
                    </div>
                    <div className="layout-option-info">
                      <span>从左往右</span>
                      <small>单行横向排版（默认）</small>
                    </div>
                  </button>

                  <button
                    type="button"
                    className={`layout-option-card ${layoutDirection === "vertical" ? "active" : ""}`}
                    onClick={() => {
                      setLayoutDirection("vertical");
                      window.localStorage.setItem("aidraw-layout-direction", "vertical");
                    }}
                  >
                    <div className="layout-option-icon">
                      <ArrowDown size={17} />
                    </div>
                    <div className="layout-option-info">
                      <span>从上往下</span>
                      <small>单列纵向排列</small>
                    </div>
                  </button>

                  <button
                    type="button"
                    className={`layout-option-card ${layoutDirection === "grid" ? "active" : ""}`}
                    onClick={() => {
                      setLayoutDirection("grid");
                      window.localStorage.setItem("aidraw-layout-direction", "grid");
                    }}
                  >
                    <div className="layout-option-icon">
                      <LayoutGrid size={17} />
                    </div>
                    <div className="layout-option-info">
                      <span>蛇形网格</span>
                      <small>S形走位折行（每行固定数量）</small>
                    </div>
                  </button>
                </div>

                {layoutDirection === "grid" && (
                  <div className="layout-grid-config">
                    <div className="layout-grid-config-label">
                      <span>每行展示数量</span>
                      <strong>{gridCols} 个 / 行</strong>
                    </div>
                    <div className="layout-grid-chips">
                      {[2, 3, 4, 5, 6].map((num) => (
                        <button
                          key={num}
                          type="button"
                          className={`layout-chip ${gridCols === num ? "active" : ""}`}
                          onClick={() => {
                            setGridCols(num);
                            window.localStorage.setItem("aidraw-layout-columns", String(num));
                          }}
                        >
                          {num}个
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className="layout-apply-btn"
                  onClick={() => {
                    setLayoutMenuOpen(false);
                    onApplyLayout?.(layoutDirection, gridCols);
                  }}
                >
                  一键重置排版
                </button>
              </div>
            )}
          </div>
        )}

        {showAssetLibrary && (
          <div className="global-asset-wrapper">
            <button
              type="button"
              className={`toolbar-asset-btn ${assetLibraryOpen ? "is-open" : ""}`}
              onClick={() => setAssetLibraryOpen((v) => !v)}
              title="总素材库 (全部素材共通)"
              aria-label="总素材库 (全部素材共通)"
              aria-expanded={assetLibraryOpen}
            >
              <Images size={17} />
              {allUploadedImages.length > 0 && (
                <span className="toolbar-badge-count">
                  {allUploadedImages.length > 99 ? "99+" : allUploadedImages.length}
                </span>
              )}
            </button>

            {assetLibraryOpen && (
              <GlobalAssetLibrary
                isOpen={assetLibraryOpen}
                onClose={() => setAssetLibraryOpen(false)}
                images={allUploadedImages}
                isLoading={Boolean(isAllImagesLoading)}
                onUseImage={(url) => {
                  onUseImage?.(url);
                }}
                onDeleteImage={onDeleteImage || (async () => {})}
                onUploadImage={onUploadImage}
              />
            )}
          </div>
        )}

        <details className="toolbar-menu toolbar-more">
          <summary title="更多工具" aria-label="更多工具"><MoreHorizontal size={18} /></summary>
          <div className="toolbar-menu-content">
        <span className="toolbar-menu-heading">工作台偏好</span>
        <button type="button" onClick={onTogglePet} title={petEnabled ? "关闭 Mugi 桌宠" : "开启 Mugi 桌宠"} aria-label="Mugi 桌宠">
          <Cat size={17} className={petEnabled ? "text-[var(--green)]" : ""} /><span>{petEnabled ? "关闭桌宠" : "开启桌宠"}</span>
        </button>
        <button type="button" onClick={onToggleTheme} title="切换暗黑模式">
          {darkMode ? <Sun size={17} /> : <Moon size={17} />}<span>{darkMode ? "浅色外观" : "深色外观"}</span>
        </button>
        {onOpenAnnouncement && (
          <button
            type="button"
            onClick={onOpenAnnouncement}
            title={
              unreadAnnouncementsCount && unreadAnnouncementsCount > 0
                ? `更新日志（${unreadAnnouncementsCount} 条未读）`
                : "更新日志"
            }
            className="relative"
            aria-label="更新日志"
          >
            <Megaphone size={17} />
            <span>更新日志</span>
            {unreadAnnouncementsCount && unreadAnnouncementsCount > 0 ? (
              <span className="announcement-badge-count">
                {unreadAnnouncementsCount > 9 ? "9+" : unreadAnnouncementsCount}
              </span>
            ) : null}
          </button>
        )}
        <button type="button" onClick={onOpenGuide} title="新手指引">
          <CircleHelp size={17} /><span>使用指南</span>
        </button>
        <button
          type="button"
          onClick={onOpenPersonalization}
          title="个性化设置"
          aria-label="个性化设置"
        >
          <SlidersHorizontal size={17} /><span>个性化设置</span>
        </button>
        <button
          type="button"
          onClick={() => window.open("https://github.com/harrithy/AIDraw", "_blank", "noopener,noreferrer")}
          title="访问 GitHub 仓库"
          aria-label="访问 GitHub 仓库"
        >
          <Github size={17} /><span>GitHub 仓库</span>
        </button>
          </div>
        </details>
        {/* 全局图片数量常驻工具栏，收起侧栏或隐藏队列统计时仍可查看。 */}
        <div
          className="toolbar-image-count"
          aria-label={`全部文件夹共生成 ${generatedImageCount.toLocaleString("zh-CN")} 张图片`}
          title={`全部文件夹当前保留 ${generatedImageCount.toLocaleString("zh-CN")} 张生成图片，包含重绘历史；不含参考图、视频和其他结果。`}
        >
          <Image size={16} strokeWidth={1.7} aria-hidden="true" />
          <strong>{generatedImageCount.toLocaleString("zh-CN")}</strong>
        </div>
        {onOpenAgent ? <button type="button" id="canvas-agent-toggle" className="toolbar-settings canvas-agent-toggle" onClick={onOpenAgent}
          title={agentOpen ? "收起画布创作助手" : "打开画布创作助手"} aria-label="画布创作助手"
          aria-expanded={agentOpen} aria-controls="canvas-agent-panel" data-tour="canvas-agent">
          <WandSparkles size={17} aria-hidden="true" /><span>创作助手</span>
        </button> : null}
        <button type="button" className="toolbar-settings" onClick={onOpenApiSettings} title="接口设置" data-tour="api-settings">
          <Settings size={16} /><span>接口设置</span>
        </button>
      </div>

      {copiedId && createPortal(
        <div className="copy-toast">
          <Check size={16} style={{ color: "var(--green)" }} />
          <span>已复制提示词喵！</span>
        </div>,
        document.body
      )}
    </div>
  );
}

