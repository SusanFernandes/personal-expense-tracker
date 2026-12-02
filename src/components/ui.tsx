import type { Kind, Status } from "@/lib/finance";

export const STATUS_LABEL: Record<Status, string> = {
  PAID: "Paid",
  UNPAID: "Unpaid",
  RECEIVED: "Received",
  EXPECTED: "Expected",
  OPTIONAL: "Optional",
};

export const STATUS_STYLE: Record<Status, string> = {
  PAID: "bg-good-soft text-good",
  RECEIVED: "bg-good-soft text-good",
  UNPAID: "bg-warn-soft text-warn",
  EXPECTED: "bg-info-soft text-info",
  OPTIONAL: "bg-card-2 text-muted",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function KindDot({ kind }: { kind: Kind }) {
  return <span className={`inline-block h-2 w-2 rounded-full ${kind === "INCOME" ? "bg-good" : "bg-warn"}`} />;
}

type Tone = "default" | "good" | "bad" | "accent" | "warn" | "info";

const TONE_TEXT: Record<Tone, string> = {
  default: "text-fg",
  good: "text-good",
  bad: "text-bad",
  warn: "text-warn",
  info: "text-info",
  accent: "text-fg",
};
const TONE_ICON: Record<Tone, string> = {
  default: "bg-card-2 text-fg",
  good: "bg-good-soft text-good",
  bad: "bg-bad-soft text-bad",
  warn: "bg-warn-soft text-warn",
  info: "bg-info-soft text-info",
  accent: "bg-card-2 text-fg",
};

export function Stat({
  label,
  value,
  hint,
  tone = "default",
  icon,
  className = "",
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
  tone?: Tone;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`card flex min-w-0 flex-col justify-between gap-4 p-5 lg:p-6 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="text-[13px] font-medium leading-snug text-muted">{label}</div>
        {icon && (
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${TONE_ICON[tone]}`} aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <div className={`num truncate text-2xl font-bold tracking-tight sm:text-[28px] 2xl:text-[32px] ${TONE_TEXT[tone]}`}>{value}</div>
        {hint && <div className="mt-1 text-xs leading-snug text-muted">{hint}</div>}
      </div>
    </div>
  );
}
