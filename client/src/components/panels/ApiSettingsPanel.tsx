import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { Key, Loader2, Save, Settings, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "../ui/select";
import { prefersReducedMotion } from "../../lib/motion";
import { CustomProviderPanel } from "./CustomProviderPanel";
import { ImageHostSettingsPanel } from "./ImageHostSettingsPanel";
import type {
  ApiProviderId,
  ImageProviderSettings,
  UpdateImageProviderSettingsPayload,
} from "../../types";

/** ApiSettingsPanel 组件的 Props 类型 */
type ApiSettingsPanelProps = {
  /** 打开时是否自动聚焦 API Key 输入框 */
  autoFocusApiKey?: boolean;
  settings: ImageProviderSettings;
  /** 展示变体：panel（嵌入式面板）或 dialog（对话框内嵌） */
  variant?: "panel" | "dialog";
  onSave: (payload: UpdateImageProviderSettingsPayload) => Promise<void>;
};

const apiProviderOptions = [
  { label: "多米API", description: "https://duomiapi.com", value: "duomi" },
  { label: "Grsai", description: "https://grsaiapi.com", value: "grsai" },
  { label: "DeepSeek（创作助手与润写）", description: "https://api.deepseek.com · 画布工具调用与提示词润写", value: "deepseek" }
] as const;

const getApiProviderLabel = (providerId: ApiProviderId) =>
  apiProviderOptions.find((option) => option.value === providerId)?.label ?? providerId;

/**
 * API 设置面板。
 * 管理绘图 API 的连接配置，包括 Base URL、API Key 增删、
 * 默认模型选择和提供者（Duomi / Grsai）切换。
 */
export function ApiSettingsPanel({
  autoFocusApiKey = false,
  settings,
  variant = "panel",
  onSave
}: ApiSettingsPanelProps) {
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const imageHostTabId = useId();
  const imageHostPanelId = useId();
  const [provider, setProvider] = useState<ApiProviderId>("duomi");
  const [providerOpen, setProviderOpen] = useState(false);
  const [savedKeySelectOpen, setSavedKeySelectOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [settingsTab, setSettingsTab] = useState<"builtin" | "custom" | "image-host">(settings.activeCustomProviderId ? "custom" : "builtin");

  useEffect(() => {
    if (!autoFocusApiKey) return;
    const focusTimer = window.setTimeout(() => {
      importInputRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(focusTimer);
  }, [autoFocusApiKey]);

  useEffect(() => {
    setProvider(settings.providerId);
  }, [settings.providerId]);

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const animateTrigger = (selector: string, open: boolean) => {
        const trigger = settingsRef.current?.querySelector<HTMLElement>(selector);
        if (!trigger) return;
        gsap.to(trigger, {
          scale: open ? 1.012 : 1,
          y: open ? -1 : 0,
          duration: open ? 0.2 : 0.16,
          ease: open ? "back.out(1.8)" : "power2.out",
          overwrite: "auto",
          clearProps: open ? undefined : "transform"
        });
      };

      animateTrigger(".saved-api-key-select-trigger", savedKeySelectOpen);
      animateTrigger(".api-provider-select-trigger", providerOpen);
    },
    {
      dependencies: [providerOpen, savedKeySelectOpen],
      scope: settingsRef,
      revertOnUpdate: true
    }
  );

  const handleImport = async (event: FormEvent) => {
    event.preventDefault();
    if (!importText.trim()) return;

    try {
      setIsSaving(true);
      setError("");
      await onSave({ importApiKey: importText.trim(), providerId: provider });
      setImportText("");
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "导入失败");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSetActiveKey = async (index: number) => {
    if (index === settings.activeApiKeyIndex && !settings.activeCustomProviderId) return;
    try {
      setIsSaving(true);
      setError("");
      await onSave({ setActiveApiKeyIndex: index });
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "切换 API Key 失败");
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearActiveKey = async () => {
    try {
      setIsSaving(true);
      setError("");
      await onSave({ clearApiKey: true });
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "取消激活失败");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteKey = async (index: number) => {
    const keyProviderId = settings.savedApiKeyProviderIds[index] || "duomi";
    const providerLabel = getApiProviderLabel(keyProviderId);
    const maskedKey = settings.savedApiKeysMasked[index];
    const isCurrentlyActive = index === settings.activeApiKeyIndex;

    const warningText = isCurrentlyActive
      ? `确定要删除当前正在使用的 ${providerLabel} 凭据（${maskedKey}）吗？\n删除后系统将自动尝试回退到其它可用凭据。`
      : `确定要从本地永久删除 ${providerLabel} 凭据（${maskedKey}）吗？\n注意：若有排队或正在运行的任务依赖此 Key，可能会导致任务无法追踪恢复。`;

    if (!window.confirm(warningText)) return;

    try {
      setIsSaving(true);
      setError("");
      await onSave({ deleteApiKeyIndex: index });
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "删除 API Key 失败");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      ref={settingsRef}
      className={`settings-panel ${variant === "dialog" ? "dialog-mode" : ""}`}
    >
      {variant === "panel" ? (
        <div className="panel-title compact">
          <div>
            <p className="eyebrow">接口设置</p>
            <h2>API 设置</h2>
          </div>
          <Settings size={22} />
        </div>
      ) : null}

      <div className="provider-settings-tabs" role="tablist" aria-label="接口设置">
        <button type="button" role="tab" aria-selected={settingsTab === "builtin"} onClick={() => setSettingsTab("builtin")}>内置供应商</button>
        <button type="button" role="tab" aria-selected={settingsTab === "custom"} onClick={() => setSettingsTab("custom")}>自定义中转{settings.customProviders?.length ? " · " + settings.customProviders.length : ""}</button>
        <button type="button" role="tab" id={imageHostTabId} aria-controls={imageHostPanelId} aria-selected={settingsTab === "image-host"} onClick={() => setSettingsTab("image-host")}>图床</button>
      </div>
      {settingsTab === "custom" ? <CustomProviderPanel settings={settings} onSave={onSave} /> : null}
      <div id={imageHostPanelId} role="tabpanel" aria-labelledby={imageHostTabId} hidden={settingsTab !== "image-host"}>
        {settingsTab === "image-host" ? <ImageHostSettingsPanel /> : null}
      </div>
      <div className="builtin-provider-fields" hidden={settingsTab !== "builtin"}>
      <label>
        正在使用
        <Select
          value={settings.activeApiKeyIndex >= 0 ? String(settings.activeApiKeyIndex) : undefined}
          open={savedKeySelectOpen}
          onOpenChange={setSavedKeySelectOpen}
          onValueChange={(value) => handleSetActiveKey(Number(value))}
          disabled={settings.savedApiKeysMasked.length === 0 || isSaving}
        >
          <SelectTrigger aria-label="正在使用的 API Key" className="api-provider-select-trigger saved-api-key-select-trigger">
            <SelectValue placeholder="未配置 API Key" />
          </SelectTrigger>
          <SelectContent
            side="bottom"
            sideOffset={7}
            position="popper"
            align="start"
            className="composer-select-content api-provider-select-content saved-api-key-select-content"
          >
            <SelectGroup>
              {settings.savedApiKeysMasked.map((maskedKey, index) => {
                const keyProviderId = settings.savedApiKeyProviderIds[index] || "duomi";
                const providerLabel = getApiProviderLabel(keyProviderId);
                const isDeepSeekKey = keyProviderId === "deepseek";
                return (
                  <SelectItem
                    key={`${maskedKey}-${index}`}
                    value={String(index)}
                    disabled={isDeepSeekKey}
                    className="composer-select-item api-provider-select-item"
                  >
                    <span className="api-provider-option-copy">
                      <strong>{providerLabel}</strong>
                      <span className="api-provider-option-separator">-</span>
                      <small>{maskedKey}</small>
                      {isDeepSeekKey ? <em className="api-provider-option-note">创作辅助</em> : null}
                    </span>
                  </SelectItem>
                );
              })}
            </SelectGroup>
          </SelectContent>
        </Select>
      </label>

      <label>
        API 供应商
        <Select
          value={provider}
          open={providerOpen}
          onOpenChange={setProviderOpen}
          onValueChange={(value) => setProvider(value as ApiProviderId)}
        >
          <SelectTrigger aria-label="API 供应商" className="api-provider-select-trigger">
            <SelectValue />
          </SelectTrigger>
          <SelectContent
            side="bottom"
            sideOffset={7}
            position="popper"
            align="start"
            className="composer-select-content api-provider-select-content"
          >
            <SelectGroup>
              {apiProviderOptions.map((option) => (
                <SelectItem key={option.value} value={option.value} className="composer-select-item api-provider-select-item">
                  <span className="api-provider-option-copy">
                    <strong>{option.label}</strong>
                    <span className="api-provider-option-separator">-</span>
                    <small>{option.description}</small>
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </label>

      <form className="api-key-import-form" onSubmit={handleImport}>
        <label>
          导入新的 API Key
          <input
            ref={importInputRef}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="每次输入一个 API Key"
            type="password"
            autoComplete="off"
          />
        </label>

        {error ? <small className="error-text">{error}</small> : null}

        <button className="secondary-submit" type="submit" disabled={isSaving || !importText.trim()}>
          {isSaving ? <Loader2 className="spin" size={17} /> : <Save size={17} />}
          导入并保存
        </button>
      </form>

      {settings.savedApiKeysMasked.length > 0 ? (
        <div className="saved-keys-section">
          <div className="saved-keys-title-row">
            <span className="saved-keys-label">
              <Key size={14} />
              已保存凭据管理 ({settings.savedApiKeysMasked.length})
            </span>
          </div>
          <div className="saved-keys-list">
            {settings.savedApiKeysMasked.map((maskedKey, index) => {
              const keyProviderId = settings.savedApiKeyProviderIds[index] || "duomi";
              const providerLabel = getApiProviderLabel(keyProviderId);
              const isDeepSeekKey = keyProviderId === "deepseek";
              const isActive = index === settings.activeApiKeyIndex;

              return (
                <div key={`${maskedKey}-${index}`} className={`saved-key-row ${isActive ? "active" : ""}`}>
                  <div className="saved-key-left">
                    <span className={`saved-key-badge badge-${keyProviderId}`}>
                      {providerLabel}
                      {isDeepSeekKey ? " · 创作辅助" : ""}
                    </span>
                    <span className="saved-key-mono" title="已脱敏密钥">{maskedKey}</span>
                    {isActive ? <span className="saved-key-tag-active">使用中</span> : null}
                  </div>
                  <div className="saved-key-btns">
                    {!isActive && !isDeepSeekKey ? (
                      <button
                        type="button"
                        className="saved-key-btn-action activate"
                        onClick={() => handleSetActiveKey(index)}
                        disabled={isSaving}
                        title="切换为此 Key"
                      >
                        使用
                      </button>
                    ) : null}
                    {isActive ? (
                      <button
                        type="button"
                        className="saved-key-btn-action deactivate"
                        onClick={handleClearActiveKey}
                        disabled={isSaving}
                        title="取消激活当前 Key"
                      >
                        取消激活
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="saved-key-btn-del"
                      onClick={() => handleDeleteKey(index)}
                      disabled={isSaving}
                      title="从本地永久删除此凭据"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      </div>
    </div>
  );
}
