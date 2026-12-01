import { Plus, Save } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { useImageHostProfiles } from "../../hooks/useImageHostUploadSelection";
import { getImageUploadEndpoint } from "../../lib/imageHostConfig";
import {
  BUILT_IN_IMAGE_HOST_ID,
  deleteImageHostProfile,
  saveImageHostProfile,
  setActiveImageHostProfile,
  type ImageHostProfile,
  type ImageHostProfileDraft
} from "../../lib/imageHostSettings";

type EditorDraft = ImageHostProfileDraft & { id?: string };
type Feedback = { variant: "error" | "status"; text: string };
const emptyDraft = { name: "", url: "", authCode: "", token: "" };

export function ImageHostSettingsPanel() {
  const hintId = useId();
  const { profiles, activeProfileId } = useImageHostProfiles();
  const [draft, setDraft] = useState<EditorDraft | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const startEditing = (profile?: ImageHostProfile) => {
    setDraft(profile ?? emptyDraft);
    setFeedback(null);
  };

  const update = (field: keyof ImageHostProfileDraft, value: string) => {
    setDraft((current) => current && { ...current, [field]: value });
    setFeedback(null);
  };

  const report = (action: () => string) => {
    try {
      setFeedback({ variant: "status", text: action() });
    } catch (error) {
      setFeedback({ variant: "error", text: error instanceof Error ? error.message : "更新图床设置失败。" });
    }
  };

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    report(() => {
      const saved = saveImageHostProfile(draft, draft.id);
      const clearedCredentials = (draft.authCode.trim() && !saved.authCode) || (draft.token.trim() && !saved.token);
      setDraft(null);
      return clearedCredentials ? "图床已保存，原域名的认证信息已清除。" : "图床已保存。";
    });
  };

  const handleDelete = (profile: ImageHostProfile) => {
    if (!window.confirm(`删除图床「${profile.name}」及其认证信息？`)) return;
    report(() => {
      deleteImageHostProfile(profile.id);
      if (draft?.id === profile.id) setDraft(null);
      return "图床已删除。";
    });
  };

  return (
    <section className="image-host-settings" aria-label="图床设置">
      <p className="image-host-settings-hint">图床设置保存在当前浏览器，上传时可改选其他已保存的图床。</p>
      <ul className="image-host-settings-list" aria-label="已保存图床">
        {profiles.map((profile) => {
          const endpoint = getImageUploadEndpoint(profile.url);
          const isBuiltIn = profile.id === BUILT_IN_IMAGE_HOST_ID;
          const isActive = profile.id === activeProfileId;
          return (
            <li key={profile.id} className="image-host-settings-row">
              <div className="image-host-settings-label">
                <strong>{profile.name}</strong>
                <span>{endpoint.host}{endpoint.pathname}</span>
              </div>
              <div className="image-host-settings-row-actions">
                {isActive ? <span className="image-host-settings-active">默认</span> : (
                  <button type="button" className="saved-key-btn-action" aria-label={`将${profile.name}设为默认`} onClick={() => report(() => {
                    setActiveImageHostProfile(profile.id);
                    return "默认图床已更新。";
                  })}>设为默认</button>
                )}
                {isBuiltIn ? null : (
                  <>
                    <button type="button" className="saved-key-btn-action" aria-label={`编辑${profile.name}`} onClick={() => startEditing(profile)}>编辑</button>
                    <button type="button" className="saved-key-btn-action deactivate" aria-label={`删除${profile.name}`} onClick={() => handleDelete(profile)}>删除</button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {draft ? (
        <form className="image-host-settings-form" onSubmit={handleSave} aria-label={draft.id ? "编辑图床" : "添加图床"} noValidate>
          <label>
            图床名称（选填）
            <input type="text" value={draft.name} placeholder="例如：素材图床" onChange={(event) => update("name", event.target.value)} />
          </label>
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
            填写允许跨域上传的 HTTPS 站点地址（默认请求 /upload）或完整上传接口。
          </p>
          <label>
            图床认证码（选填）
            <input type="password" value={draft.authCode} onChange={(event) => update("authCode", event.target.value)} autoComplete="off" />
          </label>
          <label>
            图床 API Token（选填）
            <input type="password" value={draft.token} onChange={(event) => update("token", event.target.value)} autoComplete="off" />
          </label>
          <p className="image-host-settings-hint">图床需要认证时，填写认证码或有上传权限的 API Token。</p>
          <div className="image-host-settings-actions">
            <button type="button" className="secondary-submit" onClick={() => {
              setDraft(null);
              setFeedback(null);
            }}>取消</button>
            <button type="submit" className="submit-button"><Save size={17} />保存图床</button>
          </div>
        </form>
      ) : (
        <button type="button" className="secondary-submit image-host-add" onClick={() => startEditing()}>
          <Plus size={16} />添加图床
        </button>
      )}
      {feedback ? (
        <p className={`image-host-settings-${feedback.variant}`} role={feedback.variant === "error" ? "alert" : "status"}>
          {feedback.text}
        </p>
      ) : null}
    </section>
  );
}
