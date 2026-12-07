import type { VoicePhase } from "@/hooks/useVoiceConversation";

type Props = {
  open: boolean;
  phase: VoicePhase;
  statusText: string;
  error: string | null;
  level: number;
  onExit: () => void;
  onRetry?: () => void;
};

function phaseAriaLabel(phase: VoicePhase): string {
  switch (phase) {
    case "listening":
      return "Listening";
    case "thinking":
      return "Thinking";
    case "speaking":
      return "Speaking";
    case "error":
      return "Try again";
    default:
      return "Voice";
  }
}

/** Ear — listening */
function EarIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-10 w-10 text-teal-600" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 12.5V10a6 6 0 0 1 12 0v1.5" />
      <path d="M18 11.5c0 2.2-1.2 4.1-3.1 5.1-.6.3-1 .9-1 1.6V19a2 2 0 0 1-4 0" />
      <path d="M9.5 11.5v1.2c0 .8.4 1.5 1.1 1.9l1.4.8" />
    </svg>
  );
}

/** Thought bubble — thinking */
function ThinkIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-10 w-10 text-amber-600" fill="currentColor" aria-hidden>
      <circle cx="8.5" cy="19.5" r="1.25" />
      <circle cx="11.25" cy="16.75" r="1.75" />
      <path d="M12.5 3.5a6.25 6.25 0 0 0-5.55 8.95 3.9 3.9 0 0 0 1.7 6.55h6.2a3.9 3.9 0 0 0 2.15-7.15A6.25 6.25 0 0 0 12.5 3.5zm-2.1 5.4a.85.85 0 1 1 0-1.7h.02a.85.85 0 0 1 0 1.7zm-.35 2.65a.85.85 0 0 1 .85-.85h2.7a.85.85 0 0 1 0 1.7h-2.7a.85.85 0 0 1-.85-.85z" />
    </svg>
  );
}

/** Speaker with waves — speaking */
function SpeakIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-10 w-10 text-sky-600" fill="currentColor" aria-hidden>
      <path d="M11.2 4.8a.9.9 0 0 0-1.5-.66L6.4 7.5H4.6A1.6 1.6 0 0 0 3 9.1v5.3c0 .88.72 1.6 1.6 1.6h1.8l3.3 3.36a.9.9 0 0 0 1.5-.66V4.8z" />
      <path d="M15.05 8.2a.75.75 0 0 1 1.06 0 4.5 4.5 0 0 1 0 6.36.75.75 0 1 1-1.06-1.06 3 3 0 0 0 0-4.24.75.75 0 0 1 0-1.06z" />
      <path d="M17.4 5.85a.75.75 0 0 1 1.06 0 7.75 7.75 0 0 1 0 10.96.75.75 0 1 1-1.06-1.06 6.25 6.25 0 0 0 0-8.84.75.75 0 0 1 0-1.06z" />
    </svg>
  );
}

function ErrorIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-10 w-10 fill-rose-600" aria-hidden>
      <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 14.25a1 1 0 1 1 1-1 1 1 0 0 1-1 1zm.75-3.75a.75.75 0 0 1-1.5 0V7.5a.75.75 0 0 1 1.5 0z" />
    </svg>
  );
}

function PhaseIcon({ phase }: { phase: VoicePhase }) {
  if (phase === "speaking") return <SpeakIcon />;
  if (phase === "thinking") return <ThinkIcon />;
  if (phase === "error") return <ErrorIcon />;
  return <EarIcon />;
}

export function VoiceConversationOverlay(props: Props) {
  if (!props.open) return null;

  const isListening = props.phase === "listening";
  const isSpeaking = props.phase === "speaking";
  const isThinking = props.phase === "thinking";
  const micPulse = Math.max(0.6, Math.min(1.4, 0.75 + props.level * 0.9));

  const ringColor = isSpeaking ? "bg-sky-400/30" : isThinking ? "bg-amber-400/30" : "bg-teal-400/30";

  return (
    <div
      className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/95"
      role="dialog"
      aria-modal="true"
      aria-label={`Voice conversation — ${phaseAriaLabel(props.phase)}`}
    >
      <style>{`
        @keyframes fsm-voice-ring {
          0% { transform: scale(0.85); opacity: 0.7; }
          100% { transform: scale(1.8); opacity: 0; }
        }
        @keyframes fsm-speak-pulse {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.08); opacity: 0.85; }
        }
      `}</style>

      <div className="flex w-full max-w-sm flex-col items-center px-6 text-center">
        <div className="relative mb-6 flex h-44 w-44 items-center justify-center">
          {(isListening || isSpeaking) && (
            <>
              <span
                className={`absolute inset-0 rounded-full ${ringColor}`}
                style={{ animation: "fsm-voice-ring 1800ms ease-out infinite" }}
              />
              <span
                className={`absolute inset-0 rounded-full ${ringColor}`}
                style={{ animation: "fsm-voice-ring 1800ms ease-out infinite", animationDelay: "600ms" }}
              />
              <span
                className={`absolute inset-0 rounded-full ${ringColor}`}
                style={{ animation: "fsm-voice-ring 1800ms ease-out infinite", animationDelay: "1200ms" }}
              />
            </>
          )}
          {isThinking && (
            <span className="absolute inset-0 rounded-full bg-amber-400/25 animate-ping" />
          )}

          <div
            className="relative z-10 flex h-28 w-28 items-center justify-center rounded-full bg-white shadow-2xl transition-transform duration-150"
            style={{
              transform: isListening ? `scale(${micPulse})` : "scale(1)",
              animation: isSpeaking ? "fsm-speak-pulse 900ms ease-in-out infinite" : undefined,
            }}
            aria-label={phaseAriaLabel(props.phase)}
          >
            <PhaseIcon phase={props.phase} />
          </div>
        </div>

        {props.error ? (
          <p className="mt-2 text-sm text-rose-300">{props.error}</p>
        ) : props.phase === "error" && props.statusText ? (
          <p className="text-base font-semibold text-white">{props.statusText}</p>
        ) : null}
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {props.phase === "error" && props.onRetry ? (
            <button
              type="button"
              onClick={props.onRetry}
              className="rounded-full bg-teal-500 px-6 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-teal-400"
            >
              Try again · listen
            </button>
          ) : null}
          <button
            type="button"
            onClick={props.onExit}
            className="rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-slate-800 shadow-lg hover:bg-slate-100"
          >
            Exit voice · back to chat
          </button>
        </div>
      </div>
    </div>
  );
}
