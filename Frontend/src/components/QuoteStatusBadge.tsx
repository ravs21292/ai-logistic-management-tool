import clsx from "clsx";

/** Mirrors backend `QuoteStatus` in `backend/src/models/Quote.ts` */
const QUOTE_STATUS_STYLES: Record<string, string> = {
  draft: "bg-slate-100 text-slate-800 ring-slate-200/80",
  submitted: "bg-sky-50 text-sky-900 ring-sky-200/90",
  quoted: "bg-violet-50 text-violet-900 ring-violet-200/90",
  accepted: "bg-emerald-50 text-emerald-900 ring-emerald-200/90",
  completed: "bg-teal-50 text-teal-900 ring-teal-200/90",
  rejected: "bg-red-50 text-red-900 ring-red-200/90",
  expired: "bg-amber-50 text-amber-950 ring-amber-200/90",
  cancelled: "bg-slate-100 text-slate-600 ring-slate-200/80",
  /** Carrier-only: quote accepted, another carrier was awarded */
  not_selected: "bg-amber-50 text-amber-950 ring-amber-200/90",
};

/** Human labels for synthetic keys not stored on the quote document */
const QUOTE_STATUS_LABELS: Record<string, string> = {
  not_selected: "Not selected",
};

const DEFAULT_STYLE = "bg-slate-50 text-slate-700 ring-slate-200/80";

const SIZE_CLASSES = {
  sm: "px-2 py-0.5 text-xs leading-tight",
  md: "px-2.5 py-1 text-sm leading-tight",
} as const;

export type QuoteStatusBadgeSize = keyof typeof SIZE_CLASSES;

export function QuoteStatusBadge({
  status,
  size = "sm",
  className,
}: {
  status: string;
  size?: QuoteStatusBadgeSize;
  className?: string;
}) {
  const key = (status ?? "").toLowerCase().trim();
  const palette = QUOTE_STATUS_STYLES[key] ?? DEFAULT_STYLE;
  const label = key ? (QUOTE_STATUS_LABELS[key] ?? key.replace(/_/g, " ")) : "—";

  return (
    <span
      className={clsx(
        "inline-flex w-fit max-w-full shrink-0 items-center justify-center whitespace-nowrap rounded-full font-medium capitalize ring-1 ring-inset",
        SIZE_CLASSES[size],
        palette,
        className
      )}
      title={label}
    >
      {label}
    </span>
  );
}
