import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import type { AssistantMessage, AssistantThread } from "@/api/types";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";
import { QuoteRouteMapPicker } from "@/components/QuoteRouteMapPicker";
import { VoiceConversationOverlay } from "@/components/VoiceConversationOverlay";
import {
  useVoiceConversation,
  type VoiceSendHooks,
  type VoiceSendResult,
} from "@/hooks/useVoiceConversation";
import * as customerApi from "@/api/customerApi";
import {
  clearOrchestrationStartIntent,
  consumeScheduledOrchestrationActions,
  getConsumedQuoteActionIds,
  markQuoteActionConsumed,
} from "@/lib/consumedQuoteActions";

function voiceHintsFromActions(
  actions: AssistantMessage["actions"]
): Pick<VoiceSendResult, "silent" | "readyPrompt" | "extendedSilenceMs"> {
  const vc = actions?.find((a) => a.type === "voice_control");
  if (!vc?.payload) return {};
  return {
    silent: vc.payload.silent,
    readyPrompt: vc.payload.readyPrompt,
    extendedSilenceMs: vc.payload.extendedSilenceMs,
  };
}

type Props = {
  accent: "teal" | "orange";
  title: string;
  subtitle: string;
  listThreads: () => Promise<{ items: AssistantThread[] }>;
  createThread: (title?: string) => Promise<AssistantThread>;
  deleteThread: (threadId: string) => Promise<void>;
  updateThreadTitle: (threadId: string, title: string) => Promise<AssistantThread>;
  listMessages: (threadId: string) => Promise<{ items: AssistantMessage[] }>;
  sendMessage: (
    threadId: string,
    message: string,
    voiceMode?: boolean
  ) => Promise<{ userMessage: AssistantMessage; assistantMessage: AssistantMessage }>;
  streamMessage: (
    threadId: string,
    message: string,
    onToken: (token: string) => void,
    voiceMode?: boolean
  ) => Promise<{ userMessage: AssistantMessage; assistantMessage: AssistantMessage }>;
  initialThreadId?: string;
  /** If true and no initialThreadId is provided, create and open a new thread on page load. */
  startNewThreadOnOpen?: boolean;
  /** Optional sessionStorage key used to reuse a "draft" thread between page visits. */
  draftThreadStorageKey?: string;
  /** Optional sessionStorage key to remember the last active thread between page visits. */
  activeThreadStorageKey?: string;
  /** Shipper-only: ChatGPT-like voice conversation (mic → advisor → speak). Carrier leaves this unset. */
  enableVoice?: boolean;
};

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const diffDays = Math.floor((today.getTime() - d.getTime()) / (24 * 3600 * 1000));
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString();
}

function cleanAssistantText(body: string): string {
  return body.replace(/\*\*/g, "");
}

const AUTO_QUOTE_FALLBACK_MESSAGE =
  "I have your shipment details saved, but I could not finish creating the quote just now. Would you like me to try again?";

/**
 * The advisor reads this message aloud, so only server text the API tagged `voiceSafe` may be
 * repeated — anything else could be an internal diagnostic.
 */
function autoQuoteFailureMessage(error: unknown): string {
  const details = (error as { response?: { data?: { details?: { voiceSafe?: boolean } } } })?.response?.data?.details;
  if (details?.voiceSafe !== true) return AUTO_QUOTE_FALLBACK_MESSAGE;
  return getAxiosErrorMessage(error, AUTO_QUOTE_FALLBACK_MESSAGE);
}

function getDraftThreadId(key?: string): string | null {
  if (!key) return null;
  try {
    const v = sessionStorage.getItem(key);
    return v && v.trim().length > 0 ? v : null;
  } catch {
    return null;
  }
}

function setDraftThreadId(key: string | undefined, id: string | null) {
  if (!key) return;
  try {
    if (!id) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, id);
  } catch {
    // ignore
  }
}

function getActiveThreadId(key?: string): string | null {
  if (!key) return null;
  try {
    const v = sessionStorage.getItem(key);
    return v && v.trim().length > 0 ? v : null;
  } catch {
    return null;
  }
}

function setActiveThreadIdPersisted(key: string | undefined, id: string | null) {
  if (!key) return;
  try {
    if (!id) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, id);
  } catch {
    // ignore
  }
}

export function AssistantChatPanel(props: Props) {
  const navigate = useNavigate();
  const [threads, setThreads] = useState<AssistantThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState("");
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [routePickup, setRoutePickup] = useState<{ lat: number; lng: number } | null>(null);
  const [routeDelivery, setRouteDelivery] = useState<{ lat: number; lng: number } | null>(null);
  const [routeActivePin, setRouteActivePin] = useState<"pickup" | "delivery">("pickup");
  const [showScrollToLatest, setShowScrollToLatest] = useState(false);
  const messagesViewportRef = useRef<HTMLDivElement | null>(null);
  const messagesBottomRef = useRef<HTMLDivElement | null>(null);
  const orchestrationStartedRef = useRef(new Set<string>());
  const [orchestrationLaunching, setOrchestrationLaunching] = useState(false);
  /** Bump to re-render after sessionStorage consumed-action updates. */
  const [consumedQuoteIdsVersion, setConsumedQuoteIdsVersion] = useState(0);

  const isQuoteActionConsumed = useCallback(
    (messageId: string) => {
      void consumedQuoteIdsVersion;
      return getConsumedQuoteActionIds().has(messageId);
    },
    [consumedQuoteIdsVersion]
  );
  const consumeQuoteAction = useCallback((messageId: string) => {
    markQuoteActionConsumed(messageId);
    setConsumedQuoteIdsVersion((v) => v + 1);
  }, []);

  const lastAssistantMessage = [...messages].reverse().find((m) => m.role === "assistant");
  const suggestionChips = lastAssistantMessage?.suggestions ?? [];
  const latestAssistantWithRouteActionId =
    [...messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.actions?.some((a) => a.type === "open_route_picker"))?.id ?? null;

  useEffect(() => {
    let done = false;
    (async () => {
      try {
        const data = await props.listThreads();
        if (done) return;
        setThreads(data.items);

        if (props.initialThreadId && data.items.some((t) => t.id === props.initialThreadId)) {
          setActiveThreadId(props.initialThreadId);
          return;
        }

        const rememberedActive = getActiveThreadId(props.activeThreadStorageKey);
        if (rememberedActive && data.items.some((t) => t.id === rememberedActive)) {
          setActiveThreadId(rememberedActive);
          return;
        }

        if (props.startNewThreadOnOpen) {
          const existingDraftId = getDraftThreadId(props.draftThreadStorageKey);
          if (existingDraftId && data.items.some((t) => t.id === existingDraftId)) {
            setActiveThreadId(existingDraftId);
            return;
          }
          // Only auto-create if we have nothing sensible to open.
          if (data.items.length === 0) {
            const row = await props.createThread();
            if (done) return;
            setThreads((prev) => [row, ...prev]);
            setActiveThreadId(row.id);
            setMessages([]);
            setErr(null);
            setDraftThreadId(props.draftThreadStorageKey, row.id);
            setActiveThreadIdPersisted(props.activeThreadStorageKey, row.id);
            return;
          }
        }

        if (data.items[0]) {
          setActiveThreadId(data.items[0].id);
        }
      } catch (e) {
        if (!done) setErr(getAxiosErrorMessage(e, "Failed to load assistant threads"));
      }
    })();
    return () => {
      done = true;
    };
  }, [props]);

  useEffect(() => {
    setActiveThreadIdPersisted(props.activeThreadStorageKey, activeThreadId);
  }, [activeThreadId, props.activeThreadStorageKey]);

  useEffect(() => {
    let done = false;
    if (!activeThreadId) {
      setMessages([]);
      return;
    }
    (async () => {
      try {
        const data = await props.listMessages(activeThreadId);
        if (!done) setMessages(data.items);
      } catch (e) {
        if (!done) setErr(getAxiosErrorMessage(e, "Failed to load chat messages"));
      }
    })();
    return () => {
      done = true;
    };
  }, [activeThreadId, props]);

  useEffect(() => {
    setConsumedQuoteIdsVersion((v) => v + 1);
  }, [activeThreadId]);

  useEffect(() => {
    const viewport = messagesViewportRef.current;
    if (!viewport) return;
    const gap = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    /** While streaming, stay pinned unless the user has scrolled far away from the newest tokens. */
    const stickWhileSending = loading && gap < 320;
    const stickIdle = !loading && gap < 200;
    if (!stickWhileSending && !stickIdle) return;
    const run = () => {
      const el = messagesViewportRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
    };
    requestAnimationFrame(() => {
      requestAnimationFrame(run);
    });
  }, [messages, loading]);

  useEffect(() => {
    const viewport = messagesViewportRef.current;
    if (!viewport) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = messagesViewportRef.current;
        if (!el) return;
        el.scrollTop = el.scrollHeight;
      });
    });
  }, [activeThreadId]);

  useEffect(() => {
    const viewport = messagesViewportRef.current;
    if (!viewport) return;
    const onScroll = () => {
      const distanceToBottom = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      setShowScrollToLatest(distanceToBottom > 180);
    };
    onScroll();
    viewport.addEventListener("scroll", onScroll);
    return () => {
      viewport.removeEventListener("scroll", onScroll);
    };
  }, [activeThreadId, messages.length]);

  const scrollToLatest = () => {
    const viewport = messagesViewportRef.current;
    if (!viewport) return;
    viewport.scrollTo({ top: viewport.scrollHeight, behavior: "smooth" });
  };

  const groupedThreads = useMemo(() => {
    const map = new Map<string, AssistantThread[]>();
    for (const t of threads) {
      const key = dayLabel(t.lastMessageAt);
      const arr = map.get(key) ?? [];
      arr.push(t);
      map.set(key, arr);
    }
    return Array.from(map.entries());
  }, [threads]);

  /** Only the newest orchestration offer in the thread may show its button. */
  const latestOrchestrationMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role !== "assistant") continue;
      if (m.actions?.some((a) => a.type === "open_quote_orchestration")) return m.id;
    }
    return null;
  }, [messages]);

  const activeThread = useMemo(() => threads.find((t) => t.id === activeThreadId), [threads, activeThreadId]);

  const removeThread = async (threadId: string) => {
    try {
      await props.deleteThread(threadId);
      setThreads((prev) => prev.filter((t) => t.id !== threadId));
      if (getDraftThreadId(props.draftThreadStorageKey) === threadId) {
        setDraftThreadId(props.draftThreadStorageKey, null);
      }
      if (activeThreadId === threadId) {
        const next = threads.find((t) => t.id !== threadId);
        setActiveThreadId(next?.id ?? null);
        if (!next) setMessages([]);
      }
    } catch (e) {
      setErr(getAxiosErrorMessage(e, "Failed to delete thread"));
    }
  };

  const requestThreadDelete = (threadId: string) => {
    const tone =
      props.accent === "teal"
        ? { borderColor: "#0f766e", background: "#f0fdfa", color: "#0f172a" }
        : { borderColor: "#c2410c", background: "#fff7ed", color: "#0f172a" };

    toast.message("Delete this conversation?", {
      description: "This will permanently remove the thread and all AI messages for this account.",
      style: tone,
      action: {
        label: "Delete",
        onClick: () => {
          void removeThread(threadId);
        },
      },
      cancel: {
        label: "Cancel",
        onClick: () => {
          // user cancelled
        },
      },
      duration: 8000,
    });
  };

  const startRename = (thread: AssistantThread) => {
    setEditingThreadId(thread.id);
    setEditingTitle(thread.title);
  };

  const submitRename = async (threadId: string) => {
    const title = editingTitle.trim();
    if (!title) {
      setEditingThreadId(null);
      setEditingTitle("");
      return;
    }
    try {
      const updated = await props.updateThreadTitle(threadId, title);
      setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, title: updated.title } : t)));
      setEditingThreadId(null);
      setEditingTitle("");
    } catch (e) {
      setErr(getAxiosErrorMessage(e, "Failed to rename thread"));
    }
  };

  const sendText = async (txt: string, hooks?: VoiceSendHooks): Promise<VoiceSendResult | null> => {
    if (!txt) return null;
    let tid = activeThreadId;
    const pendingAssistantId = `pending-${Date.now()}`;
    const localUserId = `local-user-${Date.now()}`;
    setLoading(true);
    setErr(null);
    try {
      if (!tid) {
        const t = await props.createThread(txt.slice(0, 50));
        tid = t.id;
        setThreads((prev) => [t, ...prev]);
        setActiveThreadId(t.id);
        setDraftThreadId(props.draftThreadStorageKey, t.id);
        setActiveThreadIdPersisted(props.activeThreadStorageKey, t.id);
      }
      const isRoutePayload = txt.startsWith("ROUTE_SELECTED:{");
      const userDisplayText = isRoutePayload ? "Route selected and shared with advisor." : txt;
      setMessages((prev) => [
        ...prev,
        { id: localUserId, role: "user", body: userDisplayText, citations: [], actions: [], createdAt: new Date().toISOString() },
        { id: pendingAssistantId, role: "assistant", body: "", citations: [], actions: [], createdAt: new Date().toISOString() },
      ]);
      setInput("");
      requestAnimationFrame(() => {
        const v = messagesViewportRef.current;
        if (v) v.scrollTop = v.scrollHeight;
      });
      const isVoice = Boolean(hooks?.voiceMode);
      let streamedBody = "";
      const reply = await props.streamMessage(
        tid!,
        txt,
        (token) => {
          streamedBody += token;
          setMessages((prev) =>
            prev.map((m) => (m.id === pendingAssistantId ? { ...m, body: `${m.body}${token}` } : m))
          );
          hooks?.onAssistantPartial?.(cleanAssistantText(streamedBody));
        },
        isVoice
      );
      setMessages((prev) =>
        prev.map((m) =>
          m.id === localUserId
            ? reply.userMessage
            : m.id === pendingAssistantId
              ? { ...reply.assistantMessage, body: reply.assistantMessage.body }
              : m
        )
      );
      setErr(null);
      setThreads((prev) =>
        prev.map((t) => (t.id === tid ? { ...t, lastMessageAt: new Date().toISOString(), title: t.title || txt.slice(0, 50) } : t))
      );
      const actions = reply.assistantMessage.actions ?? [];
      const autoCreateAction = actions.find(
        (a) => a.type === "open_quote_orchestration" && a.payload?.autoCreate
      );

      // Voice mode: finish the quote fully server-side (no screen, no button) and speak the result.
      if (isVoice && autoCreateAction) {
        const quoteThreadId = autoCreateAction.payload?.threadId ?? tid!;
        consumeQuoteAction(reply.assistantMessage.id);
        try {
          const auto = await customerApi.autoCompleteQuoteOrchestration(quoteThreadId);
          setMessages((prev) => [
            ...prev,
            {
              id: `auto-${Date.now()}`,
              role: "assistant",
              body: auto.message,
              citations: [],
              actions: [],
              createdAt: new Date().toISOString(),
            },
          ]);
          setThreads((prev) =>
            prev.map((t) => (t.id === tid ? { ...t, lastMessageAt: new Date().toISOString() } : t))
          );
          return { assistantText: auto.message, pauseForUiAction: false, replaceSpeech: true };
        } catch (autoErr) {
          const msg = autoQuoteFailureMessage(autoErr);
          setMessages((prev) => [
            ...prev,
            {
              id: `auto-err-${Date.now()}`,
              role: "assistant",
              body: msg,
              citations: [],
              actions: [],
              createdAt: new Date().toISOString(),
            },
          ]);
          return { assistantText: msg, pauseForUiAction: false, replaceSpeech: true };
        }
      }

      const pauseForUiAction =
        !isVoice &&
        actions.some(
          (a) =>
            a.type === "open_quote_orchestration" ||
            a.type === "open_quote_form" ||
            a.type === "open_route_picker"
        );
      return {
        assistantText: cleanAssistantText(reply.assistantMessage.body ?? ""),
        pauseForUiAction,
        ...voiceHintsFromActions(actions),
      };
    } catch (e) {
      try {
        const fallback = await props.sendMessage(tid!, txt, Boolean(hooks?.voiceMode));
        setMessages((prev) =>
          prev.map((m) =>
            m.id === localUserId
              ? fallback.userMessage
              : m.id === pendingAssistantId
                ? fallback.assistantMessage
                : m
          )
        );
        setErr(null);
        toast.message("Message sent via fallback mode.");
        const actions = fallback.assistantMessage.actions ?? [];
        const isVoice = Boolean(hooks?.voiceMode);
        const autoCreateAction = actions.find(
          (a) => a.type === "open_quote_orchestration" && a.payload?.autoCreate
        );
        if (isVoice && autoCreateAction) {
          const quoteThreadId = autoCreateAction.payload?.threadId ?? tid!;
          consumeQuoteAction(fallback.assistantMessage.id);
          try {
            const auto = await customerApi.autoCompleteQuoteOrchestration(quoteThreadId);
            setMessages((prev) => [
              ...prev,
              {
                id: `auto-${Date.now()}`,
                role: "assistant",
                body: auto.message,
                citations: [],
                actions: [],
                createdAt: new Date().toISOString(),
              },
            ]);
            return { assistantText: auto.message, pauseForUiAction: false, replaceSpeech: true };
          } catch (autoErr) {
            const msg = autoQuoteFailureMessage(autoErr);
            return { assistantText: msg, pauseForUiAction: false, replaceSpeech: true };
          }
        }
        const pauseForUiAction =
          !isVoice &&
          actions.some(
            (a) =>
              a.type === "open_quote_orchestration" ||
              a.type === "open_quote_form" ||
              a.type === "open_route_picker"
          );
        return {
          assistantText: cleanAssistantText(fallback.assistantMessage.body ?? ""),
          pauseForUiAction,
          ...voiceHintsFromActions(actions),
        };
      } catch (fallbackErr) {
        setErr(getAxiosErrorMessage(fallbackErr, "Failed to send message"));
        return null;
      }
    } finally {
      setLoading(false);
    }
  };

  const voice = useVoiceConversation({
    enabled: Boolean(props.enableVoice),
    sendText,
  });

  /** Leave voice mode whenever the active conversation changes (switch / new / delete). */
  const voiceThreadIdRef = useRef(activeThreadId);
  useEffect(() => {
    if (voiceThreadIdRef.current === activeThreadId) return;
    voiceThreadIdRef.current = activeThreadId;
    voice.exitVoice();
  }, [activeThreadId, voice.exitVoice]);

  const selectThread = (threadId: string) => {
    if (threadId === activeThreadId) {
      voice.exitVoice();
      return;
    }
    setActiveThreadId(threadId);
  };

  const createNewThread = async () => {
    // Always leave voice first so New chat never stays trapped under the overlay.
    const wasVoiceActive = voice.active;
    voice.exitVoice();
    if (activeThreadId && messages.length === 0) {
      // If voice was covering an empty chat, closing it is enough — don't spam the toast.
      if (!wasVoiceActive) toast.message("You are already in a new conversation.");
      return;
    }
    try {
      const row = await props.createThread();
      setThreads((prev) => [row, ...prev]);
      setActiveThreadId(row.id);
      setMessages([]);
      setErr(null);
      setDraftThreadId(props.draftThreadStorageKey, row.id);
      setActiveThreadIdPersisted(props.activeThreadStorageKey, row.id);
    } catch (e) {
      setErr(getAxiosErrorMessage(e, "Failed to create chat thread"));
    }
  };

  const goQuoteOrchestration = useCallback(
    async (action: NonNullable<AssistantMessage["actions"]>[number], messageId: string) => {
      if (action.type !== "open_quote_orchestration") return;
      if (!action.payload?.rawMessage || !action.payload?.threadId) return;
      if (orchestrationStartedRef.current.has(messageId)) return;
      if (isQuoteActionConsumed(messageId)) return;
      orchestrationStartedRef.current.add(messageId);
      setOrchestrationLaunching(true);
      try {
        const created = await customerApi.startQuoteOrchestrationRun({
          threadId: action.payload.threadId,
          rawMessage: action.payload.rawMessage,
        });
        markQuoteActionConsumed(messageId);
        clearOrchestrationStartIntent();
        navigate(`/shipper/quotes/orchestrate/${created.id}`, {
          state: {
            advisorThreadId: action.payload.threadId,
            orchestrationMessageId: messageId,
          },
        });
      } catch (e) {
        orchestrationStartedRef.current.delete(messageId);
        const msg = getAxiosErrorMessage(e, "Could not start quote orchestration");
        setErr(msg);
        toast.error(msg);
      } finally {
        setOrchestrationLaunching(false);
      }
    },
    [navigate, isQuoteActionConsumed]
  );

  const goAdvisorQuoteForm = useCallback(
    (action: NonNullable<AssistantMessage["actions"]>[number], messageId: string) => {
      if (action.type !== "open_quote_form") return;
      if (!action.payload?.prefill) return;
      consumeQuoteAction(messageId);
      navigate("/shipper/quotes/new", {
        state: {
          advisorSource: action.payload.source,
          advisorThreadId: action.payload.threadId,
          advisorActionMessageId: messageId,
          advisorPrefill: action.payload.prefill,
          advisorAutoRunAiAgent: action.payload.autoRunAiAgent,
          advisorFullAutomate: action.payload.advisorFullAutomate,
        },
      });
    },
    [navigate, consumeQuoteAction]
  );

  useEffect(() => {
    if (props.accent !== "teal" || !activeThreadId) return;
    consumeScheduledOrchestrationActions(activeThreadId, messages);
    setConsumedQuoteIdsVersion((v) => v + 1);
  }, [props.accent, activeThreadId, messages]);

  const shouldShowQuoteAction = useCallback(
    (message: AssistantMessage, action: NonNullable<AssistantMessage["actions"]>[number]) => {
      // Voice auto-create actions must never show a button or open the orchestration screen.
      if (action.payload?.autoCreate) return false;
      if (action.type === "open_quote_orchestration" && message.id !== latestOrchestrationMessageId) {
        return false;
      }
      if (
        isQuoteActionConsumed(message.id) &&
        (action.type === "open_quote_form" || action.type === "open_quote_orchestration")
      ) {
        return false;
      }
      return true;
    },
    [latestOrchestrationMessageId, isQuoteActionConsumed]
  );

  const onSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = input.trim();
    await sendText(txt);
  };

  const onAssistantAction = (action: NonNullable<AssistantMessage["actions"]>[number], messageId: string) => {
    if (action.type === "open_route_picker") return;
    if (action.type === "open_quote_orchestration") {
      if (action.payload?.autoCreate) return; // voice-only; never navigate
      void goQuoteOrchestration(action, messageId);
      return;
    }
    if (action.type !== "open_quote_form") return;
    if (!action.payload?.prefill) return;
    goAdvisorQuoteForm(action, messageId);
  };

  const submitRouteSelection = async () => {
    if (!routePickup || !routeDelivery) {
      toast.error("Select both pickup and delivery points.");
      return;
    }
    let pickupArea = `Lat ${routePickup.lat.toFixed(5)}, Lng ${routePickup.lng.toFixed(5)}`;
    let deliveryArea = `Lat ${routeDelivery.lat.toFixed(5)}, Lng ${routeDelivery.lng.toFixed(5)}`;
    try {
      const [pickupLabel, deliveryLabel] = await Promise.all([
        customerApi.reverseGeocodePlaceName(routePickup.lat, routePickup.lng),
        customerApi.reverseGeocodePlaceName(routeDelivery.lat, routeDelivery.lng),
      ]);
      if (pickupLabel?.trim()) pickupArea = pickupLabel.trim();
      if (deliveryLabel?.trim()) deliveryArea = deliveryLabel.trim();
    } catch {
      // keep lat/lng fallback labels if geocoding fails
    }
    const payload = `ROUTE_SELECTED:${JSON.stringify({
      pickup: routePickup,
      delivery: routeDelivery,
      pickupArea,
      deliveryArea,
    })}`;
    await sendText(payload);
  };

  const accentBtn =
    props.accent === "teal"
      ? "bg-teal-600 hover:bg-teal-700 focus:ring-teal-200"
      : "bg-orange-600 hover:bg-orange-700 focus:ring-orange-200";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">{props.title}</h1>
        <p className="text-sm text-slate-600">{props.subtitle}</p>
      </div>
      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
      {/*
        Narrow main column: use sm (640px) so threads + chat sit side-by-side inside typical portal content widths.
        Below sm: stack with chat first (flex-col-reverse) and a short thread strip at the bottom.
      */}
      <div className="flex min-h-0 flex-col-reverse gap-3 max-sm:h-[min(calc(100dvh_-_9.5rem),900px)] max-sm:min-h-[420px] sm:grid sm:h-[min(76dvh,780px)] sm:min-h-[480px] sm:max-h-[min(820px,90dvh)] sm:grid-cols-[minmax(200px,260px)_minmax(0,1fr)] sm:items-stretch">
        <aside className="relative z-40 flex min-h-0 max-h-[min(240px,36vh)] flex-shrink-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:h-full sm:max-h-none sm:shrink-0 sm:overflow-hidden">
          <p className="mb-2 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:hidden">
            Conversations
          </p>
          <button
            onClick={createNewThread}
            className={`mb-3 w-full shrink-0 rounded-md px-3 py-2 text-sm font-medium text-white focus:ring-2 ${accentBtn}`}
          >
            New chat
          </button>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1">
            {groupedThreads.map(([day, rows]) => (
              <div key={day} className="space-y-1">
                <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{day}</div>
                {rows.map((t) => (
                  <div
                    key={t.id}
                    className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-sm ${
                      activeThreadId === t.id ? "bg-slate-100 text-slate-900" : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {editingThreadId === t.id ? (
                      <input
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onBlur={() => void submitRename(t.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void submitRename(t.id);
                          }
                          if (e.key === "Escape") {
                            setEditingThreadId(null);
                            setEditingTitle("");
                          }
                        }}
                        autoFocus
                        className="flex-1 rounded border border-slate-300 px-1.5 py-0.5 text-sm"
                      />
                    ) : (
                      <button onClick={() => selectThread(t.id)} className="flex-1 truncate text-left font-medium">
                        {t.title}
                      </button>
                    )}
                    <button
                      onClick={() => startRename(t)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-700"
                      title="Rename thread"
                      aria-label="Rename thread"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                        <path d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zm2.92 2.33H5v-.92l8.06-8.06.92.92L5.92 19.58zM20.7 7.04a1 1 0 0 0 0-1.41L18.37 3.3a1 1 0 0 0-1.41 0l-1.5 1.5 3.75 3.75 1.49-1.51z" />
                      </svg>
                    </button>
                    <button
                      onClick={() => requestThreadDelete(t.id)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-red-600"
                      title="Delete thread"
                      aria-label="Delete thread"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                        <path d="M9 3h6l1 2h4v2H4V5h4l1-2zm1 6h2v9h-2V9zm4 0h2v9h-2V9zM6 9h2v9H6V9z" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </aside>
        <section className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm sm:h-full">
          <VoiceConversationOverlay
            open={Boolean(props.enableVoice) && voice.active}
            phase={voice.phase}
            statusText={voice.statusText}
            error={voice.error}
            level={voice.level}
            onExit={voice.exitVoice}
            onRetry={voice.retryListening}
          />
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/90 px-3 py-2 sm:hidden">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Active thread</div>
              <div className="truncate text-sm font-medium text-slate-900">{activeThread?.title ?? "New chat"}</div>
            </div>
            <span className="shrink-0 text-[10px] font-medium text-slate-500" title="Thread list is below the chat">
              Threads below
            </span>
          </div>
          <div ref={messagesViewportRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-4 overscroll-contain">
            {messages.length === 0 ? (
              <p className="text-sm text-slate-500">Start a conversation. Context is remembered in this thread.</p>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${m.role === "user" ? "ml-auto bg-slate-900 text-white" : "bg-slate-100 text-slate-800"}`}>
                  {m.role === "assistant" &&
                  m.id === latestAssistantWithRouteActionId ? (
                    <p className="whitespace-pre-wrap">Step 1: Select pickup and delivery points on map, then click "Use selected route".</p>
                  ) : (
                    <p className="whitespace-pre-wrap">{m.role === "assistant" ? cleanAssistantText(m.body) : m.body}</p>
                  )}
                  {m.role === "assistant" &&
                  m.id === latestAssistantWithRouteActionId ? (
                    <div className="mt-2 rounded-md border border-slate-200 bg-white p-2">
                      <p className="mb-1 text-xs font-medium text-slate-700">Select pickup and delivery points</p>
                      <QuoteRouteMapPicker
                        pickup={routePickup}
                        delivery={routeDelivery}
                        interactive
                        heightClass="h-[220px]"
                        activePin={routeActivePin}
                        onActivePinChange={setRouteActivePin}
                        onPlace={(which, pt) => {
                          if (which === "pickup") setRoutePickup(pt);
                          else setRouteDelivery(pt);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void submitRouteSelection()}
                        className={`mt-2 rounded-md px-3 py-1.5 text-xs font-medium text-white ${accentBtn}`}
                      >
                        Use selected route
                      </button>
                    </div>
                  ) : null}
                  {m.role === "assistant" && (m.actions?.length ?? 0) > 0 ? (
                    <div className="mt-2">
                      {m.actions
                        ?.filter((a) => a.type !== "open_route_picker" && a.type !== "voice_control")
                        .map((a, idx) =>
                          !shouldShowQuoteAction(m, a) ? null : (
                            <div key={`${a.type}-${idx}`} className="space-y-2">
                              {props.accent === "teal" &&
                              a.type === "open_quote_orchestration" &&
                              orchestrationLaunching &&
                              latestOrchestrationMessageId === m.id ? (
                                <div className="rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-slate-800">
                                  <p>
                                    Starting <strong>quote orchestration</strong>…
                                  </p>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onAssistantAction(a, m.id)}
                                  className={`rounded-md px-3 py-1.5 text-xs font-medium text-white ${accentBtn}`}
                                >
                                  {a.label}
                                </button>
                              )}
                            </div>
                          )
                        )}
                    </div>
                  ) : null}
                </div>
              ))
            )}
            <div ref={messagesBottomRef} />
          </div>
          {showScrollToLatest ? (
            <button
              type="button"
              onClick={scrollToLatest}
              className={`absolute bottom-20 right-4 rounded-full px-3 py-1.5 text-xs font-medium text-white shadow-md focus:ring-2 ${accentBtn}`}
              title="Scroll to latest"
            >
              Latest
            </button>
          ) : null}
          <form onSubmit={onSend} className="border-t border-slate-200 p-3">
            {suggestionChips.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {suggestionChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      void sendText(chip);
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask a question..."
                disabled={voice.active}
                className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-400 disabled:bg-slate-50"
              />
              {props.enableVoice ? (
                <button
                  type="button"
                  onClick={() => {
                    void (async () => {
                      // Shipper voice: always start a fresh quote-advisor session on this thread
                      // so opening an old chat does not resume prior pickup/delivery confirmation.
                      if (activeThreadId) {
                        try {
                          await customerApi.startShipperVoiceSession(activeThreadId);
                        } catch (e) {
                          toast.error(getAxiosErrorMessage(e, "Could not start a fresh voice session."));
                          return;
                        }
                      }
                      await voice.startVoice();
                    })();
                  }}
                  disabled={loading || voice.active}
                  className="rounded-md border border-teal-600 bg-teal-50 px-3 py-2 text-teal-800 hover:bg-teal-100 focus:ring-2 focus:ring-teal-500 disabled:opacity-60"
                  title="Talk with logistics advisor"
                  aria-label="Start voice conversation"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
                    <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z" />
                  </svg>
                </button>
              ) : null}
              <button
                type="submit"
                disabled={loading || voice.active}
                className={`rounded-md px-4 py-2 text-sm font-medium text-white focus:ring-2 disabled:opacity-60 ${accentBtn}`}
              >
                {loading ? "Sending..." : "Send"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
