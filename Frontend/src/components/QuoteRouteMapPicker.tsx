import { useEffect, useMemo } from "react";
import { MapContainer, TileLayer, Marker, Polyline, Popup, Tooltip, Circle, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import clsx from "clsx";

export type QuotePinRole = "pickup" | "delivery";

function MapFit({
  positions,
  singlePointZoom = 11,
  fitMaxZoom = 13,
}: {
  positions: [number, number][];
  singlePointZoom?: number;
  fitMaxZoom?: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (positions.length === 0) {
      return;
    }
    try {
      if (positions.length === 1) {
        map.setView(positions[0], singlePointZoom);
      } else {
        map.fitBounds(L.latLngBounds(positions), { padding: [36, 36], maxZoom: fitMaxZoom });
      }
    } catch {
      /* ignore */
    }
  }, [map, positions, singlePointZoom, fitMaxZoom]);
  return null;
}

function MapInvalidateSize() {
  const map = useMap();
  useEffect(() => {
    const id = window.setTimeout(() => map.invalidateSize(), 0);
    return () => window.clearTimeout(id);
  }, [map]);
  return null;
}

function MapClickLayer({
  interactive,
  onPlace,
  activePin,
}: {
  interactive: boolean;
  onPlace?: (which: QuotePinRole, pt: { lat: number; lng: number }) => void;
  activePin: QuotePinRole;
}) {
  useMapEvents({
    click(e) {
      if (!interactive || !onPlace) {
        return;
      }
      onPlace(activePin, { lat: e.latlng.lat, lng: e.latlng.lng });
    },
  });
  return null;
}

const pickupIcon = L.divIcon({
  className: "quote-pin",
  html: '<span style="background:#0d9488;width:14px;height:14px;border:2px solid #fff;border-radius:999px;display:block;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
});

const deliveryIcon = L.divIcon({
  className: "quote-pin",
  html: '<span style="background:#4f46e5;width:14px;height:14px;border:2px solid #fff;border-radius:999px;display:block;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
});

function pinHtml(color: string): string {
  // Simple pin shape like common map UIs: rotated teardrop + inner white dot.
  return `<span style="position:relative;display:block;width:22px;height:22px;background:${color};border:2px solid #ffffff;border-radius:50% 50% 50% 0;transform:rotate(-45deg);box-shadow:0 2px 8px rgba(0,0,0,.35)">
    <span style="position:absolute;left:50%;top:50%;width:8px;height:8px;background:#ffffff;border-radius:999px;transform:translate(-50%,-50%) rotate(45deg)"></span>
  </span>`;
}

const pickupPinIcon = L.divIcon({
  className: "quote-pin-pickup",
  html: pinHtml("#ef4444"),
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

const deliveryPinIcon = L.divIcon({
  className: "quote-pin-delivery",
  html: pinHtml("#3b82f6"),
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

const nearbyTruckIcon = L.divIcon({
  className: "nearby-truck-pin",
  html: '<span style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:999px;background:#f59e0b;color:#111827;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);font-size:15px;line-height:1">🚚</span>',
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

export function QuoteRouteMapPicker({
  pickup,
  delivery,
  plannedRoadRoute,
  interactive,
  activePin = "pickup",
  onActivePinChange,
  onPlace,
  heightClass = "h-[280px]",
  markerStyle = "routePins",
  singlePoint = false,
  pickupLabel,
  deliveryLabel,
  nearbyCarriers = [],
  selectedNearbyCarrierIds = [],
  onToggleNearbyCarrier,
  nearbyPickupCircleMeters,
  singlePointZoom,
  fitMaxZoom,
  mapCenter,
  mapZoom,
}: {
  pickup: { lat: number; lng: number } | null;
  delivery: { lat: number; lng: number } | null;
  plannedRoadRoute?: Array<{ lat: number; lng: number }> | null;
  interactive: boolean;
  activePin?: QuotePinRole;
  onActivePinChange?: (p: QuotePinRole) => void;
  onPlace?: (which: QuotePinRole, pt: { lat: number; lng: number }) => void;
  heightClass?: string;
  markerStyle?: "routePins" | "pin";
  /** One pin. Click the map or drag the pin; hide the pickup/delivery chooser. */
  singlePoint?: boolean;
  /** Optional tooltip label shown on hover for pickup marker (e.g. pickup area/address). */
  pickupLabel?: string | null;
  /** Optional tooltip label shown on hover for delivery marker (e.g. delivery area/address). */
  deliveryLabel?: string | null;
  nearbyCarriers?: Array<{
    carrierProfileId: string;
    companyName: string;
    contactName: string;
    ratingAverage: number | null;
    ratingCount: number | null;
    address: {
      addressLine1: string;
      addressLine2: string | null;
      city: string;
      stateOrRegion: string;
      postalCode: string;
      country: string;
    };
    distanceMeters: number;
    location: { lat: number; lng: number };
  }>;
  selectedNearbyCarrierIds?: string[];
  onToggleNearbyCarrier?: (carrierProfileId: string, checked: boolean) => void;
  nearbyPickupCircleMeters?: number;
  /** Zoom when only one pin (or user location) is shown. */
  singlePointZoom?: number;
  fitMaxZoom?: number;
  /** Override map center when no pins yet (e.g. browser geolocation). */
  mapCenter?: { lat: number; lng: number } | null;
  mapZoom?: number;
}) {
  const mapboxToken = String(import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN ?? "").trim();
  const tileUrl =
    mapboxToken.length > 0
      ? `https://api.mapbox.com/styles/v1/mapbox/navigation-day-v1/tiles/{z}/{x}/{y}?access_token=${mapboxToken}`
      : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const tileAttribution =
    mapboxToken.length > 0
      ? '© <a href="https://www.mapbox.com/about/maps/">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  const center = useMemo((): [number, number] => {
    if (pickup) {
      return [pickup.lat, pickup.lng];
    }
    if (delivery) {
      return [delivery.lat, delivery.lng];
    }
    if (mapCenter) {
      return [mapCenter.lat, mapCenter.lng];
    }
    return [43.6532, -79.3832];
  }, [pickup, delivery, mapCenter]);

  const initialZoom = mapZoom ?? (mapCenter && !pickup && !delivery ? singlePointZoom ?? 14 : 9);

  const fitPositions = useMemo(() => {
    const pts: [number, number][] = [];
    if (plannedRoadRoute && plannedRoadRoute.length > 0) {
      for (const pt of plannedRoadRoute) {
        pts.push([pt.lat, pt.lng]);
      }
      return pts;
    }
    if (pickup) {
      pts.push([pickup.lat, pickup.lng]);
    }
    if (delivery) {
      pts.push([delivery.lat, delivery.lng]);
    }
    return pts;
  }, [pickup, delivery]);

  return (
    <div className="space-y-2">
      {interactive && !singlePoint && (
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => onActivePinChange?.("pickup")}
            className={clsx(
              "rounded-md border px-2.5 py-1 font-medium",
              activePin === "pickup" ? "border-teal-600 bg-teal-50 text-teal-900" : "border-slate-200 bg-white text-slate-700"
            )}
          >
            Set pickup (click map)
          </button>
          <button
            type="button"
            onClick={() => onActivePinChange?.("delivery")}
            className={clsx(
              "rounded-md border px-2.5 py-1 font-medium",
              activePin === "delivery" ? "border-indigo-600 bg-indigo-50 text-indigo-900" : "border-slate-200 bg-white text-slate-700"
            )}
          >
            Set delivery (click map)
          </button>
          <span className="self-center text-slate-500">
            {plannedRoadRoute && plannedRoadRoute.length > 1
              ? "Road route preview loaded."
              : "Straight line shows requested route (not driving directions)."}
          </span>
        </div>
      )}
      {interactive && singlePoint ? (
        <p className="text-xs text-slate-500">Click the map or drag the pin to set this location.</p>
      ) : null}
      <div className={clsx("relative z-0 w-full overflow-hidden rounded-md border border-slate-200", heightClass)}>
        <MapContainer center={center} zoom={initialZoom} className="h-full w-full" scrollWheelZoom={interactive}>
          <TileLayer
            attribution={tileAttribution}
            url={tileUrl}
          />
          <MapInvalidateSize />
          <MapFit
            positions={fitPositions.length > 0 ? fitPositions : [center]}
            singlePointZoom={singlePointZoom ?? 14}
            fitMaxZoom={fitMaxZoom ?? 13}
          />
          <MapClickLayer interactive={interactive} onPlace={onPlace} activePin={activePin} />
          {plannedRoadRoute && plannedRoadRoute.length > 1 ? (
            <Polyline
              positions={plannedRoadRoute.map((pt) => [pt.lat, pt.lng])}
              pathOptions={{ color: "#2563eb", weight: 7, opacity: 0.22 }}
            />
          ) : null}
          {plannedRoadRoute && plannedRoadRoute.length > 1 ? (
            <Polyline
              positions={plannedRoadRoute.map((pt) => [pt.lat, pt.lng])}
              pathOptions={{ color: "#2563eb", weight: 4.5, opacity: 0.95 }}
            />
          ) : null}
          {pickup && delivery && !(plannedRoadRoute && plannedRoadRoute.length > 1) ? (
            <Polyline
              positions={[
                [pickup.lat, pickup.lng],
                [delivery.lat, delivery.lng],
              ]}
              pathOptions={{ color: "#6366f1", weight: 3, opacity: 0.75, dashArray: "10 8" }}
            />
          ) : null}
          {pickup ? (
            <Marker
              position={[pickup.lat, pickup.lng]}
              icon={markerStyle === "pin" ? pickupPinIcon : pickupIcon}
              draggable={interactive && singlePoint}
              eventHandlers={
                interactive && singlePoint
                  ? {
                      dragend: (e) => {
                        const ll = (e.target as L.Marker).getLatLng();
                        onPlace?.("pickup", { lat: ll.lat, lng: ll.lng });
                      },
                    }
                  : undefined
              }
            >
              {pickupLabel?.trim() ? (
                <Tooltip direction="top" offset={[0, -12]} opacity={0.95}>
                  <span className="text-xs">
                    <strong>Pickup:</strong> {pickupLabel.trim()}
                  </span>
                </Tooltip>
              ) : null}
            </Marker>
          ) : null}
          {pickup && nearbyCarriers.length > 0 ? (
            <Circle
              center={[pickup.lat, pickup.lng]}
              radius={nearbyPickupCircleMeters ?? 20000}
              pathOptions={{ color: "#0ea5e9", weight: 1.5, opacity: 0.6, fillOpacity: 0.06 }}
            />
          ) : null}
          {delivery ? (
            <Marker
              position={[delivery.lat, delivery.lng]}
              icon={markerStyle === "pin" ? deliveryPinIcon : deliveryIcon}
            >
              {deliveryLabel?.trim() ? (
                <Tooltip direction="top" offset={[0, -12]} opacity={0.95}>
                  <span className="text-xs">
                    <strong>Destination:</strong> {deliveryLabel.trim()}
                  </span>
                </Tooltip>
              ) : null}
            </Marker>
          ) : null}
          {nearbyCarriers.map((carrier) => {
            const selected = selectedNearbyCarrierIds.includes(carrier.carrierProfileId);
            return (
              <Marker
                key={carrier.carrierProfileId}
                position={[carrier.location.lat, carrier.location.lng]}
                icon={nearbyTruckIcon}
                eventHandlers={
                  onToggleNearbyCarrier
                    ? {
                        click: () => onToggleNearbyCarrier(carrier.carrierProfileId, !selected),
                      }
                    : undefined
                }
              >
                <Tooltip direction="top" offset={[0, -10]} opacity={0.95}>
                  {carrier.companyName}
                </Tooltip>
                <Popup minWidth={220}>
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-slate-900">{carrier.companyName}</p>
                    <p className="text-slate-600">{carrier.contactName}</p>
                    <p className="text-slate-600">
                      Rating:{" "}
                      {carrier.ratingAverage != null && carrier.ratingCount != null && carrier.ratingCount > 0
                        ? `${carrier.ratingAverage.toFixed(1)} / 5 (${carrier.ratingCount})`
                        : "Not rated yet"}
                    </p>
                    <p className="text-slate-600">
                      {carrier.address.addressLine1}
                      {carrier.address.addressLine2 ? `, ${carrier.address.addressLine2}` : ""}
                    </p>
                    <p className="text-slate-600">
                      {carrier.address.city}, {carrier.address.stateOrRegion} {carrier.address.postalCode}
                    </p>
                    <p className="text-slate-600">{carrier.address.country}</p>
                    <p className="text-slate-600">Distance: {(carrier.distanceMeters / 1000).toFixed(1)} km</p>
                    {onToggleNearbyCarrier ? (
                      <label className="mt-1 inline-flex items-center gap-1.5 text-slate-700">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={(e) => onToggleNearbyCarrier(carrier.carrierProfileId, e.target.checked)}
                        />
                        Notify this carrier
                      </label>
                    ) : null}
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>
    </div>
  );
}
