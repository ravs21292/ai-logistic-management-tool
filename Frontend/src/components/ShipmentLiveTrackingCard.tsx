import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Polyline, CircleMarker, Marker, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { toast } from "sonner";
import * as adminApi from "@/api/adminApi";
import * as customerApi from "@/api/customerApi";
import * as carrierApi from "@/api/carrierApi";
import type { FuelStation, ShipmentTrackingSnapshot } from "@/api/types";
import { formatDistanceMeters, haversineMeters } from "@/lib/geo";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";
import { btnPrimaryOrange } from "@/lib/uiClasses";
import clsx from "clsx";
import {
  getNotificationSocket,
  subscribeToShipmentTrackingRoom,
  unsubscribeFromShipmentTrackingRoom,
} from "@/realtime/notificationSocket";

const truckIcon = L.divIcon({
  className: "tracking-truck-pin",
  html: '<span style="font-size:22px;line-height:1;filter:drop-shadow(0 1px 3px rgba(0,0,0,.45));">🚚</span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const fuelIcon = L.divIcon({
  className: "tracking-fuel-pin",
  html: '<span style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:999px;background:#111827;color:#fff;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,.35);font-size:14px;line-height:1">⛽</span>',
  iconSize: [26, 26],
  iconAnchor: [13, 13],
});

function pinHtml(color: string): string {
  return `<span style="position:relative;display:block;width:22px;height:22px;background:${color};border:2px solid #ffffff;border-radius:50% 50% 50% 0;transform:rotate(-45deg);box-shadow:0 2px 8px rgba(0,0,0,.35)">
    <span style="position:absolute;left:50%;top:50%;width:8px;height:8px;background:#ffffff;border-radius:999px;transform:translate(-50%,-50%) rotate(45deg)"></span>
  </span>`;
}

const pickupPinIcon = L.divIcon({
  className: "tracking-pickup-pin",
  html: pinHtml("#ef4444"),
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

const deliveryPinIcon = L.divIcon({
  className: "tracking-delivery-pin",
  html: pinHtml("#3b82f6"),
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

export type ShipmentTrackingPortal = "admin" | "customer" | "carrier";

function NavigationFollow({
  enabled,
  follow,
  center,
  onUserInterrupt,
}: {
  enabled: boolean;
  follow: boolean;
  center: [number, number] | null;
  onUserInterrupt: () => void;
}) {
  const map = useMap();

  useEffect(() => {
    if (!enabled) return;
    const onDrag = () => onUserInterrupt();
    const onZoom = () => onUserInterrupt();
    map.on("dragstart", onDrag);
    map.on("zoomstart", onZoom);
    return () => {
      map.off("dragstart", onDrag);
      map.off("zoomstart", onZoom);
    };
  }, [map, enabled, onUserInterrupt]);

  useEffect(() => {
    if (!enabled || !follow || !center) return;
    try {
      const z = map.getZoom();
      const nextZoom = z < 14 ? 15 : z;
      map.panTo(center, { animate: true, duration: 0.6 });
      if (map.getZoom() !== nextZoom) {
        map.setZoom(nextZoom, { animate: true });
      }
    } catch {
      /* ignore */
    }
  }, [map, enabled, follow, center?.[0], center?.[1]]);

  return null;
}

function MapFit({ positions }: { positions: [number, number][] }) {
  const map = useMap();
  const hasFittedRef = useRef(false);
  useEffect(() => {
    if (positions.length === 0) {
      return;
    }
    if (hasFittedRef.current) {
      return;
    }
    try {
      if (positions.length === 1) {
        map.setView(positions[0], 11);
      } else {
        map.fitBounds(L.latLngBounds(positions), { padding: [28, 28], maxZoom: 14 });
      }
      hasFittedRef.current = true;
    } catch {
      /* ignore invalid bounds */
    }
  }, [map, positions]);
  return null;
}

async function fetchSnapshot(portal: ShipmentTrackingPortal, shipmentId: string): Promise<ShipmentTrackingSnapshot> {
  switch (portal) {
    case "admin":
      return adminApi.getAdminShipmentTracking(shipmentId);
    case "customer":
      return customerApi.getCustomerShipmentTracking(shipmentId);
    case "carrier":
      return carrierApi.getCarrierShipmentTracking(shipmentId);
    default:
      return customerApi.getCustomerShipmentTracking(shipmentId);
  }
}

export function ShipmentLiveTrackingCard({
  shipmentId,
  portal,
}: {
  shipmentId: string;
  portal: ShipmentTrackingPortal;
}) {
  const [snap, setSnap] = useState<ShipmentTrackingSnapshot | null>(null);
  const [fuelStations, setFuelStations] = useState<FuelStation[]>([]);
  const [fuelErr, setFuelErr] = useState<string | null>(null);
  const fuelLoadedRef = useRef<string | null>(null);
  const [navMode, setNavMode] = useState(false);
  const [navFollow, setNavFollow] = useState(true);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [geoOn, setGeoOn] = useState(false);
  const watchIdRef = useRef<number | null>(null);
  const lastSentRef = useRef<{ lat: number; lng: number; t: number } | null>(null);
  const debounceRef = useRef<number | null>(null);

  const reload = useCallback(async () => {
    setErr(null);
    try {
      const data = await fetchSnapshot(portal, shipmentId);
      setSnap(data);
    } catch {
      setErr("Could not load live tracking.");
      setSnap(null);
    } finally {
      setLoading(false);
    }
  }, [portal, shipmentId]);

  const loadFuelStations = useCallback(
    async (sid: string) => {
      if (portal !== "carrier") return;
      setFuelErr(null);
      try {
        const res = await carrierApi.getCarrierFuelStationsForShipment(sid, {
          radiusMeters: 2500,
          sampleSpacingMeters: 15000,
        });
        setFuelStations(res.items);
        fuelLoadedRef.current = sid;
      } catch (e) {
        setFuelStations([]);
        setFuelErr(getAxiosErrorMessage(e, "Could not load fuel stations."));
      }
    },
    [portal]
  );

  // Default navigation mode ON for carrier during an active trip.
  useEffect(() => {
    if (portal !== "carrier") return;
    if (snap?.status === "in_progress") {
      setNavMode(true);
      setNavFollow(true);
    }
  }, [portal, snap?.status, shipmentId]);

  const scheduleRefetch = useCallback(() => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      void reload();
    }, 450);
  }, [reload]);

  useEffect(() => {
    setLoading(true);
    void reload();
    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, [reload]);

  // Carrier-only: fetch fuel stations once per shipment when the trip is in progress and we have a route.
  useEffect(() => {
    if (portal !== "carrier") return;
    if (!snap) return;
    if (snap.status !== "in_progress") return;
    if (!snap.plannedRoute) return;
    if (fuelLoadedRef.current === shipmentId) return;
    void loadFuelStations(shipmentId);
  }, [portal, snap, shipmentId, loadFuelStations]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void reload();
    }, 15_000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [reload]);

  useEffect(() => {
    subscribeToShipmentTrackingRoom(shipmentId);
    const s = getNotificationSocket();
    const onSockConnect = () => subscribeToShipmentTrackingRoom(shipmentId);
    s?.on("connect", onSockConnect);
    return () => {
      unsubscribeFromShipmentTrackingRoom(shipmentId);
      s?.off("connect", onSockConnect);
    };
  }, [shipmentId]);

  useEffect(() => {
    const onTrack = (e: Event) => {
      const d = (e as CustomEvent<{ shipmentId?: string }>).detail;
      if (!d || String(d.shipmentId) !== shipmentId) {
        return;
      }
      scheduleRefetch();
    };
    const onErr = (e: Event) => {
      const d = (e as CustomEvent<{ shipmentId?: string; message?: string }>).detail;
      if (!d || String(d.shipmentId) !== shipmentId) {
        return;
      }
      toast.error(d.message ?? "Tracking subscription failed");
    };
    window.addEventListener("fsm-shipment-tracking", onTrack);
    window.addEventListener("fsm-shipment-tracking-error", onErr);
    return () => {
      window.removeEventListener("fsm-shipment-tracking", onTrack);
      window.removeEventListener("fsm-shipment-tracking-error", onErr);
    };
  }, [shipmentId, scheduleRefetch]);

  useEffect(() => {
    if (!geoOn || portal !== "carrier" || snap?.status !== "in_progress") {
      if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }
    if (!navigator.geolocation) {
      toast.error("This browser does not support geolocation.");
      setGeoOn(false);
      return;
    }
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const now = Date.now();
        const prev = lastSentRef.current;
        /* Align with server noise gate: fewer redundant POSTs while stationary. */
        const minMs = 10_000;
        const minM = 20;
        if (prev) {
          const dt = now - prev.t;
          const dist = haversineMeters(prev.lat, prev.lng, latitude, longitude);
          if (dt < minMs && dist < minM) {
            return;
          }
        }
        lastSentRef.current = { lat: latitude, lng: longitude, t: now };
        try {
          await carrierApi.postCarrierShipmentLocation(shipmentId, {
            lat: latitude,
            lng: longitude,
            accuracy: Number.isFinite(accuracy) ? accuracy : undefined,
            source: "gps",
          });
          scheduleRefetch();
        } catch {
          toast.error("Could not send location update.");
        }
      },
      () => {
        toast.error("Location permission denied or unavailable.");
        setGeoOn(false);
      },
      { enableHighAccuracy: true, maximumAge: 12_000 }
    );
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [geoOn, portal, shipmentId, snap?.status, scheduleRefetch]);

  const positions = useMemo(() => {
    if (!snap) {
      return [] as [number, number][];
    }
    if (snap.pings.length > 0) {
      return snap.pings.map((p) => [p.lat, p.lng] as [number, number]);
    }
    if (snap.lastKnown) {
      return [[snap.lastKnown.lat, snap.lastKnown.lng] as [number, number]];
    }
    return [] as [number, number][];
  }, [snap]);

  /** Fit map to live GPS trail only so a local path is not shrunk by a long pickup→delivery corridor. */
  const mapFitPositions = useMemo(() => {
    if (!snap) {
      return [] as [number, number][];
    }
    if (positions.length >= 1) {
      return positions;
    }
    if (snap.plannedRoadRoute?.geometry && snap.plannedRoadRoute.geometry.length > 1) {
      return snap.plannedRoadRoute.geometry.map((pt) => [pt.lat, pt.lng] as [number, number]);
    }
    if (snap.plannedRoute) {
      return [
        [snap.plannedRoute.pickup.lat, snap.plannedRoute.pickup.lng],
        [snap.plannedRoute.delivery.lat, snap.plannedRoute.delivery.lng],
      ] as [number, number][];
    }
    return [] as [number, number][];
  }, [snap, positions]);

  const mapCenter = useMemo((): [number, number] => {
    if (positions.length > 0) {
      return positions[0];
    }
    if (snap?.plannedRoute) {
      return [snap.plannedRoute.pickup.lat, snap.plannedRoute.pickup.lng];
    }
    return [43.6532, -79.3832];
  }, [positions, snap]);

  const showMap = Boolean(
    snap && (positions.length > 0 || snap.plannedRoute || (snap.plannedRoadRoute?.geometry?.length ?? 0) > 1)
  );

  if (loading) {
    return (
      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-3 text-sm text-slate-600">
        Loading live tracking…
      </div>
    );
  }
  if (err || !snap) {
    return err ? (
      <div className="mt-4 rounded-lg border border-red-100 bg-red-50/80 px-3 py-2 text-sm text-red-700">{err}</div>
    ) : null;
  }

  const last = snap.lastKnown ?? (snap.pings.length ? snap.pings[snap.pings.length - 1] : null);
  const likelyNotStartedFromPickup = Boolean(
    last &&
      snap.plannedRoute &&
      snap.pathMetersTotal < 80 &&
      haversineMeters(last.lat, last.lng, snap.plannedRoute.pickup.lat, snap.plannedRoute.pickup.lng) > 5000
  );
  const displayTruckPoint =
    likelyNotStartedFromPickup && snap.plannedRoute
      ? {
          lat: snap.plannedRoute.pickup.lat,
          lng: snap.plannedRoute.pickup.lng,
          recordedAt: last?.recordedAt ?? new Date().toISOString(),
          source: "gps" as const,
        }
      : last;
  const truckPoint =
    displayTruckPoint ??
    (snap.status === "in_progress" && snap.plannedRoute
      ? {
          lat: snap.plannedRoute.pickup.lat,
          lng: snap.plannedRoute.pickup.lng,
          recordedAt: new Date().toISOString(),
          source: "gps" as const,
        }
      : null);

  const navCenter: [number, number] | null =
    portal === "carrier" && navMode && truckPoint ? [truckPoint.lat, truckPoint.lng] : null;

  return (
    <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Live tracking</h3>
        <div className="flex items-center gap-2">
          {portal === "carrier" && snap.status === "in_progress" ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setNavMode((v) => !v);
                  setNavFollow(true);
                }}
                className={clsx(
                  "rounded-md border px-2 py-1 text-xs font-medium",
                  navMode ? "border-orange-300 bg-orange-50 text-orange-800" : "border-slate-200 bg-white text-slate-700"
                )}
                title="Navigation mode auto-follows the truck"
              >
                {navMode ? "Navigation: on" : "Navigation: off"}
              </button>
              {navMode && !navFollow ? (
                <button
                  type="button"
                  onClick={() => setNavFollow(true)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  title="Re-center on the truck"
                >
                  Recenter
                </button>
              ) : null}
            </>
          ) : null}
          <span className="text-xs capitalize text-slate-600">{snap.status.replace(/_/g, " ")}</span>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        {snap.plannedRoadRoute?.distanceMeters != null ? (
          <>
            Planned route distance:{" "}
            <span className="font-medium text-slate-800">{formatDistanceMeters(snap.plannedRoadRoute.distanceMeters)}</span>
          </>
        ) : null}
        {!likelyNotStartedFromPickup && snap.remainingDistanceMeters != null ? (
          <>
            {" "}
            · Remaining route distance:{" "}
            <span className="font-medium text-slate-800">{formatDistanceMeters(snap.remainingDistanceMeters)}</span>
          </>
        ) : null}
        {!likelyNotStartedFromPickup && snap.offRouteDistanceMeters != null ? (
          <>
            {" "}
            · Off-route distance:{" "}
            <span className="font-medium text-slate-800">{formatDistanceMeters(snap.offRouteDistanceMeters)}</span>
          </>
        ) : null}
        {!snap.plannedRoadRoute?.distanceMeters ? (
          <>
            GPS path length: <span className="font-medium text-slate-800">{formatDistanceMeters(snap.pathMetersTotal)}</span>
          </>
        ) : null}
      </p>
      {likelyNotStartedFromPickup ? (
        <p className="text-xs text-amber-700">
          Live GPS is currently away from pickup and trip movement has not started yet. Truck marker is pinned to pickup.
        </p>
      ) : null}
      {snap.etaToDeliveryIso ? (
        <p className="text-xs text-slate-600">
          Estimated arrival: <span className="font-medium text-slate-800">{new Date(snap.etaToDeliveryIso).toLocaleString()}</span>
        </p>
      ) : null}
      {snap.vehicle?.truckNumberPlate ? (
        <p className="text-xs text-slate-500">
          Hover the moving truck icon to see vehicle details ({snap.vehicle.truckNumberPlate}).
        </p>
      ) : null}
      {portal === "carrier" && fuelErr ? (
        <p className="text-xs text-amber-700">{fuelErr}</p>
      ) : null}

      {showMap ? (
        <div className="relative z-0 h-[240px] w-full overflow-hidden rounded-md border border-slate-200">
          <MapContainer center={mapCenter} zoom={6} className="h-full w-full" scrollWheelZoom>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <MapFit positions={mapFitPositions.length > 0 ? mapFitPositions : [mapCenter]} />
            <NavigationFollow
              enabled={portal === "carrier" && navMode && snap.status === "in_progress"}
              follow={navFollow}
              center={navCenter}
              onUserInterrupt={() => setNavFollow(false)}
            />
            {snap.plannedRoadRoute?.geometry && snap.plannedRoadRoute.geometry.length > 1 ? (
              <Polyline
                positions={snap.plannedRoadRoute.geometry.map((pt) => [pt.lat, pt.lng])}
                pathOptions={{ color: "#2563eb", weight: 5, opacity: 0.9 }}
              />
            ) : null}
            {snap.plannedRoute ? (
              <>
                {!(snap.plannedRoadRoute?.geometry && snap.plannedRoadRoute.geometry.length > 1) ? (
                  <Polyline
                    positions={[
                      [snap.plannedRoute.pickup.lat, snap.plannedRoute.pickup.lng],
                      [snap.plannedRoute.delivery.lat, snap.plannedRoute.delivery.lng],
                    ]}
                    pathOptions={{ color: "#6366f1", weight: 3, opacity: 0.65, dashArray: "10 8" }}
                  />
                ) : null}
                <Marker position={[snap.plannedRoute.pickup.lat, snap.plannedRoute.pickup.lng]} icon={pickupPinIcon}>
                  <Tooltip direction="top" offset={[0, -12]} opacity={0.95}>
                    <span className="text-xs">
                      <strong>Pickup:</strong> {snap.pickupArea?.trim() || "Pickup"}
                    </span>
                  </Tooltip>
                </Marker>
                <Marker position={[snap.plannedRoute.delivery.lat, snap.plannedRoute.delivery.lng]} icon={deliveryPinIcon}>
                  <Tooltip direction="top" offset={[0, -12]} opacity={0.95}>
                    <span className="text-xs">
                      <strong>Destination:</strong> {snap.deliveryArea?.trim() || "Destination"}
                    </span>
                  </Tooltip>
                </Marker>
              </>
            ) : null}

            {portal === "carrier"
              ? fuelStations.map((fs) => (
                  <Marker key={`${fs.osmType}:${fs.osmId}`} position={[fs.lat, fs.lng]} icon={fuelIcon}>
                    <Tooltip direction="top" offset={[0, -10]} opacity={0.95}>
                      <div className="text-xs">
                        <div className="font-semibold text-slate-900">
                          {(fs.brand || fs.name || "Fuel station").toString()}
                        </div>
                        {fs.address ? <div className="text-slate-600">{fs.address}</div> : null}
                      </div>
                    </Tooltip>
                  </Marker>
                ))
              : null}
            {positions.length > 1 ? (
              <Polyline positions={positions} pathOptions={{ color: "#ea580c", weight: 4, opacity: 0.85 }} />
            ) : null}
            {truckPoint && (positions.length > 0 || snap.plannedRoute) ? (
              <Marker position={[truckPoint.lat, truckPoint.lng]} icon={truckIcon}>
                <Tooltip direction="top" offset={[0, -10]} opacity={0.95}>
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">
                      {snap.vehicle?.truckNumberPlate ? `Truck ${snap.vehicle.truckNumberPlate}` : "Carrier vehicle"}
                    </div>
                    {snap.vehicle?.driverName ? <div className="text-slate-600">Driver: {snap.vehicle.driverName}</div> : null}
                    <div className="text-slate-600">{new Date(truckPoint.recordedAt).toLocaleString()}</div>
                  </div>
                </Tooltip>
              </Marker>
            ) : null}
            {truckPoint && (positions.length > 0 || snap.plannedRoute) ? (
              <CircleMarker
                center={[truckPoint.lat, truckPoint.lng]}
                radius={12}
                pathOptions={{ color: "#1d4ed8", weight: 1.5, fillColor: "#93c5fd", fillOpacity: 0.25 }}
              />
            ) : null}
          </MapContainer>
        </div>
      ) : (
        <p className="text-sm text-slate-600">
          No GPS points yet. When the carrier shares location, the map appears here (with your quote pickup → delivery
          corridor if available).
        </p>
      )}

      {truckPoint && (
        <p className="text-xs text-slate-600">
          Last update: {new Date(truckPoint.recordedAt).toLocaleString()} · {truckPoint.lat.toFixed(5)},{" "}
          {truckPoint.lng.toFixed(5)} ({truckPoint.source})
        </p>
      )}

      {portal === "carrier" && snap.status === "in_progress" && (
        <div className="space-y-3 border-t border-slate-100 pt-3">
          <p className="text-xs font-medium text-slate-700">Carrier: send location</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGeoOn((v) => !v)}
              className={clsx(btnPrimaryOrange, "px-3 py-1.5 text-xs")}
            >
              {geoOn ? "Stop sharing GPS" : "Share GPS (this browser)"}
            </button>
            <span className="text-xs text-slate-500">Keep this tab open for best results on mobile.</span>
          </div>
        </div>
      )}
    </div>
  );
}
