import { ChevronLeft, ChevronRight, ImagePlus } from "lucide-react";
import { FormEvent, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { api } from "./api";
import { WorkflowCanvas } from "./components/canvas/WorkflowCanvas";
import { CanvasToolbar } from "./components/layout/CanvasToolbar";
import { FolderTransferControls } from "./components/layout/FolderTransferControls";
import { LeftSidebar } from "./components/layout/LeftSidebar";
import type { RegenerateEdits } from "./components/modals/RegenerateEditDialog";
import { getUnreadReleasesCount } from "./lib/changelog";
import { CreateJobPanel } from "./components/panels/CreateJobPanel";
import { UploadedImageLibrary } from "./components/panels/UploadedImageLibrary";
import { Metric } from "./components/ui/Metric";
import { MugiPet } from "./components/ui/MugiPet";
import { Button } from "./components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "./components/ui/dialog";
import { Message } from "./components/ui/message";
import { useAppAnimations } from "./hooks/useAppAnimations";
import { useCanvasInteractions } from "./hooks/useCanvasInteractions";
import { useUiPreferences } from "./hooks/useUiPreferences";
import { usePageImageDrop, type ImageDropTarget } from "./hooks/usePageImageDrop";
import { BOARD_PADDING, calculateLayoutPositions, getPositionedJobs, type LayoutDirection, type PositionedJob } from "./lib/canvas";
import type { CanvasImageSelection } from "./lib/canvasAgent";
import { areJobSnapshotsEqual, getLatestOutputTime, isSameProviderSettings, isSameQueue } from "./lib/appSnapshots";
import { getJobOutputImages } from "./lib/jobImages";
import { getGeneratedImageStats } from "./lib/generatedImageStats";
import type { ImageHostSettings } from "./lib/imageHostConfig";
import type {
  CreateJobPayload,
  DrawFolder,
  DrawJob,
  ImageProviderSettings,
  QueueStats,
  UploadedImage,
  UpdateImageProviderSettingsPayload
} from "./types";

const ApiSettingsDialog = lazy(() =>
  import("./components/modals/ApiSettingsDialog").then((module) => ({ default: module.ApiSettingsDialog }))
);
const CanvasAgentPanel = lazy(() =>
  import("./components/panels/CanvasAgentPanel").then((module) => ({ default: module.CanvasAgentPanel }))
);
const ImagePreview = lazy(() =>
  import("./components/modals/ImagePreview").then((module) => ({ default: module.ImagePreview }))
);
const OnboardingGuide = lazy(() =>
  import("./components/modals/OnboardingGuide").then((module) => ({ default: module.OnboardingGuide }))
);
const RegenerateEditDialog = lazy(() =>
  import("./components/modals/RegenerateEditDialog").then((module) => ({ default: module.RegenerateEditDialog }))
);
const ReleaseNotesDialog = lazy(() =>
  import("./components/modals/ReleaseNotesDialog").then((module) => ({ default: module.ReleaseNotesDialog }))
);
const PersonalizationDrawer = lazy(() =>
  import("./components/panels/PersonalizationDrawer").then((module) => ({ default: module.PersonalizationDrawer }))
);

const emptyQueue: QueueStats = {
  maxConcurrent: 30,
  running: 0,
  pending: 0
};

const emptyProviderSettings: ImageProviderSettings = {
  baseUrl: "https://duomiapi.com",
  model: "gpt-image-2",
  hasApiKey: false,
  apiKeyMasked: "",
  savedApiKeysMasked: [],
  providerId: "duomi",
  savedApiKeyProviderIds: [],
  activeApiKeyIndex: -1
};

const ONBOARDING_STORAGE_KEY = "aidraw-onboarding-v1";

/**
 * 应用根组件
 *
 * 管理应用的全局状态：
 * - 文件夹 CRUD（创建/重命名/删除/选择）
 * - 任务列表的加载、定时轮询
 * - 任务创建、重试、排序、拖拽
 * - 画布交互（缩放/平移/卡片拖拽）
 * - API 配置管理
 * - 深色模式切换
 * - 新手引导流程
 *
 * 子组件通过 props 接收数据和回调，保持单向数据流
 */
function App() {
  const appRef = useRef<HTMLElement | null>(null);
  const reportPreferenceSaveError = useCallback((error: unknown) => {
    Message.error(error instanceof Error ? error.message : "个性化设置保存失败");
  }, []);
  const {
    preferences,
    updatePreferences,
    applyPreset: applyUiPreferencesPreset,
    resetLayout: resetUiPreferencesLayout,
    beginPreview,
    commitPreview,
    cancelPreview
  } = useUiPreferences(reportPreferenceSaveError);
  const darkMode = preferences.appearance.theme === "dark";
  const animeMode = preferences.appearance.theme === "anime";
  const petEnabled = preferences.appearance.petEnabled;
  const [isNarrowViewport, setIsNarrowViewport] = useState(() =>
    window.matchMedia?.("(max-width: 720px)").matches ?? false
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [folders, setFolders] = useState<DrawFolder[]>([]);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [agentDock, setAgentDock] = useState<{ folderId: string; open: boolean; image: CanvasImageSelection | null } | null>(null);
  const activeFolderIdRef = useRef<string | null>(activeFolderId);
  activeFolderIdRef.current = activeFolderId;
  const selectActiveFolder = useCallback((folderId: string | null) => {
    if (folderId !== activeFolderIdRef.current) setAgentDock(null);
    activeFolderIdRef.current = folderId;
    setActiveFolderId(folderId);
  }, []);
  const toggleAgentPanel = useCallback(() => {
    const folderId = activeFolderIdRef.current;
    if (!folderId) return;
    setAgentDock((current) => current?.folderId === folderId
      ? { ...current, open: !current.open }
      : { folderId, open: true, image: null });
  }, []);
  const collapseAgentPanel = useCallback(() => {
    setAgentDock((current) => current && { ...current, open: false });
    document.getElementById("canvas-agent-toggle")?.focus({ preventScroll: true });
  }, []);
  const selectAgentImage = useCallback((image: CanvasImageSelection | null) => {
    const folderId = activeFolderIdRef.current;
    if (!folderId) return;
    setAgentDock({ folderId, open: true, image: image ? { jobId: image.jobId, url: image.url } : null });
  }, []);
  const continueWithImage = useCallback((job: DrawJob, url: string) => {
    if (job.folderId !== activeFolderIdRef.current) return;
    setPreviewJob(null);
    selectAgentImage({ jobId: job.id, url: url.trim() });
  }, [selectAgentImage]);
  const [jobs, setJobs] = useState<DrawJob[]>([]);
  const [uploadedImages, setUploadedImages] = useState<UploadedImage[]>([]);
  const [isImageLibraryLoading, setIsImageLibraryLoading] = useState(false);
  const [allUploadedImages, setAllUploadedImages] = useState<UploadedImage[]>([]);
  const [isAllImageLibraryLoading, setIsAllImageLibraryLoading] = useState(false);
  const [allJobs, setAllJobs] = useState<DrawJob[]>([]);
  // 跨文件夹搜索定位时，记录待定位的任务及其所属文件夹；文件夹被手动切换时据此丢弃残留定位。
  const [pendingFocusJob, setPendingFocusJob] = useState<{ jobId: string; folderId: string } | null>(null);
  const [queue, setQueue] = useState<QueueStats>(emptyQueue);
  const [providerSettings, setProviderSettings] = useState<ImageProviderSettings>(emptyProviderSettings);
  const [folderName, setFolderName] = useState("");
  const [notice, setNotice] = useState("准备就绪");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [previewJob, setPreviewJob] = useState<DrawJob | null>(null);
  const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
  const [personalizationOpen, setPersonalizationOpen] = useState(false);
  // 新手引导：检查 localStorage，已完成则跳过
  const [onboardingOpen, setOnboardingOpen] = useState(() => window.localStorage.getItem(ONBOARDING_STORAGE_KEY) !== "done");
  // 版本更新公告：自动检查未读数量并在部署更新后自动弹窗提醒
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [unreadAnnouncementsCount, setUnreadAnnouncementsCount] = useState(() => getUnreadReleasesCount());
  // 新手引导期间临时展开左栏，但不覆盖用户保存的布局偏好。
  const leftOpen = onboardingOpen || (isNarrowViewport ? mobileSidebarOpen : preferences.page.sidebarOpen);
  const [imageToUse, setImageToUse] = useState<string | null>(null);
  const togglePet = useCallback(() => {
    updatePreferences((current) => ({
      ...current,
      appearance: {
        ...current.appearance,
        petEnabled: !current.appearance.petEnabled
      }
    }), false);
  }, [updatePreferences]);
  // 个性化设置弹窗的预览会话：打开时进入预览，应用时提交保存，取消/关闭时回退。
  const handlePersonalizationOpenChange = useCallback((open: boolean) => {
    if (open) beginPreview();
    else cancelPreview();
    setPersonalizationOpen(open);
  }, [beginPreview, cancelPreview]);
  const openPersonalization = useCallback(() => {
    beginPreview();
    setPersonalizationOpen(true);
  }, [beginPreview]);
  const commitPersonalization = useCallback(() => {
    if (!commitPreview()) return false;
    setPersonalizationOpen(false);
    return true;
  }, [commitPreview]);
  const cancelPersonalization = useCallback(() => {
    cancelPreview();
    setPersonalizationOpen(false);
  }, [cancelPreview]);
  const [editingRetryJob, setEditingRetryJob] = useState<DrawJob | null>(null);
  const composerImageDropRef = useRef<ImageDropTarget | null>(null);
  const editorImageDropRef = useRef<ImageDropTarget | null>(null);
  const isPageImageDragging = usePageImageDrop((transfer) => {
    const target = editingRetryJob ? editorImageDropRef.current : composerImageDropRef.current;
    if (!target) {
      Message.error(editingRetryJob ? "编辑器正在打开，请稍后再拖入图片" : "请先创建或选择一个文件夹");
      return;
    }
    target.addDroppedImages(transfer);
  });
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showClearFailedConfirm, setShowClearFailedConfirm] = useState(false);
  const [isClearingFailed, setIsClearingFailed] = useState(false);
  const loadedModalsRef = useRef({
    apiSettings: false,
    imagePreview: false,
    onboarding: false,
    regenerate: false,
    releaseNotes: false,
    personalization: false
  });
  if (apiSettingsOpen) loadedModalsRef.current.apiSettings = true;
  if (previewJob) loadedModalsRef.current.imagePreview = true;
  if (onboardingOpen) loadedModalsRef.current.onboarding = true;
  if (editingRetryJob) loadedModalsRef.current.regenerate = true;
  if (announcementOpen) loadedModalsRef.current.releaseNotes = true;
  if (personalizationOpen) loadedModalsRef.current.personalization = true;

  useEffect(() => {
    if (!window.matchMedia) return;
    const mediaQuery = window.matchMedia("(max-width: 720px)");
    const handleChange = (event: MediaQueryListEvent) => setIsNarrowViewport(event.matches);
    setIsNarrowViewport(mediaQuery.matches);
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  // 页面加载或新手引导结束后，若存在未读版本更新，自动弹出更新公告
  useEffect(() => {
    if (!onboardingOpen && unreadAnnouncementsCount > 0) {
      const timer = window.setTimeout(() => {
        setAnnouncementOpen(true);
      }, 400);
      return () => window.clearTimeout(timer);
    }
  }, [onboardingOpen]);

  const activeFolder = folders.find((folder) => folder.id === activeFolderId) ?? null;
  const agentOpen = Boolean(activeFolder && agentDock?.folderId === activeFolder.id && agentDock.open);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const activeFolderRef = useRef(activeFolder);
  activeFolderRef.current = activeFolder;

  const completedJobs = jobs.filter((job) => job.status === "completed").length;
  const inFlightJobs = jobs.filter((job) => job.status === "pending" || job.status === "running").length;
  const failedJobsCount = useMemo(() => jobs.filter((job) => job.status === "failed").length, [jobs]);
  const generatedImageStats = useMemo(() => getGeneratedImageStats(folders, allJobs), [folders, allJobs]);

  const {
    canvasDrag,
    cardDrag,
    focusCanvasOnJob,
    lockedCardPositionRef,
    moveCanvasDrag,
    resetCanvas,
    startCanvasDrag,
    stopCanvasDrag,
    wheelCanvas,
    zoomCanvas
  } = useCanvasInteractions({
    activeFolder,
    jobs,
    setFolders,
    setJobs,
    setNotice
  });

  const positionedJobs = useMemo<PositionedJob[]>(
    () => getPositionedJobs(jobs),
    [jobs]
  );

  /** 当前文件夹中最近完成、且确实包含图片或视频结果的任务卡片。 */
  const latestOutputJob = useMemo(
    () =>
      positionedJobs.reduce<PositionedJob | null>((latest, current) => {
        if (
          current.job.folderId !== activeFolderId ||
          getJobOutputImages(current.job).length === 0
        ) {
          return latest;
        }
        if (!latest) return current;
        return getLatestOutputTime(current.job) >= getLatestOutputTime(latest.job) ? current : latest;
      }, null),
    [activeFolderId, positionedJobs]
  );

  const boardSize = useMemo(() => {
    const maxX = Math.max(...positionedJobs.map((item) => item.x + item.cardSize.cardWidth), 960);
    const maxY = Math.max(...positionedJobs.map((item) => item.y + item.cardSize.cardHeight), 720);
    return {
      width: maxX + BOARD_PADDING,
      height: maxY + BOARD_PADDING
    };
  }, [positionedJobs]);
  const jobAnimationKey = useMemo(
    () => jobs.map((job) => `${job.id}:${job.status}:${job.outputImageUrl ?? ""}:${job.outputAssets?.length ?? 0}:${job.outputText ?? ""}`).join("|"),
    [jobs]
  );

  useAppAnimations({
    appRef,
    jobs,
    jobAnimationKey,
    leftOpen,
    notice
  });

  const loadFolders = useCallback(async () => {
    const nextFolders = await api.listFolders();
    setFolders(nextFolders);
    const currentFolderId = activeFolderIdRef.current;
    const nextActiveFolderId = currentFolderId && nextFolders.some((folder) => folder.id === currentFolderId)
      ? currentFolderId
      : nextFolders[0]?.id ?? null;
    if (nextActiveFolderId !== currentFolderId) selectActiveFolder(nextActiveFolderId);
    return nextFolders;
  }, [selectActiveFolder]);

  /**
   * 加载指定文件夹内的所有绘图任务。
   * 包含防锁冲突处理：如果在拖拽任务卡片期间，轮询到了新数据，则不更新 React 状态，避免卡片抖动和位置冲突。
   */
  const loadJobs = useCallback(async (folderId: string) => {
    const nextJobs = await api.listJobs(folderId);

    // 文件夹切换后忽略旧请求的迟到响应，避免把 A 文件夹任务写进 B 文件夹界面。
    if (activeFolderIdRef.current !== folderId) return;

    // 拖拽期间卡片由 DOM translate 临时移动。此时替换 jobs 会让 React 的 left/top
    // 与 translate 同时包含拖拽位移，造成长按超过轮询周期后位置被重复计算。
    if (lockedCardPositionRef.current) return;

    setJobs((current) => (areJobSnapshotsEqual(current, nextJobs) ? current : nextJobs));
  }, []);

  /**
   * 加载当前文件夹下用户已上传的参考图列表。
   */
  const loadUploadedImages = useCallback(async (folderId: string) => {
    const nextImages = await api.listUploadedImages(folderId);
    if (activeFolderIdRef.current !== folderId) return;
    setUploadedImages(nextImages);
  }, []);

  /**
   * 加载所有已上传素材列表（跨文件夹共通）。
   */
  const loadAllUploadedImages = useCallback(async () => {
    try {
      setIsAllImageLibraryLoading(true);
      const allImages = await api.listAllUploadedImages();
      setAllUploadedImages(allImages);
    } catch (error) {
      console.error("加载全局素材失败:", error);
    } finally {
      setIsAllImageLibraryLoading(false);
    }
  }, []);

  /**
   * 加载所有文件夹下的任务，供全局搜索与生成图片统计共用。
   */
  const loadAllJobs = useCallback(async () => {
    try {
      const all = await api.listAllJobs();
      setAllJobs(all);
    } catch (error) {
      console.error("加载全局任务失败:", error);
    }
  }, []);

  /**
   * 轮询或刷新当前系统的后台队列并发状况，以及当前的 API 提供商配置信息。
   */
  const loadQueue = useCallback(async () => {
    const health = await api.health();
    setQueue((current) => (isSameQueue(current, health.queue) ? current : health.queue));
    setProviderSettings((current) => {
      const next: ImageProviderSettings = {
        baseUrl: health.imageProvider.baseUrl,
        model: health.imageProvider.model,
        hasApiKey: health.imageProvider.hasApiKey,
        apiKeyMasked: health.imageProvider.apiKeyMasked,
        savedApiKeysMasked: health.imageProvider.savedApiKeysMasked,
        providerId: health.imageProvider.providerId,
        savedApiKeyProviderIds: health.imageProvider.savedApiKeyProviderIds,
        activeApiKeyIndex: health.imageProvider.activeApiKeyIndex,
        customProviders: health.imageProvider.customProviders,
        activeCustomProviderId: health.imageProvider.activeCustomProviderId
      };
      return isSameProviderSettings(current, next) ? current : next;
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const previousOffset = root.style.getPropertyValue("--ui-font-size-offset");
    const previousPriority = root.style.getPropertyPriority("--ui-font-size-offset");
    root.classList.toggle("dark", darkMode);
    root.classList.toggle("anime-theme", animeMode);
    // 写入根节点，让 Portal 中的公告、预览和个性化抽屉同步采用字号。
    root.style.setProperty("--ui-font-size-offset", `${preferences.appearance.fontSizeOffset}px`);
    return () => {
      if (previousOffset) root.style.setProperty("--ui-font-size-offset", previousOffset, previousPriority);
      else root.style.removeProperty("--ui-font-size-offset");
    };
  }, [animeMode, darkMode, preferences.appearance.fontSizeOffset]);

  useEffect(() => {
    setPreviewJob((current) => {
      if (!current) return current;
      const latestJob = jobs.find((job) => job.id === current.id);
      return latestJob && latestJob.updatedAt !== current.updatedAt ? latestJob : current;
    });
  }, [jobs]);

  useEffect(() => {
    void (async () => {
      try {
        setIsLoading(true);
        await Promise.all([loadFolders(), loadQueue(), loadAllUploadedImages(), loadAllJobs()]);
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "加载失败");
      } finally {
        setIsLoading(false);
      }
    })();
  }, [loadAllJobs, loadAllUploadedImages, loadFolders, loadQueue]);

  useEffect(() => {
    if (!activeFolderId) {
      lockedCardPositionRef.current = null;
      setJobs([]);
      setUploadedImages([]);
      setIsImageLibraryLoading(false);
      return;
    }

    lockedCardPositionRef.current = null;
    setUploadedImages([]);
    setIsImageLibraryLoading(true);
    let cancelled = false;
    void Promise.all([loadJobs(activeFolderId), loadUploadedImages(activeFolderId)])
      .catch((error) => {
        if (!cancelled && activeFolderIdRef.current === activeFolderId) {
          setNotice(error instanceof Error ? error.message : "文件夹数据加载失败");
        }
      })
      .finally(() => {
        if (!cancelled && activeFolderIdRef.current === activeFolderId) {
          setIsImageLibraryLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeFolderId, loadJobs, loadUploadedImages]);

  // 状态事件负责实时刷新；每 10 秒轮询一次作为跨标签页/浏览器休眠后的兜底。
  useEffect(() => {
    if (!activeFolderId) return;

    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      void Promise.all([loadJobs(activeFolderId), loadQueue(), loadAllJobs()]).catch((error) => {
        if (activeFolderIdRef.current === activeFolderId) {
          setNotice(error instanceof Error ? error.message : "状态同步失败");
        }
      });
    };
    const timer = window.setInterval(refresh, 10_000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [activeFolderId, loadAllJobs, loadJobs, loadQueue]);

  // 监听跨标签页状态变更，即时刷新本地界面
  useEffect(() => {
    const handleStateUpdate = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      void (async () => {
        try {
          const changedFolderIds: string[] = Array.isArray(detail?.folderIds)
            ? detail.folderIds
            : typeof detail?.folderId === "string"
              ? [detail.folderId]
              : [""];
          const globallyChanged = changedFolderIds.includes("");

          if (globallyChanged) await loadFolders();
          if (
            activeFolderId &&
            (globallyChanged || changedFolderIds.includes(activeFolderId))
          ) {
            await Promise.all([loadJobs(activeFolderId), loadUploadedImages(activeFolderId)]);
          }
          await Promise.all([loadQueue(), loadAllUploadedImages(), loadAllJobs()]);
        } catch (error) {
          setNotice(error instanceof Error ? error.message : "状态同步失败");
        }
      })();
    };

    window.addEventListener("aidraw-state-update", handleStateUpdate);
    return () => window.removeEventListener("aidraw-state-update", handleStateUpdate);
  }, [activeFolderId, loadAllJobs, loadAllUploadedImages, loadFolders, loadJobs, loadQueue, loadUploadedImages]);

  /**
   * 创建文件夹并自动选中
   */
  const createFolder = async (event: FormEvent) => {
    event.preventDefault();
    const name = folderName.trim();
    if (!name) return;

    try {
      const folder = await api.createFolder(name);
      setFolders((current) => [folder, ...current]);
      selectActiveFolder(folder.id);
      setFolderName("");
      setNotice(`已创建文件夹：${folder.name}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "创建文件夹失败");
    }
  };

  /**
   * 重命名文件夹
   * @param folderId - 文件夹 ID
   * @param newName - 新名称
   */
  const renameFolder = async (folderId: string, newName: string) => {
    try {
      const updated = await api.updateFolder(folderId, { name: newName });
      setFolders((current) => current.map((f) => (f.id === folderId ? updated : f)));
      setNotice(`已重命名文件夹：${updated.name}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "重命名失败");
    }
  };

  /**
   * 删除文件夹（如果当前正选中该文件夹则清空选中）
   * @param folderId - 文件夹 ID
   */
  const deleteFolder = async (folderId: string) => {
    try {
      await api.deleteFolder(folderId);
      setFolders((current) => current.filter((f) => f.id !== folderId));
      if (activeFolderId === folderId) {
        selectActiveFolder(null);
      }
      setNotice("文件夹已删除");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "删除失败");
    }
  };

  /**
   * 排序任务 — 按时间或按提示词（中文拼音排序）
   * @param mode - "time" 按创建时间，"name" 按提示词
   */
  const sortJobs = async (mode: "time" | "name") => {
    if (!activeFolder) return;
    const folderId = activeFolder.id;
    const ordered = [...jobs].sort((a, b) => {
      if (mode === "time") return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      return a.prompt.localeCompare(b.prompt, "zh-CN");
    });
    await persistOrder(ordered);
    if (activeFolderIdRef.current === folderId) {
      setNotice(mode === "time" ? "已按生成时间排序" : "已按提示词排序");
    }
  };

  /** 将画布定位到当前文件夹最近生成出结果的图片或视频盒子。 */
  const jumpToLatestOutput = () => {
    if (!latestOutputJob) {
      setNotice("当前文件夹还没有已生成的图片或视频");
      return;
    }
    focusCanvasOnJob(latestOutputJob);
    setNotice("已跳转到最新生成盒子");
  };

  /**
   * 全局搜索结果点击：如果是当前文件夹直接居中定位，如果是其它文件夹则切换过去并定位。
   */
  const handleSelectSearchJob = useCallback((job: DrawJob) => {
    if (job.folderId === activeFolderId) {
      const target = positionedJobs.find((item) => item.job.id === job.id);
      if (target) {
        focusCanvasOnJob(target);
        setNotice(`已定位到任务：${job.prompt.slice(0, 20)}...`);
      }
    } else {
      setPendingFocusJob({ jobId: job.id, folderId: job.folderId });
      selectActiveFolder(job.folderId);
    }
  }, [activeFolderId, positionedJobs, focusCanvasOnJob, selectActiveFolder]);

  // 跨文件夹搜索定位处理：切换文件夹后，待目标文件夹的卡片布局计算完成，自动平移居中定位。
  // 若期间用户又手动切到了别的文件夹，则直接丢弃本次待定位，避免稍后返回时画布意外平移。
  useEffect(() => {
    if (!pendingFocusJob) return;
    if (pendingFocusJob.folderId !== activeFolderId) {
      setPendingFocusJob(null);
      return;
    }
    const target = positionedJobs.find((item) => item.job.id === pendingFocusJob.jobId);
    if (target) {
      const timer = window.setTimeout(() => {
        focusCanvasOnJob(target);
        setNotice(`已切换文件夹并定位到任务：${target.job.prompt.slice(0, 20)}...`);
        setPendingFocusJob(null);
      }, 100);
      return () => window.clearTimeout(timer);
    }
  }, [positionedJobs, pendingFocusJob, activeFolderId, focusCanvasOnJob]);

  /**
   * 持久化任务顺序到服务器
   * 乐观更新本地 state -> 发请求保存 -> 失败时回滚
   * @param orderedJobs - 按新顺序排列的任务列表
   */
  const persistOrder = useCallback(async (orderedJobs: DrawJob[]) => {
    const currentFolder = activeFolderRef.current;
    if (!currentFolder) return;
    const folderId = currentFolder.id;
    setJobs(orderedJobs.map((job, index) => ({ ...job, orderIndex: index })));
    try {
      const nextJobs = await api.reorderJobs(
        folderId,
        orderedJobs.map((job) => job.id)
      );
      if (activeFolderIdRef.current === folderId) setJobs(nextJobs);
    } catch (error) {
      if (activeFolderIdRef.current === folderId) {
        setNotice(error instanceof Error ? error.message : "排序保存失败");
        void loadJobs(folderId);
      }
    }
  }, [loadJobs]);

  /**
   * 上下移动任务（改变 orderIndex）
   * @param jobId - 任务 ID
   * @param direction - -1 上移，1 下移
   */
  const moveJob = useCallback(async (jobId: string, direction: -1 | 1) => {
    const currentJobs = jobsRef.current;
    const index = currentJobs.findIndex((job) => job.id === jobId);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= currentJobs.length) return;

    const ordered = [...currentJobs];
    const [job] = ordered.splice(index, 1);
    ordered.splice(nextIndex, 0, job);
    await persistOrder(ordered);
  }, [persistOrder]);

  /**
   * 删除指定的任务盒子
   * @param jobId - 任务 ID
   */
  const deleteJob = useCallback(async (jobId: string) => {
    try {
      await api.deleteJob(jobId);
      setJobs((current) => current.filter((j) => j.id !== jobId));
      setPreviewJob((current) => (current?.id === jobId ? null : current));
      setNotice("盒子已删除");
      // 同标签页的状态广播只刷新当前文件夹，这里主动同步全局列表，避免搜索结果仍指向已删除的盒子。
      void loadAllJobs();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "删除盒子失败");
    }
  }, [loadAllJobs]);

  /**
   * 提交绘图任务
   * 创建任务后自动刷新队列状态
   * @param payload - 任务创建参数
   */
  const submitJobs = useCallback(async (payload: CreateJobPayload) => {
    const currentFolder = activeFolderRef.current;
    if (!currentFolder) return;
    const folderId = currentFolder.id;
    try {
      setIsSubmitting(true);
      const created = await api.createJobs(folderId, payload);
      if (activeFolderIdRef.current === folderId) {
        setJobs((current) => [...current, ...created].sort((a, b) => a.orderIndex - b.orderIndex));
        setNotice(`已加入 ${created.length} 个绘图任务`);
      }
      await loadQueue();
    } catch (error) {
      if (activeFolderIdRef.current === folderId) {
        setNotice(error instanceof Error ? error.message : "任务创建失败");
      }
    } finally {
      setIsSubmitting(false);
    }
  }, [loadQueue]);

  /**
   * 上传本地参考图片到图床并记录（若无激活文件夹，则保存到首个文件夹）。
   * @param file - 本地图片文件
   */
  const uploadImage = async (file: File, settings?: ImageHostSettings) => {
    const targetFolderId = activeFolderId || folders[0]?.id;
    if (!targetFolderId) throw new Error("请先创建或选择一个文件夹");
    const uploaded = await api.uploadImage(targetFolderId, file, settings);
    if (activeFolderId && targetFolderId === activeFolderId) {
      setUploadedImages((current) => [uploaded, ...current.filter((image) => image.id !== uploaded.id)]);
    }
    setAllUploadedImages((current) => [uploaded, ...current.filter((image) => image.id !== uploaded.id)]);
    return uploaded;
  };

  /** 将任务的最新图片或视频上传到图床，并同步到素材库。 */
  const uploadLatestJobMedia = useCallback(async (jobId: string, settings?: ImageHostSettings) => {
    const folderId = jobsRef.current.find((job) => job.id === jobId)?.folderId;
    try {
      const uploaded = await api.uploadLatestJobMedia(jobId, settings);
      if (folderId && activeFolderIdRef.current === folderId) {
        setUploadedImages((current) => [uploaded, ...current.filter((image) => image.id !== uploaded.id)]);
      }
      setAllUploadedImages((current) => [uploaded, ...current.filter((image) => image.id !== uploaded.id)]);
      setNotice("最新结果已上传到图床和素材库");
    } catch (error) {
      if (!folderId || activeFolderIdRef.current === folderId) {
        setNotice(error instanceof Error ? error.message : "上传媒体失败");
      }
      throw error;
    }
  }, []);

  /**
   * 从素材库中移除指定记录。
   * @param imageId - 素材 ID
   */
  const deleteUploadedImage = async (imageId: string) => {
    try {
      await api.deleteUploadedImage(imageId);
      setUploadedImages((current) => current.filter((image) => image.id !== imageId));
      setAllUploadedImages((current) => current.filter((image) => image.id !== imageId));
      setNotice("已从素材列表移除");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "素材移除失败");
      throw error;
    }
  };

  /**
   * 在新建任务时，使用图片库中的指定图片作为垫图参考图。
   * @param url - 图片公网 URL
   */
  const useUploadedImage = (url: string) => {
    setImageToUse(url);
    setNotice("已添加到参考图片");
  };

  /**
   * 一键清理当前文件夹所有生成失败的任务盒子
   */
  const clearFailedJobs = async () => {
    if (!activeFolderId || failedJobsCount === 0) return;
    const folderId = activeFolderId;
    try {
      setIsClearingFailed(true);
      const count = await api.deleteFailedJobs(folderId);
      if (activeFolderIdRef.current !== folderId) return;
      setJobs((current) => current.filter((j) => j.status !== "failed"));
      setPreviewJob((current) => (current?.status === "failed" ? null : current));
      setEditingRetryJob((current) => (current?.status === "failed" ? null : current));
      setShowClearFailedConfirm(false);
      setNotice(`已清理 ${count} 个生成失败的盒子`);
      Message.success(`已清理 ${count} 个生成失败的盒子喵！`);
      void loadAllJobs();
    } catch (error) {
      if (activeFolderIdRef.current === folderId) {
        setNotice(error instanceof Error ? error.message : "清理失败盒子出错");
        Message.error(error instanceof Error ? error.message : "清理失败盒子出错");
      }
    } finally {
      setIsClearingFailed(false);
    }
  };

  /**
   * 按指定模板重新排列并重置当前文件夹中的所有盒子坐标
   * @param direction - 排版方向：horizontal | vertical | grid
   * @param gridColumns - 每行数量（针对 grid 模式）
   */
  const applyLayout = async (direction: LayoutDirection, gridColumns: number) => {
    if (!activeFolderId || jobs.length === 0) return;
    const folderId = activeFolderId;

    try {
      const positions = calculateLayoutPositions(jobs, {
        direction,
        gridColumns,
        gapX: 320,
        gapY: 240,
        startX: 318,
        startY: 150
      });

      const updatedJobs = await api.batchUpdateJobPositions(folderId, positions);
      if (activeFolderIdRef.current !== folderId) return;
      setJobs(updatedJobs);
      resetCanvas();

      const templateNameMap: Record<LayoutDirection, string> = {
        horizontal: "从左往右",
        vertical: "从上往下",
        grid: `蛇形网格（每行 ${gridColumns} 个）`
      };

      const name = templateNameMap[direction] || "指定模板";
      setNotice(`已按【${name}】重置画布排版`);
      Message.success(`已按【${name}】重置画布排版喵！`);
    } catch (error) {
      if (activeFolderIdRef.current === folderId) {
        setNotice(error instanceof Error ? error.message : "重置排版失败");
        Message.error(error instanceof Error ? error.message : "重置排版失败");
      }
    }
  };

  /**
   * 重试绘图 — 将失败/已完成任务重新加入队列
   * @param jobId - 任务 ID
   */
  const retryDrawing = useCallback(async (jobId: string) => {
    const folderId = jobsRef.current.find((job) => job.id === jobId)?.folderId;
    if (!folderId) return;
    try {
      const retried = await api.retryJob(jobId);
      if (activeFolderIdRef.current === folderId) {
        setJobs((current) => current.map((job) => (job.id === retried.id ? retried : job)));
        setNotice("已重新加入绘制队列");
      }
      await loadQueue();
    } catch (error) {
      if (activeFolderIdRef.current === folderId) {
        setNotice(error instanceof Error ? error.message : "重新绘制失败");
      }
    }
  }, [loadQueue]);

  /**
   * 编辑参数后重绘 — 用编辑弹窗返回的新参数就地更新任务并重新入队
   * @param jobId - 任务 ID
   * @param edits - 编辑后的绘图参数
   */
  const confirmRegenerate = useCallback(async (jobId: string, edits: RegenerateEdits) => {
    const folderId = jobsRef.current.find((job) => job.id === jobId)?.folderId;
    if (!folderId) return;
    try {
      setIsRegenerating(true);
      const updated = await api.regenerateJobWithEdits(jobId, edits);
      if (activeFolderIdRef.current === folderId) {
        setJobs((current) => current.map((job) => (job.id === updated.id ? updated : job)));
        setEditingRetryJob(null);
        setNotice("已用新参数重新加入绘制队列");
      }
      await loadQueue();
    } catch (error) {
      if (activeFolderIdRef.current === folderId) {
        setNotice(error instanceof Error ? error.message : "重新绘制失败");
      }
    } finally {
      setIsRegenerating(false);
    }
  }, [loadQueue]);

  /**
   * 保存 API 设置（Base URL / Model / API Key）
   * 保存成功后刷新队列状态以切换真实 API / Mock 模式
   * @param payload - API 配置更新参数
   */
  const saveProviderSettings = async (payload: UpdateImageProviderSettingsPayload) => {
    try {
      const settings = await api.updateImageProviderSettings(payload);
      setProviderSettings(settings);
      const providerLabel = settings.customProviders?.find((item) => item.config.id === settings.activeCustomProviderId)?.config.name
        ?? (settings.providerId === "grsai" ? "Grsai" : "多米API");
      setNotice(settings.hasApiKey ? `API 设置已保存，绘图将使用 ${providerLabel}` : "API 设置已保存");
      await loadQueue();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "API 设置保存失败");
      throw error;
    }
  };

  /**
   * 文件夹备份导入成功后的回调：刷新文件夹列表并切换到新导入的文件夹。
   * @param folderId - 导入生成的新文件夹 ID
   */
  const handleFolderImported = async (folderId: string) => {
    try {
      await loadFolders();
      selectActiveFolder(folderId);
      setNotice("已导入文件夹备份，可开始查看任务");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "导入后刷新失败");
    }
  };

  /**
   * 完成新手引导，记录到 localStorage 不再弹出
   */
  const finishOnboarding = () => {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "done");
    setOnboardingOpen(false);
  };

  const toggleSidebar = () => {
    if (isNarrowViewport) {
      setMobileSidebarOpen((current) => !current);
      return;
    }
    updatePreferences((current) => ({
      ...current,
      page: { ...current.page, sidebarOpen: !current.page.sidebarOpen }
    }));
  };

  const appStyle = {
    "--ui-sidebar-width": `${preferences.page.sidebarWidth}px`,
    "--ui-composer-width": `${preferences.page.composerWidth}px`
  } as CSSProperties;

  return (
    <main
      ref={appRef}
      className={`app-shell${darkMode ? " dark" : ""}${animeMode ? " anime-theme" : ""}${editingRetryJob ? " reference-editing" : ""}${agentOpen ? " canvas-agent-open" : ""} ${leftOpen ? "sidebar-open" : "sidebar-closed"} ui-toolbar-${preferences.page.toolbarPosition} ui-composer-${preferences.page.composerPosition}`}
      style={appStyle}
    >
      {isPageImageDragging ? (
        <div className="page-image-drop-overlay" role="status">
          <ImagePlus size={44} aria-hidden="true" />
          <strong>松开图片即可上传</strong>
          <span>{editingRetryJob ? "添加到当前编辑任务的参考图" : activeFolder ? "添加到当前创作的参考图" : "请先创建或选择一个文件夹"}</span>
        </div>
      ) : null}
      <div className="canvas-workspace">
        <WorkflowCanvas
          activeFolder={activeFolder}
          boardSize={boardSize}
          isDragging={Boolean(canvasDrag || cardDrag)}
          isCanvasDragging={Boolean(canvasDrag)}
          isLoading={isLoading}
          onStartCreating={() => {
            if (agentOpen) {
              (document.getElementById("canvas-agent-request") ?? document.getElementById("canvas-agent-heading"))?.focus();
              return;
            }
            // 空工作区引导创建文件夹；有文件夹时展开面板并聚焦提示词。
            updatePreferences((current) => ({ ...current, page: { ...current.page, sidebarOpen: activeFolder ? current.page.sidebarOpen : true, composerCollapsed: false } }));
            window.requestAnimationFrame(() => {
              document.querySelector<HTMLInputElement | HTMLTextAreaElement>(activeFolder ? "#composer-prompt" : ".folder-form input")?.focus();
            });
          }}
          positionedJobs={positionedJobs}
          draggingJobId={cardDrag?.jobId ?? null}
          onPointerDown={startCanvasDrag}
          onPointerMove={moveCanvasDrag}
          onPointerUp={stopCanvasDrag}
          onPointerCancel={stopCanvasDrag}
          onWheel={wheelCanvas}
          onMoveJob={moveJob}
          onPreviewJob={setPreviewJob}
          onRetryJob={retryDrawing}
          onEditRetryJob={setEditingRetryJob}
          onDeleteJob={deleteJob}
          onUploadLatestMedia={uploadLatestJobMedia}
          onUseImage={setImageToUse}
          onContinueImage={continueWithImage}
          agentSelection={agentOpen ? agentDock?.image : null}
          cardPreferences={preferences.card}
        />

        {preferences.page.showMetrics || ((preferences.page.showAssetLibrary || editingRetryJob) && activeFolder) ? (
          <header className="floating-top" data-layout-obstacle="top-panel">
            {preferences.page.showMetrics ? (
              <div className="metrics">
                <Metric label="运行" value={`${queue.running}/${queue.maxConcurrent}`} />
                <Metric label="等待" value={String(queue.pending)} />
                <Metric label="完成" value={String(completedJobs)} />
                <Metric label="处理中" value={String(inFlightJobs)} />
              </div>
            ) : null}
            {(preferences.page.showAssetLibrary || editingRetryJob) && activeFolder ? (
              <UploadedImageLibrary
                folderId={activeFolder.id}
                folderName={activeFolder.name}
                images={uploadedImages}
                isLoading={isImageLibraryLoading}
                onUseImage={useUploadedImage}
                onDeleteImage={deleteUploadedImage}
                referenceTargetActive={Boolean(editingRetryJob)}
              />
            ) : null}
          </header>
        ) : null}

        <CanvasToolbar
          agentOpen={agentOpen}
          onOpenAgent={activeFolder ? toggleAgentPanel : undefined}
          zoom={activeFolder?.canvasZoom ?? 1}
          generatedImageCount={generatedImageStats.total}
          darkMode={darkMode}
          onZoomOut={() => zoomCanvas(-0.1)}
          onZoomIn={() => zoomCanvas(0.1)}
          onResetCanvas={resetCanvas}
          hasLatestOutput={Boolean(latestOutputJob)}
          onJumpToLatestOutput={jumpToLatestOutput}
          onSortByTime={() => void sortJobs("time")}
          onSortByName={() => void sortJobs("name")}
          onOpenAnnouncement={() => setAnnouncementOpen(true)}
          unreadAnnouncementsCount={unreadAnnouncementsCount}
          onOpenApiSettings={() => setApiSettingsOpen(true)}
          onOpenPersonalization={openPersonalization}
          onOpenGuide={() => setOnboardingOpen(true)}
          onToggleTheme={() => updatePreferences((current) => ({
            ...current,
            appearance: {
              ...current.appearance,
              theme: current.appearance.theme === "dark" ? "light" : "dark"
            }
          }), false)}
          petEnabled={petEnabled}
          onTogglePet={togglePet}
          failedJobsCount={failedJobsCount}
          onClearFailedJobs={() => setShowClearFailedConfirm(true)}
          onApplyLayout={applyLayout}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          jobs={jobs}
          allJobs={allJobs}
          folders={folders}
          onSelectJob={handleSelectSearchJob}
          allUploadedImages={allUploadedImages}
          isAllImagesLoading={isAllImageLibraryLoading}
          onUseImage={useUploadedImage}
          onDeleteImage={deleteUploadedImage}
          onUploadImage={uploadImage}
          showAssetLibrary={true}
        >
          <FolderTransferControls
            folder={activeFolder}
            onImported={(folderId) => void handleFolderImported(folderId)}
          />
        </CanvasToolbar>

        {petEnabled ? <MugiPet /> : null}

        <button
          type="button"
          className={`dock-toggle left ${leftOpen ? "open" : ""}`}
          onClick={toggleSidebar}
          title={leftOpen ? "隐藏左侧面板" : "显示左侧面板"}
        >
          {leftOpen ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
        </button>

        <LeftSidebar
          isOpen={leftOpen}
          folders={folders}
          generatedImageStats={generatedImageStats}
          activeFolderId={activeFolderId}
          folderName={folderName}
          onFolderNameChange={setFolderName}
          onCreateFolder={createFolder}
          onSelectFolder={selectActiveFolder}
          onRenameFolder={renameFolder}
          onDeleteFolder={deleteFolder}
        />

        {activeFolder ? (
          <CreateJobPanel
            imageDropRef={composerImageDropRef}
            activeFolderId={activeFolderId}
            apiProviderId={providerSettings.providerId}
            customProvider={providerSettings.customProviders?.find((item) => item.config.id === providerSettings.activeCustomProviderId)}
            variant="composer"
            notice={notice}
            isSubmitting={isSubmitting}
            collapsed={preferences.page.composerCollapsed}
            onCollapsedChange={(composerCollapsed) => updatePreferences((current) => ({
              ...current,
              page: { ...current.page, composerCollapsed }
            }))}
            usedImage={editingRetryJob ? null : imageToUse}
            onSubmit={submitJobs}
            onUploadImage={uploadImage}
            onImageUsed={() => setImageToUse(null)}
          />
        ) : (
          <div
            className="bottom-composer-empty panel-empty"
            data-tour="composer"
            data-layout-obstacle="composer"
          >
            <span className="connection-dot" />你的画布已准备好，创建文件夹即可开始。
          </div>
        )}
      </div>

      {activeFolder && agentDock?.folderId === activeFolder.id ? (
        <Suspense fallback={null}>
          <CanvasAgentPanel
            key={activeFolder.id}
            folder={activeFolder}
            jobs={jobs}
            open={agentOpen}
            hasDeepSeek={providerSettings.savedApiKeyProviderIds.includes("deepseek")}
            selection={agentDock.image}
            onSelectImage={selectAgentImage}
            onLocateJob={handleSelectSearchJob}
            onCollapse={collapseAgentPanel}
          />
        </Suspense>
      ) : null}

      {loadedModalsRef.current.apiSettings ? (
        <Suspense fallback={null}>
          <ApiSettingsDialog
            open={apiSettingsOpen}
            settings={providerSettings}
            onOpenChange={setApiSettingsOpen}
            onSave={saveProviderSettings}
          />
        </Suspense>
      ) : null}

      {loadedModalsRef.current.imagePreview ? (
        <Suspense fallback={null}>
          <ImagePreview
            job={previewJob}
            onContinueImage={continueWithImage}
            onClose={() => setPreviewJob(null)}
            onRetry={retryDrawing}
            onEditRetry={setEditingRetryJob}
            onDelete={deleteJob}
            onUploadLatestMedia={uploadLatestJobMedia}
            onUseImage={(url) => {
              setImageToUse(url);
              setPreviewJob(null);
            }}
          />
        </Suspense>
      ) : null}

      {loadedModalsRef.current.regenerate ? (
        <Suspense fallback={null}>
          <RegenerateEditDialog
            imageDropRef={editorImageDropRef}
            apiProviderId={providerSettings.providerId}
            open={Boolean(editingRetryJob)}
            job={editingRetryJob}
            isSubmitting={isRegenerating}
            usedImage={imageToUse}
            onImageUsed={() => setImageToUse(null)}
            onClose={() => setEditingRetryJob(null)}
            onUploadImage={uploadImage}
            onConfirm={confirmRegenerate}
          />
        </Suspense>
      ) : null}

      {loadedModalsRef.current.onboarding ? (
        <Suspense fallback={null}>
          <OnboardingGuide
            open={onboardingOpen}
            onOpenChange={setOnboardingOpen}
            onFinish={finishOnboarding}
          />
        </Suspense>
      ) : null}

      {loadedModalsRef.current.releaseNotes ? (
        <Suspense fallback={null}>
          <ReleaseNotesDialog
            open={announcementOpen}
            onOpenChange={setAnnouncementOpen}
            onAcknowledge={() => setUnreadAnnouncementsCount(getUnreadReleasesCount())}
          />
        </Suspense>
      ) : null}

      {loadedModalsRef.current.personalization ? (
        <Suspense fallback={null}>
          <PersonalizationDrawer
            open={personalizationOpen}
            preferences={preferences}
            onOpenChange={handlePersonalizationOpenChange}
            onPreview={updatePreferences}
            onPreviewPreset={applyUiPreferencesPreset}
            onPreviewReset={resetUiPreferencesLayout}
            onCommit={commitPersonalization}
            onCancel={cancelPersonalization}
          />
        </Suspense>
      ) : null}

      <Dialog open={showClearFailedConfirm} onOpenChange={setShowClearFailedConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>清理失败盒子</DialogTitle>
            <DialogDescription>
              确定要清理当前文件夹中所有生成失败的图片盒子吗？共 {failedJobsCount} 个盒子将被删除，此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowClearFailedConfirm(false)} disabled={isClearingFailed}>
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => void clearFailedJobs()}
              disabled={isClearingFailed}
            >
              {isClearingFailed ? "正在清理..." : "确定清理"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}

export default App;
