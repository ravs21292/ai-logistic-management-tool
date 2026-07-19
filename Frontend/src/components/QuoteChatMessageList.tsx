import clsx from "clsx";
import type { ChatMessage } from "@/api/types";

/** Short time like WhatsApp (e.g. 10:30 am). */
function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

/**
 * WhatsApp-style thread: incoming left / outgoing right, no role prefixes (identity is in the header).
 */
export function QuoteChatMessageList({
  messages,
  currentUserId,
  variant,
}: {
  messages: ChatMessage[];
  currentUserId: string;
  variant: "teal" | "orange";
}) {
  const mine =
    variant === "teal"
      ? "bg-teal-600 text-white rounded-br-sm"
      : "bg-orange-600 text-white rounded-br-sm";
  const other = "bg-white text-slate-900 border border-slate-200 shadow-sm rounded-bl-sm";

  return (
    <div className="flex flex-col gap-1.5">
      {messages.map((m) => {
        const isMine = m.senderUserId === currentUserId;
        const time = formatTime(m.createdAt);
        return (
          <div key={m.id} className={clsx("flex w-full", isMine ? "justify-end" : "justify-start")}>
            <div
              className={clsx(
                "max-w-[min(85%,20rem)] rounded-2xl px-2.5 py-1.5 text-sm leading-snug",
                isMine ? mine : other
              )}
            >
              <p className={clsx("whitespace-pre-wrap break-words", isMine ? "text-white" : "text-slate-800")}>
                {m.body}
              </p>
              <div
                className={clsx(
                  "mt-0.5 flex justify-end gap-1 text-[11px] tabular-nums",
                  isMine ? "text-white/75" : "text-slate-400"
                )}
              >
                <span>{time}</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
