import { CloudUpload, Loader2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect } from "react";
import { useImageHostProfiles } from "../../hooks/useImageHostUploadSelection";
import type { ImageHostSettings } from "../../lib/imageHostConfig";

type Props = {
  label: string;
  busy: boolean;
  onUpload: (settings?: ImageHostSettings) => void;
  onMenuOpenChange?: (open: boolean) => void;
  className?: string;
  iconSize?: number;
};

export function ImageHostUploadAction({ label, busy, onUpload, onMenuOpenChange, className, iconSize = 18 }: Props) {
  const { profiles, activeProfileId } = useImageHostProfiles();
  const hasChoices = profiles.length > 1;
  useEffect(() => {
    if (!hasChoices) onMenuOpenChange?.(false);
  }, [hasChoices, onMenuOpenChange]);

  const icon = busy
    ? <Loader2 className="spin" size={iconSize} aria-hidden="true" />
    : <CloudUpload size={iconSize} aria-hidden="true" />;

  if (!hasChoices) {
    return (
      <button type="button" className={className} title={label} aria-label={label} disabled={busy} onClick={() => onUpload()}>
        {icon}
      </button>
    );
  }

  return (
    <DropdownMenu.Root modal={false} onOpenChange={onMenuOpenChange}>
      <DropdownMenu.Trigger asChild>
        <button type="button" className={className} title={label} aria-label={label} disabled={busy}>{icon}</button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="preview-download-menu preview-task-menu image-host-upload-menu"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label="选择上传图床"
          onEscapeKeyDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <DropdownMenu.Label className="preview-download-menu-heading">选择上传图床</DropdownMenu.Label>
          {profiles.map((profile) => (
            <DropdownMenu.Item
              key={profile.id}
              className="preview-download-menu-item"
              onSelect={() => onUpload(profile)}
            >
              <span className="image-host-upload-menu-name">{profile.name}</span>
              {profile.id === activeProfileId ? <small>默认</small> : null}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
