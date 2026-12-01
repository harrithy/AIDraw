import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { ImageHostProfile } from "../../lib/imageHostSettings";

type Props = {
  profiles: ImageHostProfile[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
};

export function ReferenceImageHostMenu({ profiles, value, onChange, disabled }: Props) {
  if (profiles.length < 2) return null;
  const selected = profiles.find((profile) => profile.id === value);
  const currentHost = selected ? `当前图床：${selected.name}` : undefined;

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="reference-host-trigger"
          aria-label="选择参考图上传图床"
          aria-description={currentHost}
          title={currentHost}
          disabled={disabled}
        >
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="preview-download-menu reference-host-menu"
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onClick={(event) => event.stopPropagation()}
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          <DropdownMenu.Label className="preview-download-menu-heading">上传参考图到</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={value} onValueChange={onChange}>
            {profiles.map(({ id, name }) => (
              <DropdownMenu.RadioItem key={id} value={id} className="preview-download-menu-item">
                <span>{name}</span>
                <DropdownMenu.ItemIndicator>
                  <Check size={14} aria-hidden="true" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
