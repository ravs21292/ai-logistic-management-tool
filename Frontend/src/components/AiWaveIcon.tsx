import clsx from "clsx";

export function AiWaveIcon({
  accent,
  size = "lg",
  working = false,
  className,
}: {
  accent: "teal" | "orange";
  size?: "md" | "lg" | "xl" | "xxl";
  working?: boolean;
  className?: string;
}) {
  const sizeCls =
    size === "xxl"
      ? "h-16 w-16 [&_.ai-wave-icon__emoji]:text-[2.4rem]"
      : size === "xl"
      ? "h-10 w-10 [&_.ai-wave-icon__emoji]:text-[1.5rem]"
      : size === "lg"
        ? "h-8 w-8 [&_.ai-wave-icon__emoji]:text-[1.2rem]"
        : "h-5 w-5";
  return (
    <span
      aria-hidden="true"
      className={clsx(
        "ai-wave-icon",
        sizeCls,
        working && "ai-wave-icon--working",
        accent === "teal" ? "ai-wave-icon--teal" : "ai-wave-icon--orange",
        className
      )}
    >
      <span className="ai-wave-icon__emoji">🤖</span>
    </span>
  );
}
