import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import * as customerApi from "@/api/customerApi";
import type { RoutePreview } from "@/api/types";
import { QuoteRouteMapPicker, type QuotePinRole } from "@/components/QuoteRouteMapPicker";
import { btnPrimaryTeal, fieldInput, fieldLabel } from "@/lib/uiClasses";

const GEOCODE_DEBOUNCE_MS = 650;

type LatLng = { lat: number; lng: number };

export type LaneCaptureMode = "full" | "lane_datetime" | "lane_time" | "lane_with_date";

type Props = {
  pickup: LatLng | null;
  delivery: LatLng | null;
  pickupArea: string;
  deliveryArea: string;
  pickupAt: string;
  pickupDateOnly?: string | null;
  laneCaptureMode?: LaneCaptureMode | null;
  onPickup: (pt: LatLng | null) => void;
  onDelivery: (pt: LatLng | null) => void;
  onPickupArea: (v: string) => void;
  onDeliveryArea: (v: string) => void;
  onPickupAt: (v: string) => void;
  routePreview: RoutePreview | null;
  routeLoading: boolean;
  onSubmit: () => void;
  submitting: boolean;
  submitLabel?: string;
  showPickupAt?: boolean;
};

function formatDateOnlyLabel(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function laneHint(mode: LaneCaptureMode | null | undefined): string {
  switch (mode) {
    case "lane_time":
      return "Addresses are pre-filled from your request. Confirm pins on the map and enter pickup time.";
    case "lane_datetime":
      return "Lane cities are on the map. Confirm addresses and enter pickup date & time.";
    case "lane_with_date":
      return "Your shipment date is set. Add pickup & delivery on the map and enter pickup time.";
    default:
      return "Set pickup and delivery on the map or type an address — both stay in sync.";
  }
}

export function QuoteLaneAddressStep({
  pickup,
  delivery,
  pickupArea,
  deliveryArea,
  pickupAt,
  onPickup,
  onDelivery,
  onPickupArea,
  onDeliveryArea,
  onPickupAt,
  routePreview,
  routeLoading,
  onSubmit,
  submitting,
  submitLabel = "Continue",
  showPickupAt = true,
  pickupDateOnly,
  laneCaptureMode,
}: Props) {
  const [activePin, setActivePin] = useState<QuotePinRole>("pickup");
  const [geocodingPickup, setGeocodingPickup] = useState(false);
  const [geocodingDelivery, setGeocodingDelivery] = useState(false);
  const [userMapCenter, setUserMapCenter] = useState<LatLng | null>(null);
  const skipForwardPickupRef = useRef(false);
  const skipForwardDeliveryRef = useRef(false);

  const timeOnly =
    laneCaptureMode === "lane_time" || (laneCaptureMode === "lane_with_date" && Boolean(pickupDateOnly));
  const showDatetime = laneCaptureMode === "lane_datetime" || laneCaptureMode === "full" || !laneCaptureMode;

  useEffect(() => {
    if (pickup || delivery || userMapCenter) return;
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserMapCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        /* keep default center */
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 120_000 }
    );
  }, [pickup, delivery, userMapCenter]);

  const handleMapPlace = (which: QuotePinRole, pt: LatLng) => {
    if (which === "pickup") {
      skipForwardPickupRef.current = true;
      onPickup(pt);
      void (async () => {
        try {
          const label = await customerApi.reverseGeocodePlaceName(pt.lat, pt.lng);
          if (label) {
            skipForwardPickupRef.current = true;
            onPickupArea(label);
          }
        } catch {
          /* keep typed text */
        }
      })();
      return;
    }
    skipForwardDeliveryRef.current = true;
    onDelivery(pt);
    void (async () => {
      try {
        const label = await customerApi.reverseGeocodePlaceName(pt.lat, pt.lng);
        if (label) {
          skipForwardDeliveryRef.current = true;
          onDeliveryArea(label);
        }
      } catch {
        /* keep typed text */
      }
    })();
  };

  useEffect(() => {
    if (skipForwardPickupRef.current) {
      skipForwardPickupRef.current = false;
      return;
    }
    const q = pickupArea.trim();
    if (q.length < 3) {
      onPickup(null);
      return;
    }
    let cancelled = false;
    setGeocodingPickup(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const hit = await customerApi.forwardGeocodePlace(q);
          if (cancelled) return;
          if (hit) {
            skipForwardPickupRef.current = true;
            onPickup({ lat: hit.lat, lng: hit.lng });
            if (hit.label && hit.label !== pickupArea) {
              skipForwardPickupRef.current = true;
              onPickupArea(hit.label);
            }
          } else {
            onPickup(null);
          }
        } finally {
          if (!cancelled) setGeocodingPickup(false);
        }
      })();
    }, GEOCODE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setGeocodingPickup(false);
    };
  }, [pickupArea, onPickup, onPickupArea]);

  useEffect(() => {
    if (skipForwardDeliveryRef.current) {
      skipForwardDeliveryRef.current = false;
      return;
    }
    const q = deliveryArea.trim();
    if (q.length < 3) {
      onDelivery(null);
      return;
    }
    let cancelled = false;
    setGeocodingDelivery(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const hit = await customerApi.forwardGeocodePlace(q);
          if (cancelled) return;
          if (hit) {
            skipForwardDeliveryRef.current = true;
            onDelivery({ lat: hit.lat, lng: hit.lng });
            if (hit.label && hit.label !== deliveryArea) {
              skipForwardDeliveryRef.current = true;
              onDeliveryArea(hit.label);
            }
          } else {
            onDelivery(null);
          }
        } finally {
          if (!cancelled) setGeocodingDelivery(false);
        }
      })();
    }, GEOCODE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setGeocodingDelivery(false);
    };
  }, [deliveryArea, onDelivery, onDeliveryArea]);

  return (
    <div className="w-full max-w-4xl space-y-3">
      <p className="text-xs text-slate-600">{laneHint(laneCaptureMode)}</p>
      {pickupDateOnly ? (
        <p className="rounded-md border border-teal-200 bg-teal-50/80 px-2.5 py-1.5 text-xs text-teal-900">
          Shipment date from your request: <strong>{formatDateOnlyLabel(pickupDateOnly)}</strong>
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <div className="min-w-0">
          <QuoteRouteMapPicker
            pickup={pickup}
            delivery={delivery}
            plannedRoadRoute={routePreview?.geometry ?? null}
            pickupLabel={pickupArea}
            deliveryLabel={deliveryArea}
            interactive
            heightClass="h-[280px] sm:h-[320px]"
            activePin={activePin}
            onActivePinChange={setActivePin}
            onPlace={handleMapPlace}
            markerStyle="pin"
            mapCenter={userMapCenter}
            mapZoom={16}
            singlePointZoom={16}
            fitMaxZoom={15}
          />
          {routeLoading ? (
            <p className="mt-2 text-xs text-slate-500">Calculating driving route…</p>
          ) : routePreview ? (
            <p className="mt-2 text-xs text-slate-600">
              Driving route: <strong>{(routePreview.distanceMeters / 1000).toFixed(1)} km</strong> · ~
              <strong>{Math.max(1, Math.round(routePreview.durationSeconds / 60))} min</strong> transit
            </p>
          ) : pickup && delivery ? (
            <p className="mt-2 text-xs text-slate-500">Route preview unavailable — pins are still saved.</p>
          ) : null}
        </div>

        <div className="space-y-3">
          <div>
            <label className={fieldLabel}>Pickup address</label>
            <input
              className={fieldInput}
              value={pickupArea}
              placeholder="e.g. Toronto, ON"
              onChange={(e) => onPickupArea(e.target.value)}
            />
            {geocodingPickup ? <p className="mt-1 text-xs text-slate-500">Locating on map…</p> : null}
            {pickup ? (
              <p className="mt-1 text-[10px] text-slate-400">
                Pin: {pickup.lat.toFixed(5)}, {pickup.lng.toFixed(5)}
              </p>
            ) : null}
          </div>
          <div>
            <label className={fieldLabel}>Delivery address</label>
            <input
              className={fieldInput}
              value={deliveryArea}
              placeholder="e.g. Mississauga, ON"
              onChange={(e) => onDeliveryArea(e.target.value)}
            />
            {geocodingDelivery ? <p className="mt-1 text-xs text-slate-500">Locating on map…</p> : null}
            {delivery ? (
              <p className="mt-1 text-[10px] text-slate-400">
                Pin: {delivery.lat.toFixed(5)}, {delivery.lng.toFixed(5)}
              </p>
            ) : null}
          </div>
          {showPickupAt && timeOnly ? (
            <div>
              <label className={fieldLabel}>Pickup time</label>
              <input
                type="time"
                className={fieldInput}
                value={pickupAt}
                onChange={(e) => onPickupAt(e.target.value)}
              />
            </div>
          ) : null}
          {showPickupAt && showDatetime && !timeOnly ? (
            <div>
              <label className={fieldLabel}>Pickup date & time</label>
              <input
                type="datetime-local"
                className={fieldInput}
                value={pickupAt}
                onChange={(e) => onPickupAt(e.target.value)}
              />
            </div>
          ) : null}
          <button
            type="button"
            className={clsx(btnPrimaryTeal, "w-full")}
            disabled={submitting || geocodingPickup || geocodingDelivery}
            onClick={onSubmit}
          >
            {submitting ? "Processing…" : submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
