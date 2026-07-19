import { useEffect, useState } from "react";
import * as customerApi from "@/api/customerApi";
import type { AssistantMessage } from "@/api/types";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";

function cleanAssistantText(body: string): string {
  return body.replace(/\*\*/g, "");
}

function isOutOfScopeReply(body: string): boolean {
  const t = body.toLowerCase();
  return t.includes("i can help only with freight and logistics topics in this platform");
}

export function CustomerFaqPage() {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suggestionChips = [
    "How do I create a better quote request?",
    "How should I evaluate a carrier deal request?",
    "What data improves price guidance accuracy?",
  ];
  const lastAssistantMessage = [...messages].reverse().find((m) => m.role === "assistant");
  const showSuggestionChips = Boolean(lastAssistantMessage && isOutOfScopeReply(lastAssistantMessage.body));

  useEffect(() => {
    const saved = sessionStorage.getItem("customer_faq_thread_id");
    if (saved) setThreadId(saved);
  }, []);

  async function ensureThread(): Promise<string> {
    if (threadId) return threadId;
    const created = await customerApi.createCustomerAssistantThread("Shipper FAQ chat");
    setThreadId(created.id);
    sessionStorage.setItem("customer_faq_thread_id", created.id);
    return created.id;
  }

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const q = question.trim();
    if (q.length < 3) {
      setError("Please enter at least 3 characters.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const currentThreadId = await ensureThread();
      const localUserId = `local-user-${Date.now()}`;
      const pendingAssistantId = `pending-assistant-${Date.now()}`;

      setMessages((prev) => [
        ...prev,
        { id: localUserId, role: "user", body: q, citations: [], createdAt: new Date().toISOString() },
        { id: pendingAssistantId, role: "assistant", body: "", citations: [], createdAt: new Date().toISOString() },
      ]);
      setQuestion("");

      const out = await customerApi.streamCustomerAssistantMessage(currentThreadId, q, (token) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === pendingAssistantId ? { ...m, body: `${m.body}${token}` } : m))
        );
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === localUserId
            ? out.userMessage
            : m.id === pendingAssistantId
              ? { ...out.assistantMessage, body: out.assistantMessage.body }
              : m
        )
      );
    } catch (err) {
      setError(getAxiosErrorMessage(err, "Failed to get FAQ answer"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">Shipper help center</h1>
        <p className="text-sm text-slate-600">
          Ask process questions about quoting, approvals, and shipment workflow.
        </p>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="h-[420px] space-y-2 overflow-y-auto p-4">
          {messages.length === 0 ? (
            <p className="text-sm text-slate-500">Start by asking a question like &quot;What is FTL?&quot;</p>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[88%] rounded-2xl px-3 py-2 text-sm ${
                  m.role === "user" ? "ml-auto bg-teal-600 text-white" : "bg-slate-100 text-slate-800"
                }`}
              >
                <p className="whitespace-pre-wrap">{m.role === "assistant" ? cleanAssistantText(m.body) : m.body}</p>
              </div>
            ))
          )}
        </div>
        <form onSubmit={submit} className="border-t border-slate-200 p-3">
          {showSuggestionChips && (
            <div className="mb-2 flex flex-wrap gap-2">
              {suggestionChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setQuestion(chip)}
                  className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs text-teal-800 hover:bg-teal-100"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Type your FAQ question..."
              className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex rounded-md bg-teal-600 px-3 py-2 text-sm font-medium text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Streaming..." : "Send"}
            </button>
          </div>
        </form>
      </section>

      {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
    </div>
  );
}
