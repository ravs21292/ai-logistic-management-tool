const CONSUMED_QUOTE_ACTIONS_KEY = "fsm_consumed_quote_actions";
const ORCH_START_INTENT_KEY = "fsm_orch_start_intent";
const ORCH_START_LOCK_PREFIX = "fsm_orch_start_lock:";

export type OrchestrationStartIntent = {
  threadId: string;
  rawMessage: string;
  messageId?: string;
};

function orchHandledFlagKey(threadId: string) {
  return `fsm_mark_orch_consumed:${threadId}`;
}

export function allowOrchestrationStart(intent: OrchestrationStartIntent) {
  try {
    sessionStorage.setItem(ORCH_START_INTENT_KEY, JSON.stringify(intent));
  } catch {
    /* ignore */
  }
}

export function readOrchestrationStartIntent(): OrchestrationStartIntent | null {
  try {
    const raw = sessionStorage.getItem(ORCH_START_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OrchestrationStartIntent;
    if (!parsed?.threadId?.trim() || !parsed?.rawMessage?.trim()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function hasOrchestrationStartIntent(threadId: string, rawMessage: string): boolean {
  const intent = readOrchestrationStartIntent();
  if (!intent) return false;
  return intent.threadId === threadId && intent.rawMessage === rawMessage;
}

export function clearOrchestrationStartIntent() {
  try {
    sessionStorage.removeItem(ORCH_START_INTENT_KEY);
  } catch {
    /* ignore */
  }
}

/** Prevents duplicate POST /runs when React Strict Mode remounts the start page. */
export function tryAcquireOrchestrationStartLock(threadId: string): boolean {
  try {
    const key = `${ORCH_START_LOCK_PREFIX}${threadId}`;
    if (sessionStorage.getItem(key) === "1") return false;
    sessionStorage.setItem(key, "1");
    return true;
  } catch {
    return true;
  }
}

export function releaseOrchestrationStartLock(threadId: string) {
  try {
    sessionStorage.removeItem(`${ORCH_START_LOCK_PREFIX}${threadId}`);
  } catch {
    /* ignore */
  }
}

export function getConsumedQuoteActionIds(): Set<string> {
  try {
    const raw = sessionStorage.getItem(CONSUMED_QUOTE_ACTIONS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function markQuoteActionConsumed(messageId: string) {
  const set = getConsumedQuoteActionIds();
  set.add(messageId);
  sessionStorage.setItem(CONSUMED_QUOTE_ACTIONS_KEY, JSON.stringify(Array.from(set)));
}

/** Call when leaving quote orchestration so stale advisor buttons do not re-open the flow. */
export function scheduleOrchestrationActionsConsumed(threadId: string) {
  if (!threadId.trim()) return;
  sessionStorage.setItem(orchHandledFlagKey(threadId), "1");
}

export function consumeScheduledOrchestrationActions(
  threadId: string,
  messages: Array<{ id: string; role: string; actions?: Array<{ type: string }> | null }>
) {
  if (!threadId.trim()) return;
  if (sessionStorage.getItem(orchHandledFlagKey(threadId)) !== "1") return;
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    if (!m.actions?.some((a) => a.type === "open_quote_orchestration")) continue;
    markQuoteActionConsumed(m.id);
  }
  sessionStorage.removeItem(orchHandledFlagKey(threadId));
}
