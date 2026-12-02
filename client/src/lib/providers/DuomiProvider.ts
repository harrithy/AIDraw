import type { DrawJob, GeneratedAsset } from "../../types";
import { isGrokVideoModel } from "../imageModels";
import type { CreatedProviderTask, ImageModelProvider, ProviderTaskResult, StoredSettings } from "./types";

const DUOMI_API_PREFIX = "/v1";
const DEFAULT_MODEL = "gpt-image-2";
const REQUEST_TIMEOUT_MS = 60 * 1000;

type DuomiMedia = { url?: string; file_name?: string };

const toMediaAssets = (items: DuomiMedia[], kind: "image" | "video"): GeneratedAsset[] =>
  items.flatMap((item) => {
    const url = typeof item?.url === "string" ? item.url.trim() : "";
    return url ? [{ kind, url, name: item.file_name }] : [];
  });

const normalizeQuality = (value: DrawJob["thinking"]) => {
  if (value === "low" || value === "medium" || value === "high") return value;
  return "high";
};

const isRemoteImageUrl = (value: string) => {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const assertDuomiImageUrls = (imageUrls: string[]) => {
  const hasInvalidImage = imageUrls.some((imageUrl) => !isRemoteImageUrl(imageUrl));
  if (hasInvalidImage) {
    throw new Error("多米API的参考图只支持公网 http(s) 图片 URL，不能直接发送本地图片或 data URL");
  }
};

const getErrorMessage = (payload: unknown, fallback: string) => {
  const data = payload as {
    error?: { code?: string; message?: string; type?: string };
    message?: string;
    data?: { description?: string };
  } | null;
  const message = data?.error?.message ?? data?.message ?? data?.data?.description;
  const details = [data?.error?.code, data?.error?.type].filter(Boolean).join(" / ");
  if (message && details) return `${message}（${details}）`;
  return message ?? fallback;
};

const fetchJson = async <T>(url: string, init: RequestInit, context: string) => {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal
    });
    const payload = (await response.json().catch(() => null)) as T | null;
    if (!response.ok) {
      throw new Error(getErrorMessage(payload, `${context}失败：HTTP ${response.status}`));
    }
    return payload;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(`${context}超时，请稍后重试`);
    }
    if (error instanceof TypeError) {
      throw new Error("浏览器直连多米API失败：可能是 CORS 限制、网络不可达，或 Base URL 无法从浏览器访问");
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }
};

/**
 * 多米 API 绘图与视频提供者。
 * 对接 OpenAI Images 兼容接口及 GROK 视频生成接口。
 * - 图片：POST /v1/images/generations?async=true，GET /v1/tasks/{id} 轮询。
 * - 视频：POST /v1/videos/generations，GET /v1/videos/tasks/{id} 轮询。
 */
export class DuomiProvider implements ImageModelProvider {
  private getDuomiEndpoint(settings: StoredSettings, path: string) {
    const configuredBaseUrl = (settings.baseUrl || "https://duomiapi.com").trim().replace(/\/+$/, "");
    const versionedBaseUrl = configuredBaseUrl.endsWith(DUOMI_API_PREFIX)
      ? configuredBaseUrl
      : `${configuredBaseUrl}${DUOMI_API_PREFIX}`;
    return `${versionedBaseUrl}${path}`;
  }

  async createTask(job: DrawJob, settings: StoredSettings): Promise<CreatedProviderTask> {
    const inputImages = job.inputImageUrls?.length ? job.inputImageUrls : job.inputImageUrl ? [job.inputImageUrl] : [];
    if (inputImages.length > 0) assertDuomiImageUrls(inputImages);

    const isVideo = isGrokVideoModel(job.model);

    if (isVideo) {
      if (inputImages.length > 7) throw new Error("GROK 视频最多支持 7 张参考图");
      const aspectRatio = job.size && job.size.includes(":") ? job.size : "16:9";
      const requestBody: Record<string, unknown> = {
        model: job.model,
        prompt: job.prompt.trim(),
        aspect_ratio: aspectRatio,
        duration: job.duration ?? 10,
        quality: "720p",
        oversea: false
      };

      if (inputImages.length > 0) {
        requestBody.image_urls = inputImages;
      }

      const payload = await fetchJson<{
        id?: string;
        task_id?: string;
        taskId?: string;
        data?: { id?: string; task_id?: string; taskId?: string };
      }>(
        this.getDuomiEndpoint(settings, "/videos/generations"),
        {
          method: "POST",
          headers: {
            Authorization: settings.apiKey,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(requestBody)
        },
        "提交多米API GROK 视频生成任务"
      );

      const taskId = payload?.id ?? payload?.task_id ?? payload?.taskId ?? payload?.data?.id ?? payload?.data?.task_id ?? payload?.data?.taskId;
      if (!taskId) throw new Error("多米API未返回视频任务 id");
      return {
        taskId,
        queryUrl: this.getDuomiEndpoint(settings, `/videos/tasks/${encodeURIComponent(taskId)}`)
      };
    }

    const requestBody: Record<string, unknown> = {
      model: job.model || settings.model || DEFAULT_MODEL,
      prompt: job.prompt.trim(),
      size: job.size || "auto",
      quality: normalizeQuality(job.thinking),
      oversea: false
    };

    if (inputImages.length > 0) {
      requestBody.image = inputImages;
    }

    const payload = await fetchJson<{
      id?: string;
      task_id?: string;
      taskId?: string;
      data?: { id?: string; task_id?: string; taskId?: string };
    }>(
      this.getDuomiEndpoint(settings, "/images/generations?async=true"),
      {
        method: "POST",
        headers: {
          Authorization: settings.apiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(requestBody)
      },
      "提交多米API图片生成任务"
    );

    const taskId = payload?.id ?? payload?.task_id ?? payload?.taskId ?? payload?.data?.id ?? payload?.data?.task_id ?? payload?.data?.taskId;
    if (!taskId) throw new Error("多米API未返回任务 id");
    return {
      taskId,
      queryUrl: this.getDuomiEndpoint(settings, `/tasks/${encodeURIComponent(taskId)}`)
    };
  }

  async queryTask(taskId: string, job: DrawJob, settings: StoredSettings): Promise<ProviderTaskResult> {
    const isVideo = isGrokVideoModel(job.model);
    const defaultQueryUrl = isVideo
      ? this.getDuomiEndpoint(settings, `/videos/tasks/${encodeURIComponent(taskId)}`)
      : this.getDuomiEndpoint(settings, `/tasks/${encodeURIComponent(taskId)}`);

    const payload = await fetchJson<{
      id?: string;
      state?: string;
      data?: {
        images?: DuomiMedia[];
        videos?: DuomiMedia[];
        description?: string;
      };
      error?: { message?: string };
      message?: string;
    }>(
      job.queryUrl || defaultQueryUrl,
      {
        method: "GET",
        headers: {
          Authorization: settings.apiKey
        }
      },
      "查询多米API异步结果"
    );

    if (payload?.state === "succeeded") {
      const assets = [
        ...toMediaAssets(payload.data?.videos ?? [], "video"),
        ...toMediaAssets(payload.data?.images ?? [], "image")
      ];
      if (!assets.length) throw new Error("多米API任务已完成，但未返回结果视频/图片地址");
      return { state: "succeeded", imageUrl: assets[0].url, assets };
    }
    if (payload?.state === "error") {
      return { state: "error", errorMessage: getErrorMessage(payload, `多米API任务失败：${taskId}`) };
    }
    if (payload?.state === "pending" || payload?.state === "running") {
      return { state: payload.state };
    }
    throw new Error("多米API查询结果缺少有效的任务状态");
  }
}

