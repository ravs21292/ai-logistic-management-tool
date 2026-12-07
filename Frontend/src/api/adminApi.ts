import { api } from "@/api/http";
import type {
  AdminQuoteDetail,
  AdminQuoteListItem,
  Carrier,
  Customer,
  DashboardSummary,
  AdminOpsStats,
  Paginated,
  PendingQuoteRequests,
  NotificationListResponse,
  QuoteTrend,
  PortalSignupTrend,
  PortalSignupGranularity,
  ShipmentOutcomes,
  ShipmentTrackingSnapshot,
  AdminKnowledgeSource,
  RoutePreview,
  InvoiceSummary,
} from "@/api/types";

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const { data } = await api.get<DashboardSummary>("/api/v1/admin/dashboard/summary");
  return data;
}

export async function getAdminOpsStats(): Promise<AdminOpsStats> {
  const { data } = await api.get<AdminOpsStats>("/api/v1/admin/dashboard/ops-stats");
  return data;
}

export async function getQuoteTrend(period: "week" | "month" | "year"): Promise<QuoteTrend> {
  const { data } = await api.get<QuoteTrend>("/api/v1/admin/dashboard/quotes-trend", {
    params: { period },
  });
  return data;
}

export async function getShipmentOutcomes(): Promise<ShipmentOutcomes> {
  const { data } = await api.get<ShipmentOutcomes>("/api/v1/admin/dashboard/shipment-outcomes");
  return data;
}

export async function getPortalSignupTrend(
  granularity: PortalSignupGranularity
): Promise<PortalSignupTrend> {
  const { data } = await api.get<PortalSignupTrend>("/api/v1/admin/dashboard/portal-signups-trend", {
    params: { granularity },
  });
  return data;
}

export async function listCustomers(page = 1, limit = 20, search?: string): Promise<Paginated<Customer>> {
  const { data } = await api.get<Paginated<Customer>>("/api/v1/admin/customers", {
    params: { page, limit, search: search || undefined },
  });
  return data;
}

export async function getCustomer(id: string): Promise<Customer> {
  const { data } = await api.get<Customer>(`/api/v1/admin/customers/${id}`);
  return data;
}

export async function createCustomer(body: Record<string, unknown>): Promise<Customer> {
  const { data } = await api.post<Customer>("/api/v1/admin/customers", body);
  return data;
}

export async function updateCustomer(id: string, body: Record<string, unknown>): Promise<Customer> {
  const { data } = await api.patch<Customer>(`/api/v1/admin/customers/${id}`, body);
  return data;
}

export async function deleteCustomer(id: string): Promise<void> {
  await api.delete(`/api/v1/admin/customers/${id}`);
}

export async function listCarriers(page = 1, limit = 20, search?: string): Promise<Paginated<Carrier>> {
  const { data } = await api.get<Paginated<Carrier>>("/api/v1/admin/carriers", {
    params: { page, limit, search: search || undefined },
  });
  return data;
}

export async function getCarrier(id: string): Promise<Carrier> {
  const { data } = await api.get<Carrier>(`/api/v1/admin/carriers/${id}`);
  return data;
}

export async function createCarrier(body: Record<string, unknown>): Promise<Carrier> {
  const { data } = await api.post<Carrier>("/api/v1/admin/carriers", body);
  return data;
}

export async function updateCarrier(id: string, body: Record<string, unknown>): Promise<Carrier> {
  const { data } = await api.patch<Carrier>(`/api/v1/admin/carriers/${id}`, body);
  return data;
}

export async function geocodeCarrierAddress(body: {
  addressLine1: string;
  addressLine2?: string;
  city: string;
  stateOrRegion: string;
  postalCode: string;
  country: string;
}): Promise<{ location: { lat: number; lng: number } | null }> {
  const { data } = await api.post<{ location: { lat: number; lng: number } | null }>(
    "/api/v1/admin/carriers/geocode-address",
    body
  );
  return data;
}

export async function deleteCarrier(id: string): Promise<void> {
  await api.delete(`/api/v1/admin/carriers/${id}`);
}

export async function listAdminQuotes(
  page = 1,
  limit = 20,
  search?: string
): Promise<Paginated<AdminQuoteListItem>> {
  const { data } = await api.get<Paginated<AdminQuoteListItem>>("/api/v1/admin/quotes", {
    params: { page, limit, search: search || undefined },
  });
  return data;
}

export async function getAdminQuote(quoteId: string): Promise<AdminQuoteDetail> {
  const { data } = await api.get<AdminQuoteDetail>(`/api/v1/admin/quotes/${quoteId}`);
  return data;
}

export async function getAdminRoutePreview(params: {
  pickupLat: number;
  pickupLng: number;
  deliveryLat: number;
  deliveryLng: number;
  pickupAt?: string;
}): Promise<RoutePreview> {
  const { data } = await api.get<RoutePreview>("/api/v1/admin/routing/preview", { params });
  return data;
}

export async function getPendingQuoteRequests(): Promise<PendingQuoteRequests> {
  const { data } = await api.get<PendingQuoteRequests>("/api/v1/admin/quote-requests/pending");
  return data;
}

export async function approveQuoteDeleteRequest(requestId: string): Promise<void> {
  await api.post(`/api/v1/admin/quote-requests/delete/${requestId}/approve`);
}

export async function rejectQuoteDeleteRequest(requestId: string, adminNote?: string): Promise<void> {
  await api.post(`/api/v1/admin/quote-requests/delete/${requestId}/reject`, { adminNote });
}

export async function applyQuoteEditRequest(
  requestId: string,
  body: Record<string, unknown>
): Promise<void> {
  await api.post(`/api/v1/admin/quote-requests/edit/${requestId}/apply`, body);
}

export async function rejectQuoteEditRequest(requestId: string, adminNote?: string): Promise<void> {
  await api.post(`/api/v1/admin/quote-requests/edit/${requestId}/reject`, { adminNote });
}

export async function getAdminNotificationsCount(): Promise<{ total: number }> {
  const { data } = await api.get<{ total: number }>("/api/v1/admin/notifications/count");
  return data;
}

export async function getAdminNotifications(limit = 50): Promise<NotificationListResponse> {
  const { data } = await api.get<NotificationListResponse>("/api/v1/admin/notifications", {
    params: { limit },
  });
  return data;
}

export async function getAdminShipmentTracking(shipmentId: string): Promise<ShipmentTrackingSnapshot> {
  const { data } = await api.get<ShipmentTrackingSnapshot>(`/api/v1/admin/shipments/${shipmentId}/tracking`);
  return data;
}

export async function uploadKnowledgePdf(formData: FormData): Promise<{
  message: string;
  insertedChunks: number;
  reusedChunks: number;
  removedChunks: number;
  sourceKey: string;
}> {
  const { data } = await api.post("/api/v1/admin/ai/knowledge/pdf", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data;
}

export async function listKnowledgeSources(
  page = 1,
  limit = 10
): Promise<{ items: AdminKnowledgeSource[]; page: number; limit: number; total: number; totalPages: number }> {
  const { data } = await api.get<{ items: AdminKnowledgeSource[]; page: number; limit: number; total: number; totalPages: number }>(
    "/api/v1/admin/ai/knowledge/sources",
    { params: { page, limit } }
  );
  return data;
}

export async function deleteKnowledgeSource(sourceKey: string): Promise<{ deleted: number }> {
  const { data } = await api.delete<{ deleted: number }>(`/api/v1/admin/ai/knowledge/sources/${encodeURIComponent(sourceKey)}`);
  return data;
}

export async function saveKnowledgeFaq(body: {
  question: string;
  answer: string;
  audience: "shared" | "customer" | "carrier";
  sourceKey?: string;
}): Promise<{ message: string; sourceKey: string; insertedChunks: number; reusedChunks: number; removedChunks: number }> {
  const { data } = await api.post("/api/v1/admin/ai/knowledge/faqs", body);
  return data;
}

export async function clearKnowledgeLibrary(): Promise<{ message: string; deleted: number }> {
  const { data } = await api.post<{ message: string; deleted: number }>("/api/v1/admin/ai/knowledge/clear", {});
  return data;
}

export async function listAdminQuoteInvoices(quoteId: string): Promise<{ items: InvoiceSummary[] }> {
  const { data } = await api.get<{ items: InvoiceSummary[] }>(`/api/v1/admin/quotes/${quoteId}/invoices`);
  return data;
}

export async function fetchAdminInvoicePdf(invoiceId: string, download = false): Promise<Blob> {
  const { data } = await api.get<Blob>(`/api/v1/admin/invoices/${invoiceId}/pdf`, {
    params: download ? { download: 1 } : undefined,
    responseType: "blob",
  });
  return data;
}
