import type { CreateJobPayload, DrawJob, DrawSize, ImageProviderId, NanoImageSize } from "../../types";
import type { CustomProviderConfig } from "../customProviders";
import {
  MAX_NANO_BANANA_REFERENCE_IMAGES,
  isGptImageVipModel,
  isGrokVideoModel,
  isKlingVideoModel,
  isNanoBananaModel,
  isVideoModel,
  supportsNanoBananaImageSize
} from "../imageModels";
import { dimensionsFromSize } from "../imageDimensions";
import { createCredentialId, createJobCredentialSnapshot } from "../jobCredentials";
import { getJobRetryMode } from "../jobRetry";
import { getDuomiCapability, isDuomiCapabilitySubmittable } from "../duomiCapabilities";
import { processQueue } from "../jobQueue";
import { hasPendingReferenceUploads, syncJobReferenceUploads } from "../pendingReferenceUploads";
import { resolveProviderId } from "../providers/providerRegistry";
import { FOLDER_STORE, JOB_STORE, openDb } from "../storage/database";
import { ensureFolder, ensureJob, updateJob } from "../storage/entities";
import { createId, nowIso, sortJobs } from "../storage/helpers";
import { DEFAULT_MODEL, getSettings } from "../storage/settings";
import { broadcastStateUpdate } from "../storage/stateSync";
import { assertRemoteImageUrls, normalizeNanoImageSize, normalizeSize } from "./jobValidation";

/**
 * 任务 CRUD API，封装任务创建、重试、重绘、排序和删除操作。
 * 所有操作均会触发任务队列处理和状态广播。
 */
export const jobsApi = {
  /**
   * 列出指定文件夹下的所有任务，按 orderIndex + 创建时间排序。
   * @param folderId - 文件夹 ID
   * @returns 排序后的任务数组
   */
  listJobs: async (folderId: string): Promise<DrawJob[]> => {
    const db = await openDb();
    await ensureFolder(folderId);
    return new Promise<DrawJob[]>((resolve, reject) => {
      const transaction = db.transaction(JOB_STORE, "readonly");
      const req = transaction.objectStore(JOB_STORE).index("folderId").getAll(folderId);
      req.onsuccess = () => resolve(sortJobs(req.result || []));
      req.onerror = () => reject(req.error);
    });
  },

  /**
   * 列出所有文件夹下的所有任务，按创建时间倒序（最新的在前）。
   * 用于跨文件夹全局搜索。
   */
  listAllJobs: async (): Promise<DrawJob[]> => {
    const db = await openDb();
    return new Promise<DrawJob[]>((resolve, reject) => {
      const transaction = db.transaction(JOB_STORE, "readonly");
      const req = transaction.objectStore(JOB_STORE).getAll();
      req.onsuccess = () => {
        const allJobs = (req.result || []) as DrawJob[];
        resolve(
          [...allJobs].sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
        );
      };
      req.onerror = () => reject(req.error);
    });
  },

  /**
   * 批量创建绘图任务（1~8 个），自动校验参数且首个任务排在画布最前。
   * @param folderId - 目标文件夹 ID
   * @param payload - 创建参数（提示词、模式、尺寸、参考图等）
   * @returns 创建的任务数组
   */
  createJobs: async (
    folderId: string, payload: CreateJobPayload,
    batch?: { prompts: readonly string[]; expectedProvider: ImageProviderId; expectedCustomConfig?: CustomProviderConfig }
  ): Promise<DrawJob[]> => {
    const prompt = payload.prompt.trim();
    const inputImageUrls = payload.inputImageUrls?.length
      ? payload.inputImageUrls
      : payload.inputImageUrl
        ? [payload.inputImageUrl]
        : [];

    const hasPendingUploads = Boolean(
      (payload.pendingUploads && payload.pendingUploads.length > 0) ||
      (payload.pendingUploadKeys && payload.pendingUploadKeys.length > 0)
    );
    const settings = await getSettings();
    const custom = payload.customProviderId ? settings.customProviders?.find((item) => item.config.id === payload.customProviderId) : undefined;
    if (payload.customProviderId && !custom) throw new Error("自定义中转已删除，请重新选择");
    if (!payload.customProviderId && settings.activeCustomProviderId) throw new Error("中转配置已更新，请重新提交任务");
    if (custom && !custom.config.models.includes(payload.model ?? "")) throw new Error("请选择该中转已配置的模型");
    if (custom && inputImageUrls.length && !/\{\{\s*images?\s*\}\}/.test(JSON.stringify(custom.config.requestBody))) {
      throw new Error("该中转请求模板未配置参考图变量 {{image}} 或 {{images}}");
    }
    if (!hasPendingUploads && settings.apiKey && settings.providerId === "duomi" && inputImageUrls.length > 0) {
      assertRemoteImageUrls(inputImageUrls);
    }

    const capability = payload.capabilityId ? getDuomiCapability(payload.capabilityId) : undefined;
    if (payload.capabilityId && !capability) throw new Error("多米能力不存在或已更新，请重新选择");
    if (capability && !isDuomiCapabilitySubmittable(capability)) {
      throw new Error(`${capability.name}当前不可提交`);
    }
    if (capability) {
      const missingField = capability.fields.find((field) => {
        if (!field.required) return false;
        const value = payload.capabilityParams?.[field.key] ?? field.defaultValue;
        if (value === undefined || value === null) return true;
        if (typeof value === "string") return value.trim().length === 0;
        if (Array.isArray(value)) return value.length === 0;
        return false;
      });
      if (missingField) throw new Error(`请填写${missingField.label}`);
    }

    const mode = inputImageUrls.length > 0 ? "image-to-image" : "text-to-image";
    if (!prompt) throw new Error("提示词不能为空");
    if (!["text-to-image", "image-to-image"].includes(payload.mode)) throw new Error("绘图模式无效");

    const count = capability ? 1 : Math.min(Math.max(Math.floor(payload.count || 1), 1), 8);
    const model = payload.model || settings.model || DEFAULT_MODEL;
    // 分镜或变体共享一次入库事务，逐张保留提示词。预览后切换服务时重新确认报价。
    if (batch) {
      if (count !== batch.prompts.length || batch.prompts.some((item) => !item.trim())) {
        throw new Error("每个绘图任务都需要一条提示词");
      }
      const changedRelay = custom && (custom.config.id !== settings.activeCustomProviderId ||
        (batch.expectedCustomConfig && JSON.stringify(custom.config) !== JSON.stringify(batch.expectedCustomConfig)));
      if (changedRelay || resolveProviderId({ model, customProviderId: payload.customProviderId }, settings) !== batch.expectedProvider) {
        throw new Error("绘图服务已切换，请重新生成方案");
      }
    }
    const maxAspectRatio = !custom && settings.providerId === "grsai" && isGptImageVipModel(model) ? 3 : undefined;
    const size = normalizeSize(payload.size, maxAspectRatio);
    const { width, height } = dimensionsFromSize(size);
    if (
      !custom && settings.providerId === "duomi" &&
      isNanoBananaModel(model) &&
      inputImageUrls.length > MAX_NANO_BANANA_REFERENCE_IMAGES
    ) {
      throw new Error(`NANO-BANANA 最多支持 ${MAX_NANO_BANANA_REFERENCE_IMAGES} 张参考图`);
    }

    const created: DrawJob[] = [];
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([FOLDER_STORE, JOB_STORE], "readwrite");
      const folderReq = transaction.objectStore(FOLDER_STORE).get(folderId);
      const jobStore = transaction.objectStore(JOB_STORE);
      let folderExists = true;

      folderReq.onsuccess = () => {
        if (!folderReq.result) {
          folderExists = false;
          return;
        }

        const folderJobsReq = jobStore.index("folderId").getAll(folderId);
        folderJobsReq.onsuccess = () => {
          const folderJobs = (folderJobsReq.result || []) as DrawJob[];
          const baseOrderIndex = folderJobs.reduce((max, job) => Math.max(max, job.orderIndex), -1) + 1;
          const now = nowIso();

          for (let index = 0; index < count; index += 1) {
            const job: DrawJob = {
              id: createId(),
              folderId,
              mode,
              status: "pending",
              remoteStatus: hasPendingUploads ? "uploading_reference" : undefined,
              pendingUploadKeys: hasPendingUploads ? payload.pendingUploadKeys : undefined,
              pendingUploads: hasPendingUploads ? payload.pendingUploads : undefined,
              prompt: batch ? batch.prompts[index].trim() : prompt,
              negativePrompt: "",
              inputImageUrl: inputImageUrls[0],
              inputImageUrls,
              width,
              height,
              size,
              count: 1,
              strength: payload.strength,
              thinking: payload.thinking || "high",
              model,
              capabilityId: payload.capabilityId,
              category: payload.category,
              outputKind: payload.outputKind,
              capabilityParams: payload.capabilityParams,
              estimatedPriceLabel: payload.estimatedPriceLabel,
              imageSize: supportsNanoBananaImageSize(model)
                ? normalizeNanoImageSize(payload.imageSize)
                : undefined,
              duration: isVideoModel(model) ? payload.duration : undefined,
              sound: isKlingVideoModel(model) ? (payload.sound ?? "off") : undefined,
              orderIndex: baseOrderIndex + index,
              posX: 0,
              posY: 0,
              hasCustomPosition: false,
              ...createJobCredentialSnapshot(settings),
              ...(custom ? {
                customProviderId: custom.config.id,
                customProviderConfig: structuredClone(custom.config),
                customCredentialId: createCredentialId("duomi", custom.apiKey),
                outputKind: custom.config.outputKind,
                duration: payload.duration,
                credentialId: undefined,
                credentialProviderId: undefined,
                providerBaseUrl: undefined
              } : {}),
              createdAt: now,
              updatedAt: now
            };
            job.provider = custom ? "custom" : capability ? "duomi" : resolveProviderId(job, settings);
            created.push(job);
            jobStore.add(job);
          }
        };
      };
      folderReq.onerror = () => reject(folderReq.error);
      transaction.oncomplete = () => {
        if (folderExists) resolve();
        else reject(new Error("文件夹不存在"));
      };
      transaction.onerror = () => reject(transaction.error);
    });

    broadcastStateUpdate(folderId);
    void processQueue();
    return created;
  },

  /**
   * 使用原参数重试失败或已完成的任务。
   * @param jobId - 任务 ID
   * @returns 重置为 pending 状态的任务对象
   */
  retryJob: async (jobId: string): Promise<DrawJob> => {
    const job = await ensureJob(jobId);
    if (!["completed", "failed"].includes(job.status)) {
      throw new Error("Only completed or failed jobs can be redrawn");
    }

    const retryMode = getJobRetryMode(job);
    if (retryMode === "resume_remote") {
      const resumed = await updateJob(jobId, {
        status: "pending",
        errorMessage: undefined,
        remoteStatus: "resuming",
        submitTime: undefined,
        queueOwnerId: undefined,
        leaseExpiresAt: undefined,
        startedAt: undefined,
        completedAt: undefined
      });
      void processQueue();
      return resumed;
    }

    if (retryMode === "blocked_unknown_submission") {
      throw new Error("上次提交结果未知，直接重试可能重复扣费；请先在远程平台确认任务状态");
    }

    const settings = await getSettings();
    const syncedUploads = syncJobReferenceUploads(
      job.inputImageUrls,
      job.inputImageUrl,
      job.pendingUploads,
      job.pendingUploadKeys,
      { retryFailed: true }
    );
    const hasPendingUploads = hasPendingReferenceUploads(
      syncedUploads.pendingUploads,
      syncedUploads.pendingUploadKeys
    );
    const nextJob = {
      ...job,
      inputImageUrl: syncedUploads.inputImageUrl,
      inputImageUrls: syncedUploads.inputImageUrls,
      pendingUploadKeys: syncedUploads.pendingUploadKeys,
      pendingUploads: syncedUploads.pendingUploads,
      provider: undefined,
      remoteTaskId: undefined,
      remoteTaskIds: undefined
    };
    const updated = await updateJob(jobId, {
      status: "pending",
      errorMessage: undefined,
      inputImageUrl: syncedUploads.inputImageUrl,
      inputImageUrls: syncedUploads.inputImageUrls,
      pendingUploadKeys: syncedUploads.pendingUploadKeys,
      pendingUploads: syncedUploads.pendingUploads,
      provider: job.capabilityId ? "duomi" : resolveProviderId(nextJob, settings),
      ...(job.customProviderId ? {} : createJobCredentialSnapshot(settings)),
      remoteTaskId: undefined,
      remoteTaskIds: undefined,
      remoteTaskResults: undefined,
      remoteStatus: hasPendingUploads ? "uploading_reference" : undefined,
      submitTime: undefined,
      queryUrl: undefined,
      queueOwnerId: undefined,
      leaseExpiresAt: undefined,
      startedAt: undefined,
      completedAt: undefined
    });
    void processQueue();
    return updated;
  },

  /**
   * 修改任务参数后重新生成（提示词、模型、尺寸、参考图均可修改）。
   * @param jobId - 任务 ID
   * @param edits - 编辑后的新参数
   * @returns 更新后的任务对象
   */
  regenerateJobWithEdits: async (
    jobId: string,
    edits: {
      prompt: string;
      model: string;
      size: DrawSize;
      thinking: "high" | "medium" | "low";
      imageSize?: NanoImageSize;
      duration?: number;
      sound?: "on" | "off";
      inputImageUrls: string[];
    }
  ): Promise<DrawJob> => {
    const job = await ensureJob(jobId);
    if (!["completed", "failed"].includes(job.status)) {
      throw new Error("Only completed or failed jobs can be redrawn");
    }

    const prompt = edits.prompt.trim();
    if (!prompt) throw new Error("提示词不能为空");

    const syncedExisting = syncJobReferenceUploads(
      edits.inputImageUrls.map((url) => url.trim()).filter(Boolean),
      undefined,
      job.pendingUploads,
      undefined
    );
    const inputImageUrls = syncedExisting.inputImageUrls;
    const settings = await getSettings();
    const custom = job.customProviderConfig;
    if (custom && !custom.models.includes(edits.model)) throw new Error("请选择该任务中转支持的模型");
    if (custom && inputImageUrls.length && !/\{\{\s*images?\s*\}\}/.test(JSON.stringify(custom.requestBody))) {
      throw new Error("该中转请求模板未配置参考图变量");
    }
    if (settings.apiKey && settings.providerId === "duomi" && inputImageUrls.length > 0) {
      assertRemoteImageUrls(inputImageUrls);
    }

    const model = edits.model || settings.model || DEFAULT_MODEL;
    if (
      !custom && settings.providerId === "duomi" &&
      isNanoBananaModel(model) &&
      inputImageUrls.length > MAX_NANO_BANANA_REFERENCE_IMAGES
    ) {
      throw new Error(`NANO-BANANA 最多支持 ${MAX_NANO_BANANA_REFERENCE_IMAGES} 张参考图`);
    }

    const mode = inputImageUrls.length > 0 ? "image-to-image" : "text-to-image";
    const maxAspectRatio = !custom && settings.providerId === "grsai" && isGptImageVipModel(model) ? 3 : undefined;
    const size = normalizeSize(edits.size, maxAspectRatio);
    const { width, height } = dimensionsFromSize(size);
    const nextJob = {
      ...job,
      model,
      provider: undefined,
      remoteTaskId: undefined,
      remoteTaskIds: undefined
    };

    const updated = await updateJob(jobId, {
      mode,
      prompt,
      inputImageUrl: inputImageUrls[0],
      inputImageUrls,
      pendingUploadKeys: undefined,
      pendingUploads: undefined,
      width,
      height,
      size,
      strength: mode === "image-to-image" ? 0.55 : undefined,
      thinking: edits.thinking || "high",
      model,
      imageSize: supportsNanoBananaImageSize(model)
        ? normalizeNanoImageSize(edits.imageSize)
        : undefined,
      duration: custom ? edits.duration : isGrokVideoModel(model)
        ? (edits.duration ?? 10)
        : isKlingVideoModel(model)
          ? (edits.duration ?? 5)
          : undefined,
      sound: isKlingVideoModel(model) ? (edits.sound ?? "off") : undefined,
      status: "pending",
      errorMessage: undefined,
      provider: job.capabilityId ? "duomi" : resolveProviderId(nextJob, settings),
      ...(job.customProviderId ? {} : createJobCredentialSnapshot(settings)),
      remoteTaskId: undefined,
      remoteTaskIds: undefined,
      remoteTaskResults: undefined,
      remoteStatus: undefined,
      submitTime: undefined,
      queryUrl: undefined,
      queueOwnerId: undefined,
      leaseExpiresAt: undefined,
      startedAt: undefined,
      completedAt: undefined
    });
    void processQueue();
    return updated;
  },

  /**
   * 更新任务卡片在画布上的位置坐标。
   * @param jobId - 任务 ID
   * @param posX - 水平坐标
   * @param posY - 垂直坐标
   * @returns 更新后的任务对象
   */
  updateJobPosition: async (jobId: string, posX: number, posY: number): Promise<DrawJob> =>
    updateJob(jobId, { posX, posY, hasCustomPosition: true }),

  /**
   * 按给定的 ID 顺序批量更新任务 orderIndex，实现拖拽排序。
   * @param folderId - 文件夹 ID
   * @param orderedIds - 按新顺序排列的任务 ID 数组
   * @returns 更新后的任务数组
   */
  reorderJobs: async (folderId: string, orderedIds: string[]): Promise<DrawJob[]> => {
    const orderMap = new Map(orderedIds.map((id, index) => [id, index]));
    const db = await openDb();
    const updatedJobs = await new Promise<DrawJob[]>((resolve, reject) => {
      const transaction = db.transaction([FOLDER_STORE, JOB_STORE], "readwrite");
      const folderReq = transaction.objectStore(FOLDER_STORE).get(folderId);
      const jobStore = transaction.objectStore(JOB_STORE);
      let folderExists = true;
      let nextJobs: DrawJob[] = [];

      folderReq.onsuccess = () => {
        if (!folderReq.result) {
          folderExists = false;
          return;
        }
        const jobsReq = jobStore.index("folderId").getAll(folderId);
        jobsReq.onsuccess = () => {
          nextJobs = ((jobsReq.result || []) as DrawJob[]).map((job) => {
            if (!orderMap.has(job.id)) return job;
            const updatedJob: DrawJob = {
              ...job,
              orderIndex: orderMap.get(job.id) ?? job.orderIndex,
              updatedAt: nowIso()
            };
            jobStore.put(updatedJob);
            return updatedJob;
          });
        };
      };
      folderReq.onerror = () => reject(folderReq.error);
      transaction.oncomplete = () => {
        if (folderExists) resolve(sortJobs(nextJobs));
        else reject(new Error("文件夹不存在"));
      };
      transaction.onerror = () => reject(transaction.error);
    });
    broadcastStateUpdate(folderId);
    return updatedJobs;
  },

  /**
   * 批量重置并更新任务在画布上的坐标位置
   * @param folderId - 文件夹 ID
   * @param positions - 包含 id, posX, posY 的坐标数组
   * @returns 更新后的任务列表
   */
  batchUpdateJobPositions: async (
    folderId: string,
    positions: Array<{ id: string; posX: number; posY: number }>
  ): Promise<DrawJob[]> => {
    const posMap = new Map(positions.map((p) => [p.id, p]));
    const db = await openDb();
    const updatedJobs = await new Promise<DrawJob[]>((resolve, reject) => {
      const transaction = db.transaction([FOLDER_STORE, JOB_STORE], "readwrite");
      const folderReq = transaction.objectStore(FOLDER_STORE).get(folderId);
      const jobStore = transaction.objectStore(JOB_STORE);
      let folderExists = true;
      let nextJobs: DrawJob[] = [];

      folderReq.onsuccess = () => {
        if (!folderReq.result) {
          folderExists = false;
          return;
        }
        const jobsReq = jobStore.index("folderId").getAll(folderId);
        jobsReq.onsuccess = () => {
          nextJobs = ((jobsReq.result || []) as DrawJob[]).map((job) => {
            const pos = posMap.get(job.id);
            if (!pos) return job;
            const updatedJob: DrawJob = {
              ...job,
              posX: pos.posX,
              posY: pos.posY,
              hasCustomPosition: true,
              updatedAt: nowIso()
            };
            jobStore.put(updatedJob);
            return updatedJob;
          });
        };
      };
      folderReq.onerror = () => reject(folderReq.error);
      transaction.oncomplete = () => {
        if (folderExists) resolve(sortJobs(nextJobs));
        else reject(new Error("文件夹不存在"));
      };
      transaction.onerror = () => reject(transaction.error);
    });
    broadcastStateUpdate(folderId);
    return updatedJobs;
  },

  /**
   * 删除指定任务，并广播状态以触发 UI 刷新。
   * @param jobId - 任务 ID
   */
  deleteJob: async (jobId: string): Promise<void> => {
    const db = await openDb();
    let folderId = "";
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(JOB_STORE, "readwrite");
      const store = transaction.objectStore(JOB_STORE);
      const getReq = store.get(jobId);
      getReq.onsuccess = () => {
        const job = getReq.result as DrawJob | undefined;
        if (!job) {
          resolve();
          return;
        }
        folderId = job.folderId;
        store.delete(jobId);
      };
      getReq.onerror = () => reject(getReq.error);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    if (folderId) {
      broadcastStateUpdate(folderId);
    }
  },

  /**
   * 清理指定文件夹下所有生成失败的任务，并广播状态以触发 UI 刷新。
   * @param folderId - 文件夹 ID
   * @returns 删除的任务数量
   */
  deleteFailedJobs: async (folderId: string): Promise<number> => {
    const db = await openDb();
    let deletedCount = 0;
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(JOB_STORE, "readwrite");
      const store = transaction.objectStore(JOB_STORE);
      const req = store.index("folderId").getAll(folderId);
      req.onsuccess = () => {
        const jobs = (req.result || []) as DrawJob[];
        const failedJobs = jobs.filter((job) => job.status === "failed");
        deletedCount = failedJobs.length;
        for (const job of failedJobs) {
          store.delete(job.id);
        }
      };
      req.onerror = () => reject(req.error);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    if (deletedCount > 0) {
      broadcastStateUpdate(folderId);
    }
    return deletedCount;
  }
};
