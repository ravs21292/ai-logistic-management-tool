import { api, authFetch } from "@/api/http";
import { getApiBaseUrl } from "@/lib/apiBaseUrl";
import type {
  ChatMessage,
  CustomerDashboardStats,
  DealRequest,
  CustomerPortalProfile,
  CustomerQuote,
  NotificationListResponse,
  Paginated,
  ShipmentTrackingSnapshot,
  AiPriceRecommendation,
  AiQuoteMatchingAssist,
  AiQuoteAssistantSessionResult,
  AiBidEvaluation,
  BidsComparisonResult,
  AssistantThread,
  AssistantMessage,
  QuoteOrchestrationRun,
  RoutePreview,
  NearbyCarrierCandidate,
  InvoiceSummary,
  CustomerQuoteChatThread,
} from "@/api/types";

export async function getCustomerProfile(): Promise<CustomerPortalProfile> {
  const { data } = await api.get<CustomerPortalProfile>("/api/v1/customer/profile");
  return data;
}

export async function updateCustomerProfile(body: Record<string, unknown>): Promise<CustomerPortalProfile> {
  const { data } = await api.patch<CustomerPortalProfile>("/api/v1/customer/profile", body);
  return data;
}

export async function changeCustomerPassword(body: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  await api.post("/api/v1/customer/change-password", body);
}

export async function getCustomerDashboard(): Promise<CustomerDashboardStats> {
  const { data } = await api.get<CustomerDashboardStats>("/api/v1/customer/dashboard");
  return data;
}

export async function listMyQuotes(page = 1, limit = 20, search?: string): Promise<Paginated<CustomerQuote>> {
  const { data } = await api.get<Paginated<CustomerQuote>>("/api/v1/customer/quotes", {
    params: { page, limit, search: search || undefined },
  });
  return data;
}

/** Reverse geocode a map pin to a short place label (city/region) for pickup/delivery area fields. */
export async function reverseGeocodePlaceName(lat: number, lng: number): Promise<string | null> {
  const { data } = await api.get<{ label: string | null }>("/api/v1/customer/geocode/reverse", {
    params: { lat, lng },
  });
  return data.label;
}

/** Forward geocode address text to coordinates (for typed pickup/delivery fields). */
export async function forwardGeocodePlace(
  query: string
): Promise<{ lat: number; lng: number; label: string } | null> {
  const q = query.trim();
  if (q.length < 2) return null;
  const { data } = await api.get<{ lat: number | null; lng: number | null; label: string | null }>(
    "/api/v1/customer/geocode/forward",
    { params: { q } }
  );
  if (data.lat == null || data.lng == null) return null;
  return { lat: data.lat, lng: data.lng, label: data.label ?? q };
}

export async function getRoutePreview(params: {
  pickupLat: number;
  pickupLng: number;
  deliveryLat: number;
  deliveryLng: number;
  pickupAt?: string;
}): Promise<RoutePreview> {
  const { data } = await api.get<RoutePreview>("/api/v1/customer/routing/preview", { params });
  return data;
}

export async function getNearbyCarriers(params: {
  pickupLat: number;
  pickupLng: number;
  radiusKm?: number;
  limit?: number;
}): Promise<{ items: NearbyCarrierCandidate[]; radiusKmUsed?: number }> {
  const { data } = await api.get<{ items: NearbyCarrierCandidate[]; radiusKmUsed?: number }>(
    "/api/v1/customer/carriers/nearby",
    { params }
  );
  return data;
}

export async function createMyQuote(body: Record<string, unknown>): Promise<CustomerQuote> {
  const { data } = await api.post<CustomerQuote>("/api/v1/customer/quotes", body);
  return data;
}

export async function getMyQuote(quoteId: string): Promise<CustomerQuote> {
  const { data } = await api.get<CustomerQuote>(`/api/v1/customer/quotes/${quoteId}`);
  return data;
}

export async function updateMyQuote(quoteId: string, body: Record<string, unknown>): Promise<CustomerQuote> {
  const { data } = await api.patch<CustomerQuote>(`/api/v1/customer/quotes/${quoteId}`, body);
  return data;
}

export async function confirmQuoteComplete(
  quoteId: string,
  body?: { rateCarrier?: { stars: number; comment?: string } }
): Promise<CustomerQuote> {
  const { data } = await api.post<CustomerQuote>(`/api/v1/customer/quotes/${quoteId}/confirm-complete`, body ?? {});
  return data;
}

export async function requestQuoteDelete(quoteId: string, reason: string): Promise<CustomerQuote> {
  const { data } = await api.post<CustomerQuote>(`/api/v1/customer/quotes/${quoteId}/delete-request`, {
    reason,
  });
  return data;
}

export async function requestQuoteEdit(
  quoteId: string,
  reason: string,
  requestedChanges?: Record<string, unknown>
): Promise<CustomerQuote> {
  const { data } = await api.post<CustomerQuote>(`/api/v1/customer/quotes/${quoteId}/edit-request`, {
    reason,
    requestedChanges,
  });
  return data;
}

export async function getCustomerNotificationsCount(): Promise<{ total: number }> {
  const { data } = await api.get<{ total: number }>("/api/v1/customer/notifications/count");
  return data;
}

export async function getCustomerNotifications(limit = 50): Promise<NotificationListResponse> {
  const { data } = await api.get<NotificationListResponse>("/api/v1/customer/notifications", {
    params: { limit },
  });
  return data;
}

export async function markCustomerNotificationRead(notificationId: string): Promise<void> {
  await api.post(`/api/v1/customer/notifications/${notificationId}/read`);
}

export async function markAllCustomerNotificationsRead(): Promise<void> {
  await api.post("/api/v1/customer/notifications/read-all");
}

export async function listCustomerQuoteChat(
  quoteId: string,
  carrierProfileId?: string
): Promise<{ items: ChatMessage[] }> {
  const { data } = await api.get<{ items: ChatMessage[] }>(`/api/v1/customer/quotes/${quoteId}/chat`, {
    params: carrierProfileId ? { carrierProfileId } : undefined,
  });
  return data;
}

export async function listCustomerQuoteChatThreads(quoteId: string): Promise<{ items: CustomerQuoteChatThread[] }> {
  const { data } = await api.get<{ items: CustomerQuoteChatThread[] }>(`/api/v1/customer/quotes/${quoteId}/chat/threads`);
  return data;
}

export async function sendCustomerQuoteChat(quoteId: string, message: string, carrierProfileId?: string) {
  await api.post(`/api/v1/customer/quotes/${quoteId}/chat`, {
    message,
    carrierProfileId,
  });
}

export async function clearCustomerQuoteChat(quoteId: string, carrierProfileId?: string) {
  await api.post(`/api/v1/customer/quotes/${quoteId}/chat/clear`, {
    carrierProfileId,
  });
}

export async function listPendingDealRequests(): Promise<{ items: DealRequest[] }> {
  const { data } = await api.get<{ items: DealRequest[] }>("/api/v1/customer/deal-requests/pending");
  return data;
}

export async function decideDealRequest(requestId: string, decision: "approve" | "reject", note?: string) {
  const { data } = await api.post(`/api/v1/customer/deal-requests/${requestId}/decision`, { decision, note });
  return data;
}

export async function getAiQuotePriceRecommendation(body: {
  pickup: { lat: number; lng: number };
  delivery: { lat: number; lng: number };
  pickupArea: string;
  deliveryArea: string;
  amount: number;
  currency: string;
  weightKg: number;
  shipmentType: string;
  vehicleType: string;
  urgencyLevel: "low" | "normal" | "high" | "critical";
  /** Planned road distance (m) from the map route preview, when loaded — keeps AI numbers aligned with the UI. */
  roadDistanceMeters?: number;
}): Promise<AiPriceRecommendation> {
  const { data } = await api.post<AiPriceRecommendation>("/api/v1/customer/ai/price-recommendation", body);
  return data;
}

export async function getAiQuoteMatchingAssist(body: {
  pickup: { lat: number; lng: number };
  delivery: { lat: number; lng: number };
  pickupArea: string;
  deliveryArea: string;
  amount: number;
  currency: string;
  weightKg: number;
  shipmentType: string;
  vehicleType: string;
  urgencyLevel: "low" | "normal" | "high" | "critical";
  roadDistanceMeters?: number;
  topCarrierCount?: number;
}): Promise<AiQuoteMatchingAssist> {
  const { data } = await api.post<AiQuoteMatchingAssist>("/api/v1/customer/ai/quote-matching-assist", body);
  return data;
}

export async function runAiQuoteAssistantSession(body: {
  pickup: { lat: number; lng: number };
  delivery: { lat: number; lng: number };
  pickupArea: string;
  deliveryArea: string;
  originSummary?: string;
  destinationSummary?: string;
  cargoDescription: string;
  pickupAt: string;
  deliveryAt: string;
  amount: number;
  currency: string;
  weightKg: number;
  shipmentType: string;
  vehicleType: string;
  urgencyLevel: "low" | "normal" | "high" | "critical";
  roadDistanceMeters?: number;
  topCarrierCount?: number;
}): Promise<AiQuoteAssistantSessionResult> {
  const { data } = await api.post<AiQuoteAssistantSessionResult>("/api/v1/customer/ai/quote-assistant/session", body);
  return data;
}

export async function approveAiQuoteAssistantSession(
  sessionId: string,
  body?: {
    pickup?: { lat: number; lng: number };
    delivery?: { lat: number; lng: number };
    pickupAt?: string;
    deliveryAt?: string;
    pickupArea?: string;
    deliveryArea?: string;
    originSummary?: string;
    destinationSummary?: string;
    cargoDescription?: string;
    weightKg?: number;
    shipmentType?: string;
    vehicleType?: string;
    urgencyLevel?: "low" | "normal" | "high" | "critical";
    amount?: number;
    currency?: string;
    notifyCarrierProfileIds?: string[];
  }
): Promise<{ quoteId: string; alreadyDispatched: boolean }> {
  const { data } = await api.post<{ quoteId: string; alreadyDispatched: boolean }>(
    `/api/v1/customer/ai/quote-assistant/session/${sessionId}/approve`,
    body ?? {}
  );
  return data;
}

export async function getAiDealRequestEvaluation(requestId: string): Promise<AiBidEvaluation> {
  const { data } = await api.get<AiBidEvaluation>(`/api/v1/customer/ai/deal-requests/${requestId}/evaluation`);
  return data;
}

export async function getPendingBidsComparison(quoteId: string): Promise<BidsComparisonResult> {
  const { data } = await api.get<BidsComparisonResult>(`/api/v1/customer/ai/quotes/${quoteId}/pending-bids-comparison`);
  return data;
}

export async function getCustomerShipmentTracking(shipmentId: string): Promise<ShipmentTrackingSnapshot> {
  const { data } = await api.get<ShipmentTrackingSnapshot>(`/api/v1/customer/shipments/${shipmentId}/tracking`);
  return data;
}

export async function listCustomerAssistantThreads(): Promise<{ items: AssistantThread[] }> {
  const { data } = await api.get<{ items: AssistantThread[] }>("/api/v1/customer/ai/assistant/threads");
  return data;
}

export async function createCustomerAssistantThread(title?: string): Promise<AssistantThread> {
  const { data } = await api.post<AssistantThread>("/api/v1/customer/ai/assistant/threads", { title });
  return data;
}

export async function deleteCustomerAssistantThread(threadId: string): Promise<void> {
  await api.delete(`/api/v1/customer/ai/assistant/threads/${threadId}`);
}

export async function updateCustomerAssistantThreadTitle(threadId: string, title: string): Promise<AssistantThread> {
  const { data } = await api.patch<AssistantThread>(`/api/v1/customer/ai/assistant/threads/${threadId}`, { title });
  return data;
}

export async function listCustomerAssistantMessages(threadId: string): Promise<{ items: AssistantMessage[] }> {
  const { data } = await api.get<{ items: AssistantMessage[] }>(`/api/v1/customer/ai/assistant/threads/${threadId}/messages`);
  return data;
}

/** Persist a short assistant line without running the LLM (e.g. after advisor-driven quote creation). */
export async function startQuoteOrchestrationRun(body: {
  threadId: string;
  rawMessage: string;
}): Promise<QuoteOrchestrationRun> {
  const { data } = await api.post<QuoteOrchestrationRun>("/api/v1/customer/ai/quote-orchestration/runs", body);
  return data;
}

/** Shipper voice mode: create the quote fully server-side from confirmed advisor details. */
export async function autoCompleteQuoteOrchestration(
  threadId: string
): Promise<{ quoteId: string | null; message: string }> {
  const { data } = await api.post<{ quoteId: string | null; message: string }>(
    "/api/v1/customer/ai/quote-orchestration/auto",
    { threadId }
  );
  return data;
}

export async function getQuoteOrchestrationRun(runId: string): Promise<QuoteOrchestrationRun> {
  const { data } = await api.get<QuoteOrchestrationRun>(`/api/v1/customer/ai/quote-orchestration/runs/${runId}`);
  return data;
}

export async function submitQuoteOrchestrationPlanner(
  runId: string,
  body: { quoteType: "normal" | "urgent" }
): Promise<QuoteOrchestrationRun> {
  const { data } = await api.post<QuoteOrchestrationRun>(
    `/api/v1/customer/ai/quote-orchestration/runs/${runId}/planner`,
    body
  );
  return data;
}

export async function submitQuoteOrchestrationLane(
  runId: string,
  body: {
    pickupArea: string;
    deliveryArea: string;
    pickupAt: string;
    pickup?: { lat: number; lng: number };
    delivery?: { lat: number; lng: number };
  }
): Promise<QuoteOrchestrationRun> {
  const { data } = await api.post<QuoteOrchestrationRun>(
    `/api/v1/customer/ai/quote-orchestration/runs/${runId}/lane`,
    body
  );
  return data;
}

export async function resumeQuoteOrchestrationRun(
  runId: string,
  body: {
    action: "approve" | "cancel";
    overrides?: Record<string, unknown>;
  }
): Promise<{
  run: QuoteOrchestrationRun;
  quoteId: string | null;
  threadMessage: string;
}> {
  const { data } = await api.post(`/api/v1/customer/ai/quote-orchestration/runs/${runId}/resume`, body);
  return data;
}

export async function appendCustomerAssistantNote(threadId: string, message: string): Promise<AssistantMessage> {
  const { data } = await api.post<AssistantMessage>(`/api/v1/customer/ai/assistant/threads/${threadId}/assistant-note`, {
    message,
  });
  return data;
}

/** Shipper voice: clear quote-wizard state so each mic session starts fresh (chat history kept). */
export async function startShipperVoiceSession(threadId: string): Promise<void> {
  await api.post(`/api/v1/customer/ai/assistant/threads/${threadId}/voice-session`);
}

export async function sendCustomerAssistantMessage(
  threadId: string,
  message: string,
  voiceMode?: boolean
): Promise<{
  userMessage: AssistantMessage;
  assistantMessage: AssistantMessage;
}> {
  const { data } = await api.post(`/api/v1/customer/ai/assistant/threads/${threadId}/messages`, {
    message,
    ...(voiceMode ? { voiceMode: true } : {}),
  });
  return data;
}

export async function streamCustomerAssistantMessage(
  threadId: string,
  message: string,
  onToken: (token: string) => void,
  voiceMode?: boolean
): Promise<{ userMessage: AssistantMessage; assistantMessage: AssistantMessage }> {
  const base = getApiBaseUrl();
  const resp = await authFetch(`${base}/api/v1/customer/ai/assistant/threads/${threadId}/messages/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(voiceMode ? { message, voiceMode: true } : { message }),
  });
  if (!resp.ok || !resp.body) {
    let messageText = `Stream failed (${resp.status})`;
    try {
      const err = (await resp.json()) as { message?: string };
      if (err.message) messageText = err.message;
    } catch {
      /* ignore */
    }
    throw new Error(messageText);
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let donePayload: { userMessage: AssistantMessage; assistantMessage: AssistantMessage } | null = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const eventLine = frame.split("\n").find((l) => l.startsWith("event:"));
      const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
      if (!eventLine || !dataLine) continue;
      const event = eventLine.slice("event:".length).trim();
      const payload = JSON.parse(dataLine.slice("data:".length).trim()) as unknown;
      if (event === "token") onToken((payload as { token: string }).token ?? "");
      if (event === "done") donePayload = payload as { userMessage: AssistantMessage; assistantMessage: AssistantMessage };
    }
  }
  if (!donePayload) throw new Error("Stream ended without final payload");
  return donePayload;
}

/** Shipper voice: speech → text (Whisper). Prefer addressHint during quote address steps. */
export async function transcribeShipperVoice(
  audioBlob: Blob,
  options?: { addressHint?: boolean }
): Promise<{ text: string }> {
  const form = new FormData();
  const ext = audioBlob.type.includes("mp4") ? "mp4" : audioBlob.type.includes("ogg") ? "ogg" : "webm";
  form.append("audio", audioBlob, `speech.${ext}`);
  if (options?.addressHint) form.append("addressHint", "true");
  const base = getApiBaseUrl();
  const resp = await authFetch(`${base}/api/v1/customer/ai/assistant/voice/transcribe`, {
    method: "POST",
    body: form,
  });
  if (!resp.ok) {
    let message = `Transcription failed (${resp.status})`;
    try {
      const err = (await resp.json()) as { message?: string };
      if (err.message) message = err.message;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return (await resp.json()) as { text: string };
}

/** Shipper voice: text → spoken audio (OpenAI TTS). Returns an object URL; caller must revoke it. */
export async function synthesizeShipperSpeech(text: string): Promise<string> {
  const base = getApiBaseUrl();
  const resp = await authFetch(`${base}/api/v1/customer/ai/assistant/voice/speak`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
  });
  if (!resp.ok) {
    let message = `Speech failed (${resp.status})`;
    try {
      const err = (await resp.json()) as { message?: string };
      if (err.message) message = err.message;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}

export async function listCustomerQuoteInvoices(quoteId: string): Promise<{ items: InvoiceSummary[] }> {
  const { data } = await api.get<{ items: InvoiceSummary[] }>(`/api/v1/customer/quotes/${quoteId}/invoices`);
  return data;
}

export async function fetchCustomerInvoicePdf(quoteId: string, invoiceId: string, download = false): Promise<Blob> {
  const { data } = await api.get<Blob>(`/api/v1/customer/quotes/${quoteId}/invoices/${invoiceId}/pdf`, {
    params: download ? { download: 1 } : undefined,
    responseType: "blob",
  });
  return data;
}
