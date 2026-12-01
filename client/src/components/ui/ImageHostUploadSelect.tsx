import type { ImageHostProfile } from "../../lib/imageHostSettings";

type Props = {
  profiles: ImageHostProfile[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
};

export function ImageHostUploadSelect({
  profiles,
  value,
  onChange,
  label = "上传到图床",
  disabled,
  className
}: Props) {
  if (profiles.length < 2) return null;

  return (
    <label className={`image-host-upload-select${className ? ` ${className}` : ""}`}>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled}>
        {profiles.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}
