import { Save } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { DEFAULT_IMAGE_HOST_URL, normalizeImageHostUrl, type ImageHostSettings } from "../../lib/imageHostConfig";
import { getImageHostSettings, saveImageHostSettings } from "../../lib/imageHostSettings";

export function ImageHostSettingsPanel() {
  const hintId = useId();
  const [saved, setSaved] = useState(getImageHostSettings);
  const [draft, setDraft] = useState(saved);
  const [feedback, setFeedback] = useState<{ variant: "error" | "status"; text: string } | null>(null);

  const update = (field: keyof ImageHostSettings, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setFeedback(null);
  };

  const save = (settings: ImageHostSettings, text: string) => {
    const next = saveImageHostSettings(settings);
    setSaved(next);
    setDraft(next);
    setFeedback({ variant: "status", text });
  };

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const url = normalizeImageHostUrl(draft.url);
      const moved = new URL(url).origin !== new URL(saved.url).origin;
      const authCode = moved && draft.authCode === saved.authCode ? "" : draft.authCode;
      const token = moved && draft.token === saved.token ? "" : draft.token;
      const removed = authCode !== draft.authCode || token !== draft.token;
      save({ url, authCode, token }, removed ? "图床设置已保存，原域名的认证信息已清除。" : "图床设置已保存。");
    } catch (error) {
      setFeedback({ variant: "error", text: error instanceof Error ? error.message : "保存图床设置失败。" });
    }
  };

  const reset = () => {
    try {
      save({ url: DEFAULT_IMAGE_HOST_URL, authCode: "", token: "" }, "已恢复默认图床。");
    } catch {
      setFeedback({ variant: "error", text: "恢复默认图床失败。" });
    }
  };

  return (
    <form className="image-host-settings-form" onSubmit={handleSave} aria-label="图床设置" noValidate>
      <label>
        图床地址
        <input
          type="url"
          value={draft.url}
          onChange={(event) => update("url", event.target.value)}
          placeholder="https://imgbed.example.com"
          aria-describedby={hintId}
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <p id={hintId} className="image-host-settings-hint">
        支持允许跨域上传的 HTTPS 图床。可填站点域名（默认请求 /upload）或完整上传接口。图床设置仅保存于当前浏览器。
      </p>
      <label>
        图床认证码（选填）
        <input
          type="password"
          value={draft.authCode}
          onChange={(event) => update("authCode", event.target.value)}
          autoComplete="off"
        />
      </label>
      <label>
        图床 API Token（选填）
        <input
          type="password"
          value={draft.token}
          onChange={(event) => update("token", event.target.value)}
          autoComplete="off"
        />
      </label>
      <p className="image-host-settings-hint">图床需要认证时，按图床的要求填写认证码或 API Token 中的一项。</p>
      {feedback ? (
        <p className={`image-host-settings-${feedback.variant}`} role={feedback.variant === "error" ? "alert" : "status"}>
          {feedback.text}
        </p>
      ) : null}
      <div className="image-host-settings-actions">
        <button type="button" className="secondary-submit" onClick={reset}>恢复默认</button>
        <button type="submit" className="submit-button"><Save size={17} />保存图床设置</button>
      </div>
    </form>
  );
}
