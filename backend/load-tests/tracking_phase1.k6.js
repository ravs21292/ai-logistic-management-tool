import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:4000";
const DURATION = __ENV.DURATION || "5m";
const VIEWERS = Number(__ENV.VIEWERS || "750");
const TRACKERS = Number(__ENV.TRACKERS || "250");

let writerPairs = [];
try {
  writerPairs = JSON.parse(__ENV.TRACKING_PAIRS_JSON || "[]");
} catch {
  writerPairs = [];
}

const viewerShipmentIds = String(__ENV.VIEWER_SHIPMENT_IDS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const viewerToken = (__ENV.VIEWER_TOKEN || "").trim();
const viewerEndpointTemplate = (__ENV.VIEWER_ENDPOINT_TEMPLATE || "/api/v1/carrier/shipments/{id}/tracking").trim();

export const options = {
  scenarios: {
    tracking_writers: {
      executor: "constant-vus",
      vus: TRACKERS,
      duration: DURATION,
      exec: "trackingWriter",
    },
    tracking_viewers: {
      executor: "constant-vus",
      vus: VIEWERS,
      duration: DURATION,
      exec: "trackingViewer",
      startTime: "5s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.05"],
    http_req_duration: ["p(95)<900", "p(99)<1500"],
  },
};

function chooseWriterPair() {
  if (!writerPairs.length) return null;
  return writerPairs[(__VU - 1) % writerPairs.length];
}

function chooseViewerContext() {
  if (viewerToken && viewerShipmentIds.length > 0) {
    return {
      token: viewerToken,
      shipmentId: viewerShipmentIds[(__VU - 1) % viewerShipmentIds.length],
    };
  }
  const p = chooseWriterPair();
  if (!p) return null;
  return { token: p.token, shipmentId: p.shipmentId };
}

function authHeaders(token) {
  return {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  };
}

export function trackingWriter() {
  const pair = chooseWriterPair();
  if (!pair || !pair.token || !pair.shipmentId) {
    sleep(1);
    return;
  }
  const baseLat = Number.isFinite(pair.baseLat) ? pair.baseLat : 43.65;
  const baseLng = Number.isFinite(pair.baseLng) ? pair.baseLng : -79.38;
  const drift = ((__ITER % 12) - 6) * 0.00015;
  const payload = JSON.stringify({
    lat: baseLat + drift,
    lng: baseLng + drift,
    source: "gps",
    accuracy: 25,
  });
  const res = http.post(
    `${BASE_URL}/api/v1/carrier/shipments/${pair.shipmentId}/location`,
    payload,
    authHeaders(pair.token)
  );
  check(res, {
    "writer status is 2xx/429": (r) => (r.status >= 200 && r.status < 300) || r.status === 429,
  });
  sleep(1);
}

export function trackingViewer() {
  const ctx = chooseViewerContext();
  if (!ctx) {
    sleep(1);
    return;
  }
  const res = http.get(
    `${BASE_URL}${viewerEndpointTemplate.replace("{id}", ctx.shipmentId)}`,
    authHeaders(ctx.token)
  );
  check(res, {
    "viewer status is 2xx/429": (r) => (r.status >= 200 && r.status < 300) || r.status === 429,
  });
  sleep(1);
}
