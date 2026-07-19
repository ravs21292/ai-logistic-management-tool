import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { shipperQuoteCreateSchema } from "@/lib/validations";
import * as customerApi from "@/api/customerApi";
import type { z } from "zod";
import { ShipperBackLink } from "@/components/ShipperBackLink";
import { AiWaveIcon } from "@/components/AiWaveIcon";
import { QuoteRouteMapPicker } from "@/components/QuoteRouteMapPicker";
import { aiGlowTeal, btnPrimaryTeal, btnSecondary, cardSurface, fieldInput, fieldLabel } from "@/lib/uiClasses";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";
import clsx from "clsx";
import type { AiPriceRecommendation } from "@/api/types";
import type { AiQuoteAssistantSessionResult } from "@/api/types";
import type { RoutePreview } from "@/api/types";
import type { NearbyCarrierCandidate } from "@/api/types";

function toIsoOrThrow(value: string, label: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid ${label}. Use the date and time pickers.`);
  }
  return d.toISOString();
}

function toDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function normalizeToDatetimeLocal(input: string): string {
  const direct = toDatetimeLocal(input);
  if (direct) return direct;
  const trimmed = input.trim();
  const localPicker = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (localPicker) {
    return `${localPicker[1]}-${localPicker[2]}-${localPicker[3]}T${localPicker[4]}:${localPicker[5]}`;
  }
  const m = trimmed.match(
    /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:,)?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i
  );
  if (!m) return "";
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  let hour = Number(m[4]);
  const minute = Number(m[5]);
  const meridian = m[7]?.toUpperCase() ?? null;
  if (meridian === "PM" && hour < 12) hour += 12;
  if (meridian === "AM" && hour === 12) hour = 0;
  const parsed = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (Number.isNaN(parsed.getTime())) return "";
  return toDatetimeLocal(parsed.toISOString());
}

type CreateIn = z.input<typeof shipperQuoteCreateSchema>;
type CreateOut = z.infer<typeof shipperQuoteCreateSchema>;

export function CustomerQuoteFormPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [activePin, setActivePin] = useState<"pickup" | "delivery">("pickup");
  const [aiReco, setAiReco] = useState<AiPriceRecommendation | null>(null);
  const [aiSession, setAiSession] = useState<AiQuoteAssistantSessionResult | null>(null);
  const [assistantEvents, setAssistantEvents] = useState<string[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiApproving, setAiApproving] = useState(false);
  const [routePreview, setRoutePreview] = useState<RoutePreview | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeNotice, setRouteNotice] = useState<string | null>(null);
  const [nearbyCarriers, setNearbyCarriers] = useState<NearbyCarrierCandidate[]>([]);
  const [selectedCarrierIds, setSelectedCarrierIds] = useState<string[]>([]);
  const [minDateTimeLocal, setMinDateTimeLocal] = useState(() => toDatetimeLocal(new Date().toISOString()));
  const assistantTimerRefs = useRef<number[]>([]);
  const autoRunTriggeredRef = useRef(false);
  const aiAutoRunIntervalRef = useRef<number | null>(null);
  const automationSubmitIntervalRef = useRef<number | null>(null);
  const automationReviewStartedRef = useRef(false);
  const [manualAutomationOverride, setManualAutomationOverride] = useState(false);
  const [automationReviewSecondsLeft, setAutomationReviewSecondsLeft] = useState<number | null>(null);
  /** Visible countdown (seconds) on Run AI before auto-invoke (advisor flow only). */
  const [aiAutoRunSecondsLeft, setAiAutoRunSecondsLeft] = useState<number | null>(null);
  const {
    register,
    formState: { errors, dirtyFields },
    setError,
    clearErrors,
    setValue,
    watch,
  } = useForm<CreateIn, unknown, CreateOut>({
    resolver: zodResolver(shipperQuoteCreateSchema),
    defaultValues: {
      currency: "USD",
      status: "submitted",
      amount: "",
      pickupArea: "",
      deliveryArea: "",
      originSummary: "",
      destinationSummary: "",
      weightKg: "",
      shipmentType: "",
      vehicleType: "",
      urgencyLevel: "normal",
      pickupAt: "",
      deliveryAt: "",
    },
  });
  const advisorState = (location.state ?? {}) as {
    advisorSource?: "advisor";
    advisorThreadId?: string;
    advisorActionMessageId?: string;
    advisorPrefill?: {
      pickup?: { lat: number; lng: number };
      delivery?: { lat: number; lng: number };
      pickupArea?: string;
      deliveryArea?: string;
      pickupAt?: string;
      cargoDescription?: string;
      weightKg?: number;
      urgencyLevel?: "low" | "normal" | "high" | "critical";
      shipmentType?: string;
      vehicleType?: string;
    };
    advisorAutoRunAiAgent?: boolean;
    /** Full advisor path: auto AI run + timed submit + return to chat (manual quote creation never sets this). */
    advisorFullAutomate?: boolean;
  };

  const pickup = watch("pickup");
  const delivery = watch("delivery");
  const pickupArea = watch("pickupArea");
  const deliveryArea = watch("deliveryArea");
  const amount = watch("amount");
  const currency = watch("currency");
  const weightKg = watch("weightKg");
  const shipmentType = watch("shipmentType");
  const vehicleType = watch("vehicleType");
  const cargoDescription = watch("cargoDescription");
  const urgencyLevel = watch("urgencyLevel");
  const pickupAt = watch("pickupAt");
  const deliveryAt = watch("deliveryAt");
  const nearbyCircleMeters =
    pickup && nearbyCarriers.length > 0
      ? Math.max(
          1000,
          ...nearbyCarriers.map((c) => c.distanceMeters)
        )
      : 0;

  useEffect(() => {
    const update = () => setMinDateTimeLocal(toDatetimeLocal(new Date().toISOString()));
    update();
    const timer = window.setInterval(update, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!pickup || !delivery) {
      setRoutePreview(null);
      setRouteNotice(null);
      setRouteLoading(false);
      return;
    }
    setRouteLoading(true);
    setRouteNotice(null);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const preview = await customerApi.getRoutePreview({
            pickupLat: pickup.lat,
            pickupLng: pickup.lng,
            deliveryLat: delivery.lat,
            deliveryLng: delivery.lng,
            pickupAt: pickupAt ? toIsoOrThrow(pickupAt, "pickup date") : undefined,
          });
          if (!cancelled) {
            setRoutePreview(preview);
            setRouteNotice(null);
          }
        } catch {
          if (!cancelled) {
            setRoutePreview(null);
            setRouteNotice("Route preview is currently unavailable. You can still create the quote.");
          }
        } finally {
          if (!cancelled) {
            setRouteLoading(false);
          }
        }
      })();
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pickup, delivery, pickupAt]);

  useEffect(() => {
    if (!routePreview || !pickupAt) {
      return;
    }
    const pickupDate = new Date(pickupAt);
    if (Number.isNaN(pickupDate.getTime())) {
      return;
    }
    const autoDelivery = new Date(pickupDate.getTime() + routePreview.durationSeconds * 1000);
    const nextLocal = toDatetimeLocal(autoDelivery.toISOString());
    if (!nextLocal) {
      return;
    }
    const shouldAutofill = !dirtyFields.deliveryAt || !deliveryAt || !deliveryAt.trim();
    if (shouldAutofill && deliveryAt !== nextLocal) {
      setValue("deliveryAt", nextLocal, { shouldValidate: true, shouldDirty: false });
    }
  }, [routePreview, pickupAt, deliveryAt, dirtyFields.deliveryAt, setValue]);

  useEffect(() => {
    if (advisorState.advisorSource !== "advisor" || !advisorState.advisorPrefill) return;
    const p = advisorState.advisorPrefill;
    if (p.pickup) {
      setValue("pickup", p.pickup, { shouldValidate: true, shouldDirty: true });
    }
    if (p.delivery) {
      setValue("delivery", p.delivery, { shouldValidate: true, shouldDirty: true });
    }
    if (p.pickupArea) {
      setValue("pickupArea", p.pickupArea, { shouldValidate: true, shouldDirty: true });
    }
    if (p.deliveryArea) {
      setValue("deliveryArea", p.deliveryArea, { shouldValidate: true, shouldDirty: true });
    }
    if (p.pickupAt) {
      const normalizedPickup = normalizeToDatetimeLocal(p.pickupAt);
      if (normalizedPickup) {
        setValue("pickupAt", normalizedPickup, { shouldValidate: true, shouldDirty: true });
        // Ensure delivery is always initialized for schema validation
        // before route ETA autofill runs.
        const existingDelivery = watch("deliveryAt");
        if (!existingDelivery || !existingDelivery.trim()) {
          const pickupDate = new Date(normalizedPickup);
          if (!Number.isNaN(pickupDate.getTime())) {
            const fallbackDelivery = new Date(pickupDate.getTime() + 60 * 60 * 1000);
            const normalizedDelivery = toDatetimeLocal(fallbackDelivery.toISOString());
            if (normalizedDelivery) {
              setValue("deliveryAt", normalizedDelivery, { shouldValidate: true, shouldDirty: false });
            }
          }
        }
      }
    }
    if (p.cargoDescription) {
      setValue("cargoDescription", p.cargoDescription, { shouldValidate: true, shouldDirty: true });
    }
    if (p.weightKg != null) {
      setValue("weightKg", String(p.weightKg), { shouldValidate: true, shouldDirty: true });
    }
    if (p.urgencyLevel) {
      setValue("urgencyLevel", p.urgencyLevel, { shouldValidate: true, shouldDirty: true });
    }
    if (p.shipmentType) {
      setValue("shipmentType", p.shipmentType, { shouldValidate: true, shouldDirty: true });
    }
    if (p.vehicleType) {
      setValue("vehicleType", p.vehicleType, { shouldValidate: true, shouldDirty: true });
    }
  }, [advisorState.advisorSource, advisorState.advisorPrefill, setValue]);

  const effectiveNotifyCarrierIds = selectedCarrierIds;

  function clearAssistantTimers() {
    assistantTimerRefs.current.forEach((id) => window.clearTimeout(id));
    assistantTimerRefs.current = [];
  }

  /** Stops timed submit / automation on the quote form (manual path unchanged). */
  function stopQuoteAutomationAndTimers() {
    setManualAutomationOverride(true);
    if (aiAutoRunIntervalRef.current != null) {
      window.clearInterval(aiAutoRunIntervalRef.current);
      aiAutoRunIntervalRef.current = null;
    }
    setAiAutoRunSecondsLeft(null);
    if (automationSubmitIntervalRef.current != null) {
      window.clearInterval(automationSubmitIntervalRef.current);
      automationSubmitIntervalRef.current = null;
    }
    setAutomationReviewSecondsLeft(null);
    automationReviewStartedRef.current = false;
  }

  async function runAiAssistance() {
    clearErrors("root");
    if (!pickup || !delivery) {
      setError("root", { message: "Set pickup and delivery pins before running AI matching." });
      return;
    }
    if (!pickupArea?.trim() || !deliveryArea?.trim()) {
      setError("root", { message: "Pickup and delivery areas are required for AI matching." });
      return;
    }
    const amountRaw = typeof amount === "number" ? String(amount) : (amount ?? "").trim();
    const amountNum = amountRaw.length > 0 ? Number(amountRaw) : 0;
    if (!Number.isFinite(amountNum) || amountNum < 0) {
      setError("root", { message: "Enter a valid amount." });
      return;
    }
    const wRaw = typeof weightKg === "number" ? String(weightKg) : (weightKg ?? "").trim();
    const w = Number(wRaw);
    if (!Number.isFinite(w) || w <= 0) {
      setError("root", { message: "Enter cargo weight (kg) before AI matching." });
      return;
    }
    const st = (shipmentType ?? "").trim();
    const vt = (vehicleType ?? "").trim();
    if (!st || !vt) {
      setError("root", { message: "Enter shipment type and vehicle type before AI matching." });
      return;
    }
    if (!urgencyLevel) {
      setError("root", { message: "Select an urgency level." });
      return;
    }
    const normalizedCurrency = (currency ?? "USD").trim() || "USD";
    setAiLoading(true);
    automationReviewStartedRef.current = false;
    clearAssistantTimers();
    setAssistantEvents(["AI assistant is analyzing route and quote details to recommend the best price..."]);
    assistantTimerRefs.current.push(
      window.setTimeout(() => {
        setAssistantEvents((prev) => [
          ...prev,
          "AI finalized pricing analysis. Starting carrier matching for this quote...",
        ]);
      }, 1200)
    );
    assistantTimerRefs.current.push(
      window.setTimeout(() => {
        setAssistantEvents((prev) => [...prev, "AI is finding the best carriers for this shipment lane..."]);
      }, 2400)
    );
    try {
      const pickupAtIso = toIsoOrThrow(pickupAt, "pickup date");
      const deliveryAtIso = toIsoOrThrow(deliveryAt, "delivery date");
      const result = await customerApi.runAiQuoteAssistantSession({
        pickup,
        delivery,
        pickupArea: pickupArea.trim(),
        deliveryArea: deliveryArea.trim(),
        originSummary: watch("originSummary")?.trim() || "",
        destinationSummary: watch("destinationSummary")?.trim() || "",
        cargoDescription: watch("cargoDescription"),
        pickupAt: pickupAtIso,
        deliveryAt: deliveryAtIso,
        amount: amountNum,
        currency: normalizedCurrency,
        weightKg: w,
        shipmentType: st,
        vehicleType: vt,
        urgencyLevel,
        topCarrierCount: 5,
        ...(routePreview && routePreview.distanceMeters > 0
          ? { roadDistanceMeters: routePreview.distanceMeters }
          : {}),
      });
      setAiReco({
        recommendedAmount: result.recommendation.recommendedAmount,
        minAmount: result.recommendation.minAmount,
        maxAmount: result.recommendation.maxAmount,
        confidence: result.recommendation.confidence,
        rationale: result.recommendation.rationale,
        source: "openai_summary",
      });
      if (!amountRaw) {
        setValue("amount", String(result.recommendation.recommendedAmount), {
          shouldValidate: true,
          shouldDirty: true,
        });
      }
      setAiSession(result);
      setNearbyCarriers(result.matchedCarriers);
      setSelectedCarrierIds(result.matchedCarriers.map((carrier) => carrier.carrierProfileId));
      clearAssistantTimers();
      setAssistantEvents([]);
      for (let i = 0; i < result.events.length; i += 1) {
        const ev = result.events[i];
        window.setTimeout(() => {
          setAssistantEvents((prev) => [...prev, ev.message]);
        }, i * 600);
      }
      toast.success(`AI assistant ready. Top ${result.matchedCarriers.length} carriers selected.`);
    } catch (e) {
      clearAssistantTimers();
      setAiSession(null);
      autoRunTriggeredRef.current = false;
      setError("root", { message: getAxiosErrorMessage(e, "AI matching is unavailable right now.") });
    } finally {
      setAiLoading(false);
    }
  }

  async function approveAiAndDispatchQuote() {
    if (!aiSession) return;
    if (aiApproving) return;
    setAiApproving(true);
    try {
      const pickupAtIso = toIsoOrThrow(pickupAt, "pickup date");
      const deliveryAtIso = toIsoOrThrow(deliveryAt, "delivery date");
      const amountRaw = typeof amount === "number" ? String(amount) : (amount ?? "").trim();
      const amountNum = Number(amountRaw);
      const wRaw = typeof weightKg === "number" ? String(weightKg) : (weightKg ?? "").trim();
      const w = Number(wRaw);
      const st = (shipmentType ?? "").trim();
      const vt = (vehicleType ?? "").trim();
      const normalizedCurrency = (currency ?? "USD").trim() || "USD";
      const payload = {
        pickup,
        delivery,
        pickupAt: pickupAtIso,
        deliveryAt: deliveryAtIso,
        pickupArea: pickupArea?.trim(),
        deliveryArea: deliveryArea?.trim(),
        originSummary: watch("originSummary")?.trim() || "",
        destinationSummary: watch("destinationSummary")?.trim() || "",
        cargoDescription: watch("cargoDescription"),
        weightKg: w,
        shipmentType: st,
        vehicleType: vt,
        urgencyLevel,
        amount: amountNum,
        currency: normalizedCurrency,
        notifyCarrierProfileIds: selectedCarrierIds,
      };
      setAssistantEvents((prev) => [...prev, "I am preparing to send this quote to selected carriers."]);
      setAssistantEvents((prev) => [...prev, "AI is notifying carriers and creating your quote in backend..."]);
      const out = await customerApi.approveAiQuoteAssistantSession(aiSession.sessionId, payload);
      setAssistantEvents((prev) => [...prev, "Your quote is submitted successfully. Carriers were notified."]);
      if (advisorState.advisorSource === "advisor" && advisorState.advisorThreadId) {
        try {
          await customerApi.appendCustomerAssistantNote(
            advisorState.advisorThreadId,
            `Your quote ${out.quoteId} was created successfully and selected carriers were notified.`
          );
        } catch {
          /* best-effort: thread still shows toast + navigation */
        }
      }
      if (advisorState.advisorSource === "advisor") {
        navigate("/shipper/assistant", {
          replace: true,
          state: {
            advisorThreadId: advisorState.advisorThreadId,
            advisorPostMessage: `Your quote ${out.quoteId} is created successfully and carriers were notified.`,
          },
        });
      } else {
        toast.success("Quote generated and notifications sent to carriers.");
        navigate("/shipper/quotes", { replace: true });
      }
    } catch (e) {
      automationReviewStartedRef.current = false;
      setError("root", { message: getAxiosErrorMessage(e, "Could not dispatch AI-assisted quote.") });
    } finally {
      setAiApproving(false);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps -- runAiAssistance reads latest form state when the timer fires
  useEffect(() => {
    if (advisorState.advisorSource !== "advisor" || !advisorState.advisorAutoRunAiAgent) return;
    if (manualAutomationOverride) return;
    if (aiLoading) return;
    if (aiSession) return;
    if (autoRunTriggeredRef.current) return;
    if (!pickup || !delivery || !pickupArea?.trim() || !deliveryArea?.trim()) return;
    if (!pickupAt || !deliveryAt || !cargoDescription?.trim() || !shipmentType?.trim() || !vehicleType?.trim()) return;
    const w = Number(typeof weightKg === "number" ? String(weightKg) : (weightKg ?? "").trim());
    if (!Number.isFinite(w) || w <= 0 || !urgencyLevel) return;

    let sec = 10;
    setAiAutoRunSecondsLeft(sec);
    const id = window.setInterval(() => {
      sec -= 1;
      if (sec > 0) {
        setAiAutoRunSecondsLeft(sec);
      } else {
        window.clearInterval(id);
        aiAutoRunIntervalRef.current = null;
        setAiAutoRunSecondsLeft(null);
        autoRunTriggeredRef.current = true;
        void runAiAssistance();
      }
    }, 1000);
    aiAutoRunIntervalRef.current = id;
    return () => {
      window.clearInterval(id);
      if (aiAutoRunIntervalRef.current === id) aiAutoRunIntervalRef.current = null;
      setAiAutoRunSecondsLeft(null);
    };
  }, [
    advisorState.advisorSource,
    advisorState.advisorAutoRunAiAgent,
    manualAutomationOverride,
    aiSession,
    aiLoading,
    pickup,
    delivery,
    pickupArea,
    deliveryArea,
    pickupAt,
    deliveryAt,
    cargoDescription,
    shipmentType,
    vehicleType,
    weightKg,
    urgencyLevel,
  ]);

  useEffect(() => {
    if (advisorState.advisorSource !== "advisor" || !advisorState.advisorFullAutomate) return;
    if (manualAutomationOverride) return;
    if (!aiSession || aiLoading) return;
    if (automationReviewStartedRef.current) return;
    automationReviewStartedRef.current = true;
    let sec = 10;
    setAutomationReviewSecondsLeft(sec);
    const id = window.setInterval(() => {
      sec -= 1;
      setAutomationReviewSecondsLeft(Math.max(0, sec));
      if (sec <= 0) {
        window.clearInterval(id);
        if (automationSubmitIntervalRef.current === id) automationSubmitIntervalRef.current = null;
        void approveAiAndDispatchQuote();
      }
    }, 1000);
    automationSubmitIntervalRef.current = id;
    return () => {
      window.clearInterval(id);
      if (automationSubmitIntervalRef.current === id) automationSubmitIntervalRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot automation after AI session is ready
  }, [
    aiSession?.sessionId,
    advisorState.advisorSource,
    advisorState.advisorFullAutomate,
    manualAutomationOverride,
  ]);

  const aiPreRunCountdownActive =
    advisorState.advisorSource === "advisor" &&
    advisorState.advisorAutoRunAiAgent &&
    !manualAutomationOverride &&
    aiAutoRunSecondsLeft != null &&
    !aiSession &&
    !aiLoading;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <ShipperBackLink to="/shipper/quotes">Back to quotes</ShipperBackLink>
        <h1 className="mt-1.5 text-lg font-semibold tracking-tight text-slate-900">New quote request</h1>
        <p className="text-sm text-slate-600">
          Set <strong>pickup</strong> and <strong>delivery</strong> pins on the map (required).{" "}
          <strong>Pickup and delivery areas</strong> fill in automatically from each pin (you can edit them). Carriers
          see this lane in listings (e.g. Brampton → Toronto). Optional <strong>site notes</strong> are only for docks,
          gates, or contacts—not the main route line.
        </p>
      </div>

      <form className={clsx(cardSurface, "space-y-3 p-4")}>
        {errors.root && (
          <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{errors.root.message}</div>
        )}

        <QuoteRouteMapPicker
          pickup={pickup ?? null}
          delivery={delivery ?? null}
          plannedRoadRoute={routePreview?.geometry ?? null}
          nearbyCarriers={aiSession ? nearbyCarriers : []}
          selectedNearbyCarrierIds={aiSession ? selectedCarrierIds : []}
          nearbyPickupCircleMeters={nearbyCircleMeters || undefined}
          onToggleNearbyCarrier={(carrierProfileId, checked) => {
            setSelectedCarrierIds((prev) =>
              checked ? [...new Set([...prev, carrierProfileId])] : prev.filter((id) => id !== carrierProfileId)
            );
          }}
          interactive
          activePin={activePin}
          onActivePinChange={setActivePin}
          onPlace={(which, pt) => {
            setValue(which, pt, { shouldValidate: true, shouldDirty: true });
            const areaField = which === "pickup" ? "pickupArea" : "deliveryArea";
            void (async () => {
              try {
                const label = await customerApi.reverseGeocodePlaceName(pt.lat, pt.lng);
                if (label) {
                  setValue(areaField, label, { shouldValidate: true, shouldDirty: true });
                }
              } catch {
                /* keep existing area text if geocode fails */
              }
            })();
          }}
        />
        {(errors.pickup?.message || errors.delivery?.message) && (
          <p className="text-xs text-red-600">{errors.pickup?.message ?? errors.delivery?.message}</p>
        )}
        {routeLoading ? <p className="text-xs text-slate-500">Loading route preview…</p> : null}
        {routePreview ? (
          <p className="text-xs text-slate-600">
            Planned route:{" "}
            <strong>{(routePreview.distanceMeters / 1000).toFixed(1)} km</strong> · ETA{" "}
            <strong>{Math.round(routePreview.durationSeconds / 60)} min</strong>
            {routePreview.etaIso ? ` · Arrival ${new Date(routePreview.etaIso).toLocaleString()}` : ""}
          </p>
        ) : null}
        {routeNotice ? <p className="text-xs text-amber-700">{routeNotice}</p> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>Pickup city or region</label>
            <input
              className={fieldInput}
              placeholder="e.g. Brampton, ON"
              {...register("pickupArea")}
            />
            {errors.pickupArea && <p className="mt-1 text-xs text-red-600">{errors.pickupArea.message}</p>}
          </div>
          <div>
            <label className={fieldLabel}>Delivery city or region</label>
            <input
              className={fieldInput}
              placeholder="e.g. Toronto, ON"
              {...register("deliveryArea")}
            />
            {errors.deliveryArea && <p className="mt-1 text-xs text-red-600">{errors.deliveryArea.message}</p>}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>Pickup date &amp; time</label>
            <input type="datetime-local" min={minDateTimeLocal} className={fieldInput} {...register("pickupAt")} />
            {errors.pickupAt && <p className="mt-1 text-xs text-red-600">{errors.pickupAt.message}</p>}
          </div>
          <div>
            <label className={fieldLabel}>Delivery date &amp; time</label>
            <input type="datetime-local" min={minDateTimeLocal} className={fieldInput} {...register("deliveryAt")} />
            {errors.deliveryAt && <p className="mt-1 text-xs text-red-600">{errors.deliveryAt.message}</p>}
          </div>
        </div>

        <div>
          <label className={fieldLabel}>Pickup site notes (optional)</label>
          <input className={fieldInput} placeholder="e.g. Loading dock B, gate code…" {...register("originSummary")} />
          {errors.originSummary && (
            <p className="mt-1 text-xs text-red-600">{errors.originSummary.message}</p>
          )}
        </div>
        <div>
          <label className={fieldLabel}>Delivery site notes (optional)</label>
          <input className={fieldInput} placeholder="e.g. Receiving hours, contact on site…" {...register("destinationSummary")} />
          {errors.destinationSummary && (
            <p className="mt-1 text-xs text-red-600">{errors.destinationSummary.message}</p>
          )}
        </div>
        <div>
          <label className={fieldLabel}>Cargo description</label>
          <textarea rows={4} className={fieldInput} {...register("cargoDescription")} />
          {errors.cargoDescription && (
            <p className="mt-1 text-xs text-red-600">{errors.cargoDescription.message}</p>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>Weight (kg)</label>
            <input type="number" min={0} step="any" className={fieldInput} {...register("weightKg")} />
            {errors.weightKg && <p className="mt-1 text-xs text-red-600">{errors.weightKg.message}</p>}
          </div>
          <div>
            <label className={fieldLabel}>Urgency level</label>
            <select className={fieldInput} {...register("urgencyLevel")}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>Shipment type</label>
            <input className={fieldInput} placeholder="e.g. FTL / LTL / Reefer" {...register("shipmentType")} />
          </div>
          <div>
            <label className={fieldLabel}>Vehicle type</label>
            <input className={fieldInput} placeholder="e.g. Dry Van / Flatbed" {...register("vehicleType")} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>Estimated amount</label>
            <input type="number" step="any" min={0} className={fieldInput} {...register("amount")} />
            {errors.amount && <p className="mt-1 text-xs text-red-600">{errors.amount.message}</p>}
          </div>
          <div>
            <label className={fieldLabel}>Currency</label>
            <input className={fieldInput} {...register("currency")} />
            {errors.currency && <p className="mt-1 text-xs text-red-600">{errors.currency.message}</p>}
          </div>
        </div>
        <div className="rounded-md border border-teal-200 bg-teal-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-slate-900">AI price recommendation + Carrier matching</p>
            <button
              type="button"
              onClick={() => {
                if (aiAutoRunIntervalRef.current != null) {
                  window.clearInterval(aiAutoRunIntervalRef.current);
                  aiAutoRunIntervalRef.current = null;
                }
                setAiAutoRunSecondsLeft(null);
                autoRunTriggeredRef.current = true;
                void runAiAssistance();
              }}
              disabled={aiLoading}
              aria-label={
                aiLoading
                  ? "AI agent running"
                  : aiPreRunCountdownActive
                    ? `Run AI agent, starts automatically in ${aiAutoRunSecondsLeft} seconds`
                    : "Run AI agent"
              }
              title={
                aiLoading
                  ? "AI agent running"
                  : aiPreRunCountdownActive
                    ? `Starts automatically in ${aiAutoRunSecondsLeft}s — click to run now`
                    : "Run AI agent"
              }
              className={clsx(btnSecondary, aiGlowTeal, "gap-2 disabled:opacity-60")}
            >
              <AiWaveIcon accent="teal" size="xxl" working={aiLoading || aiPreRunCountdownActive} />
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
                <span>{aiLoading ? "Running…" : "Run AI agent"}</span>
                {aiPreRunCountdownActive ? (
                  <span className="tabular-nums text-sm font-semibold text-teal-800" aria-live="polite">
                    {aiAutoRunSecondsLeft}s
                  </span>
                ) : null}
              </span>
            </button>
          </div>
          {!aiSession ? (
            <p className="mt-1 text-xs text-slate-600">
              Finds nearby carriers, recommends quote pricing, and selects top carriers for request dispatch.
            </p>
          ) : (
            <div className="mt-2 space-y-1 text-sm text-slate-700">
              {assistantEvents.map((msg, idx) => (
                <p key={`${msg}-${idx}`}>{msg}</p>
              ))}
              <p className="text-xs text-slate-600">
                Selected recipients: <strong>{aiSession.matchedCarriers.length}</strong>
              </p>
              {aiReco ? (
                <div className="mt-2 space-y-1 text-sm text-slate-700">
                  <p>
                    Suggested price: <strong>{aiReco.recommendedAmount}</strong> {currency} (range {aiReco.minAmount} -{" "}
                    {aiReco.maxAmount})
                  </p>
                  <p className="text-xs text-slate-500">Confidence: {aiReco.confidence}</p>
                </div>
              ) : null}
            </div>
          )}
          {advisorState.advisorSource === "advisor" &&
          advisorState.advisorFullAutomate &&
          (manualAutomationOverride ||
            aiLoading ||
            aiSession ||
            (advisorState.advisorAutoRunAiAgent && aiAutoRunSecondsLeft != null && !manualAutomationOverride)) ? (
            <div className="mt-3 border-t border-teal-200 pt-3">
              {!manualAutomationOverride &&
              (aiLoading ||
                aiSession ||
                (aiAutoRunSecondsLeft != null && !aiLoading && !aiSession)) ? (
                <div className="space-y-2">
                  {aiLoading ? (
                    <p className="text-xs font-medium text-slate-700">Running AI matching…</p>
                  ) : null}
                  {aiSession ? (
                    <>
                      {automationReviewSecondsLeft != null ? (
                        <p className="text-xs font-medium text-amber-900">
                          Auto-submit in <strong>{automationReviewSecondsLeft}</strong>s — review carrier selection below,
                          then this quote will be sent automatically.
                        </p>
                      ) : null}
                      <button
                        type="button"
                        className={clsx(btnSecondary, "text-xs")}
                        onClick={stopQuoteAutomationAndTimers}
                      >
                        Stop automation & edit manually
                      </button>
                    </>
                  ) : aiAutoRunSecondsLeft != null && !aiLoading ? (
                    <button
                      type="button"
                      className={clsx(btnSecondary, "text-xs")}
                      onClick={stopQuoteAutomationAndTimers}
                    >
                      Stop automation & edit manually
                    </button>
                  ) : null}
                </div>
              ) : null}
              {manualAutomationOverride ? (
                <p className="text-xs text-slate-600">
                  <span className="font-medium text-slate-800">Manual mode.</span> Use Run AI agent and Approve when you
                  are ready.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        {aiSession && nearbyCarriers.length > 0 ? (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-medium text-slate-900">Carrier notification targeting</p>
            <>
              <p className="mt-1 text-xs text-slate-600">
                AI-matched carriers are shown on map and selected by default. Uncheck any carrier you do not want to notify.
              </p>
              <p className="mt-1 text-xs text-slate-700">
                Notification recipients now: <strong>{effectiveNotifyCarrierIds.length}</strong> (selected)
              </p>
              <div className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1">
                {nearbyCarriers.map((carrier) => {
                  const checked = selectedCarrierIds.includes(carrier.carrierProfileId);
                  return (
                    <label
                      key={carrier.carrierProfileId}
                      className="flex cursor-pointer items-center justify-between rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"
                    >
                      <span className="truncate pr-2">
                        <strong>{carrier.companyName}</strong> - {carrier.contactName}
                      </span>
                      <span className="shrink-0 text-slate-500">
                        {carrier.ratingAverage != null && carrier.ratingCount != null && carrier.ratingCount > 0
                          ? `${carrier.ratingAverage.toFixed(1)}★ `
                          : ""}
                        {(carrier.distanceMeters / 1000).toFixed(1)} km
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...selectedCarrierIds, carrier.carrierProfileId]
                              : selectedCarrierIds.filter((id) => id !== carrier.carrierProfileId);
                            setSelectedCarrierIds(next);
                          }}
                          className="ml-2 align-middle"
                        />
                      </span>
                    </label>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void approveAiAndDispatchQuote()}
                  disabled={aiApproving}
                  aria-label={aiApproving ? "Notifying carriers" : "Approve and notify carriers"}
                  title={aiApproving ? "Notifying carriers" : "Approve and notify carriers"}
                  className={clsx(btnPrimaryTeal, aiGlowTeal, "gap-2 disabled:opacity-60")}
                >
                  <AiWaveIcon accent="teal" size="xxl" working={aiApproving} />
                  <span>{aiApproving ? "Notifying..." : "Approve and notify to carriers"}</span>
                </button>
                <button type="button" onClick={() => navigate("/shipper/quotes")} className={btnSecondary}>
                  Cancel the quote
                </button>
              </div>
            </>
          </div>
        ) : null}
      </form>
    </div>
  );
}
