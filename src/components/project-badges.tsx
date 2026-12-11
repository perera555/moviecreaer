import { STUDIO_INFO, STYLE_LABELS, type StudioKey, type VisualStyleKey } from "@/src/server/projects/styles";

export function StudioBadge({ studio }: { studio: StudioKey }) {
  const info = STUDIO_INFO[studio];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium"
      style={{ borderColor: info.accent, color: info.accent }}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: info.accent }} />
      {info.name}
    </span>
  );
}

export function StyleLabel({ style }: { style: VisualStyleKey }) {
  return <span className="text-xs text-muted">{STYLE_LABELS[style]}</span>;
}

const STATUS_LABEL = { DRAFT: "Draft", IN_PRODUCTION: "In production", COMPLETED: "Completed", ARCHIVED: "Archived" } as const;
export function StatusBadge({ status }: { status: keyof typeof STATUS_LABEL }) {
  return <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">{STATUS_LABEL[status]}</span>;
}

export function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m}m${s ? ` ${s}s` : ""}` : `${s}s`;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
