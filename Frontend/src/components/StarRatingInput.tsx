import clsx from "clsx";

export function StarRatingInput({
  value,
  onChange,
  disabled,
  size = "md",
}: {
  value: number;
  onChange: (stars: number) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const starCls = size === "sm" ? "text-lg leading-none" : "text-2xl leading-none";
  return (
    <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="Star rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={disabled}
          aria-label={`${n} star${n === 1 ? "" : "s"}`}
          aria-pressed={value >= n}
          onClick={() => onChange(n)}
          className={clsx(
            "rounded p-0.5 transition disabled:opacity-40",
            value >= n ? "text-amber-500" : "text-slate-300 hover:text-amber-300"
          )}
        >
          <span className={starCls}>★</span>
        </button>
      ))}
    </div>
  );
}

export function StarsDisplay({ stars }: { stars: number }) {
  return (
    <span className="text-amber-500" aria-label={`${stars} out of 5 stars`}>
      {"★".repeat(stars)}
      <span className="text-slate-300">{"★".repeat(5 - stars)}</span>
    </span>
  );
}
