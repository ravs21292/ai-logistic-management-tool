import { api } from "@/api/http";
import { getApiBaseUrl } from "@/lib/apiBaseUrl";
import type {
  CarrierPricingInsight,
  CarrierShipment,
  ChatMessage,
  CustomerQuote,
  AiFaqResponse,
  AssistantThread,
  AssistantMessage,
  NotificationListResponse,
  Paginated,
  ShipmentTrackingSnapshot,
  FuelStationsResponse,
  RoutePreview,
  InvoiceSummary,
} from "@/api/types";

export async function getCarrierProfile() {
  const { data } = await api.get("/api/v1/carrier/profile");
  return data;
}

export async function updateCarrierProfile(body: Record<string, unknown>) {
  const { data } = await api.patch("/api/v1/carrier/profile", body);
  return data;
}

export async function changeCarrierPassword(body: { currentPassword: string; newPassword: string }) {
  await api.post("/api/v1/carrier/change-password", body);
}

export async function searchCarrierQuotes(params: {
  page?: number;
  limit?: number;
  /** Search only within quotes already visible to this carrier (route text + cargo). */
  search?: string;
  origin?: string;
  destination?: string;
  minAmount?: number;
  maxAmount?: number;
}): Promise<Paginated<CustomerQuote>> {
  const { data } = await api.get<Paginated<CustomerQuote>>("/api/v1/carrier/quotes", { params });
  return data;
}

export async function getCarrierQuote(quoteId: string): Promise<CustomerQuote> {
  const { data } = await api.get<CustomerQuote>(`/api/v1/carrier/quotes/${quoteId}`);
  return data;
}

export async function getCarrierRoutePreview(params: {
  pickupLat: number;
  pickupLng: number;
  deliveryLat: number;
  deliveryLng: number;
  pickupAt?: string;
}): Promise<RoutePreview> {
  const { data } = await api.get<RoutePreview>("/api/v1/carrier/routing/preview", { params });
  return data;
}

/** ML fair-price band (same engine as shipper advisory). Requires full cargo fields on the quote. */
export async function getCarrierQuotePricingInsight(quoteId: string): Promise<CarrierPricingInsight> {
  const { data } = await api.get<CarrierPricingInsight>(`/api/v1/carrier/quotes/${quoteId}/pricing-insight`);
  return data;
}

export async function listCarrierQuoteChat(quoteId: string): Promise<{ items: ChatMessage[] }> {
  const { data } = await api.get<{ items: ChatMessage[] }>(`/api/v1/carrier/quotes/${quoteId}/chat`);
  return data;
}

export async function sendCarrierQuoteChat(quoteId: string, message: string) {
  await api.post(`/api/v1/carrier/quotes/${quoteId}/chat`, { message });
}

export async function clearCarrierQuoteChat(quoteId: string) {
  await api.post(`/api/v1/carrier/quotes/${quoteId}/chat/clear`);
}

export async function createCarrierDealRequest(quoteId: string, body: Record<string, unknown>) {
  const { data } = await api.post(`/api/v1/carrier/quotes/${quoteId}/deal-requests`, body);
  return data;
}

export async function listCarrierShipments(params?: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<{ items: CarrierShipment[]; page: number; limit: number; total: number; totalPages: number }> {
  const { data } = await api.get<{ items: CarrierShipment[]; page: number; limit: number; total: number; totalPages: number }>(
    "/api/v1/carrier/shipments",
    { params }
  );
  return data;
}

export async function getCarrierShipmentsSummary(): Promise<{
  total: number;
  inProgress: number;
  completed: number;
  totalRevenue: number;
}> {
  const { data } = await api.get<{
    total: number;
    inProgress: number;
    completed: number;
    totalRevenue: number;
  }>(
    "/api/v1/carrier/shipments/summary"
  );
  return data;
}

export async function startCarrierShipment(shipmentId: string) {
  await api.post(`/api/v1/carrier/shipments/${shipmentId}/start`);
}

export async function deliverCarrierShipment(shipmentId: string) {
  await api.post(`/api/v1/carrier/shipments/${shipmentId}/deliver`);
}

export async function rateShipperOnShipment(shipmentId: string, body: { stars: number; comment?: string }) {
  await api.post(`/api/v1/carrier/shipments/${shipmentId}/rate-shipper`, body);
}

export async function skipShipperRatingOnShipment(shipmentId: string) {
  await api.post(`/api/v1/carrier/shipments/${shipmentId}/skip-rate-shipper`);
}

export async function getCarrierShipmentTracking(shipmentId: string): Promise<ShipmentTrackingSnapshot> {
  const { data } = await api.get<ShipmentTrackingSnapshot>(`/api/v1/carrier/shipments/${shipmentId}/tracking`);
  return data;
}

export async function getCarrierFuelStationsForShipment(
  shipmentId: string,
  params?: { radiusMeters?: number; sampleSpacingMeters?: number }
): Promise<FuelStationsResponse> {
  const { data } = await api.get<FuelStationsResponse>(`/api/v1/carrier/shipments/${shipmentId}/fuel-stations`, {
    params,
  });
  return data;
}

export async function postCarrierShipmentLocation(
  shipmentId: string,
  body: { lat: number; lng: number; accuracy?: number; source?: "gps" | "manual" }
): Promise<void> {
  await api.post(`/api/v1/carrier/shipments/${shipmentId}/location`, body);
}

export async function getCarrierNotificationsCount(): Promise<{ total: number }> {
  const { data } = await api.get<{ total: number }>("/api/v1/carrier/notifications/count");
  return data;
}

export async function getCarrierNotifications(limit = 50): Promise<NotificationListResponse> {
  const { data } = await api.get<NotificationListResponse>("/api/v1/carrier/notifications", { params: { limit } });
  return data;
}

export async function markCarrierNotificationRead(notificationId: string) {
  await api.post(`/api/v1/carrier/notifications/${notificationId}/read`);
}

export async function markAllCarrierNotificationsRead() {
  await api.post("/api/v1/carrier/notifications/read-all");
}

export async function askCarrierFaq(question: string): Promise<AiFaqResponse> {
  const { data } = await api.post<AiFaqResponse>("/api/v1/carrier/ai/faq", { question });
  return data;
}

export async function listCarrierAssistantThreads(): Promise<{ items: AssistantThread[] }> {
  const { data } = await api.get<{ items: AssistantThread[] }>("/api/v1/carrier/ai/assistant/threads");
  return data;
}

export async function createCarrierAssistantThread(title?: string): Promise<AssistantThread> {
  const { data } = await api.post<AssistantThread>("/api/v1/carrier/ai/assistant/threads", { title });
  return data;
}

export async function deleteCarrierAssistantThread(threadId: string): Promise<void> {
  await api.delete(`/api/v1/carrier/ai/assistant/threads/${threadId}`);
}

export async function updateCarrierAssistantThreadTitle(threadId: string, title: string): Promise<AssistantThread> {
  const { data } = await api.patch<AssistantThread>(`/api/v1/carrier/ai/assistant/threads/${threadId}`, { title });
  return data;
}

export async function listCarrierAssistantMessages(threadId: string): Promise<{ items: AssistantMessage[] }> {
  const { data } = await api.get<{ items: AssistantMessage[] }>(`/api/v1/carrier/ai/assistant/threads/${threadId}/messages`);
  return data;
}

export async function sendCarrierAssistantMessage(threadId: string, message: string): Promise<{
  userMessage: AssistantMessage;
  assistantMessage: AssistantMessage;
}> {
  const { data } = await api.post(`/api/v1/carrier/ai/assistant/threads/${threadId}/messages`, { message });
  return data;
}

export async function streamCarrierAssistantMessage(
  threadId: string,
  message: string,
  onToken: (token: string) => void
): Promise<{ userMessage: AssistantMessage; assistantMessage: AssistantMessage }> {
  const base = getApiBaseUrl();
  const access = sessionStorage.getItem("fs_at");
  const resp = await fetch(`${base}/api/v1/carrier/ai/assistant/threads/${threadId}/messages/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(access ? { Authorization: `Bearer ${access}` } : {}),
    },
    body: JSON.stringify({ message }),
  });
  if (!resp.ok || !resp.body) throw new Error(`Stream failed (${resp.status})`);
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

export async function listCarrierQuoteInvoices(quoteId: string): Promise<{ items: InvoiceSummary[] }> {
  const { data } = await api.get<{ items: InvoiceSummary[] }>(`/api/v1/carrier/quotes/${quoteId}/invoices`);
  return data;
}

export async function fetchCarrierInvoicePdf(quoteId: string, invoiceId: string, download = false): Promise<Blob> {
  const { data } = await api.get<Blob>(`/api/v1/carrier/quotes/${quoteId}/invoices/${invoiceId}/pdf`, {
    params: download ? { download: 1 } : undefined,
    responseType: "blob",
  });
  return data;
}
