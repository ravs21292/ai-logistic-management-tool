import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import clsx from "clsx";
import * as customerApi from "@/api/customerApi";
import type { NearbyCarrierCandidate, QuoteOrchestrationRun, RoutePreview } from "@/api/types";
import { OrchestrationPipelineView } from "@/components/OrchestrationPipelineView";
import { QuoteRouteMapPicker } from "@/components/QuoteRouteMapPicker";
import { btnPrimaryTeal, btnSecondary, cardSurface, fieldInput, fieldLabel } from "@/lib/uiClasses";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";
import {
  clearOrchestrationStartIntent,
  markQuoteActionConsumed,
  readOrchestrationStartIntent,
  releaseOrchestrationStartLock,
  scheduleOrchestrationActionsConsumed,
  tryAcquireOrchestrationStartLock,
} from "@/lib/consumedQuoteActions";

const VEHICLE_TYPE_OPTIONS = [
  { value: "Refrigerated trailer", label: "Freezer" },
  { value: "Flatbed", label: "Flatbed" },
  { value: "Dry Van", label: "Dry van" },
] as const;

function toDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toTimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CustomerQuoteOrchestrationPage() {
  const { runId } = useParams<{ runId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = (location.state ?? {}) as {
    advisorThreadId?: string;
    orchestrationThreadId?: string;
    orchestrationRawMessage?: string;
    orchestrationMessageId?: string;
  };
  const advisorThreadId = locationState.advisorThreadId;
  const [starting, setStarting] = useState(runId === "start");

  const [run, setRun] = useState<QuoteOrchestrationRun | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [carriers, setCarriers] = useState<NearbyCarrierCandidate[]>([]);
  const [selectedCarrierIds, setSelectedCarrierIds] = useState<string[]>([]);

  const [pickup, setPickup] = useState<{ lat: number; lng: number } | null>(null);
  const [delivery, setDelivery] = useState<{ lat: number; lng: number } | null>(null);
  const [pickupArea, setPickupArea] = useState("");
  const [deliveryArea, setDeliveryArea] = useState("");
  const [pickupAt, setPickupAt] = useState("");
  const [deliveryAt, setDeliveryAt] = useState("");
  const [cargoDescription, setCargoDescription] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [shipmentType, setShipmentType] = useState("");
  const [vehicleType, setVehicleType] = useState("Dry Van");
  const [quoteType, setQuoteType] = useState<"normal" | "urgent">("normal");
  const [urgencyLevel, setUrgencyLevel] = useState<"low" | "normal" | "high" | "critical">("normal");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [routePreview, setRoutePreview] = useState<RoutePreview | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [deliveryAtAuto, setDeliveryAtAuto] = useState(true);
  const [laneSubmitting, setLaneSubmitting] = useState(false);
  const [plannerSubmitting, setPlannerSubmitting] = useState(false);

  const goBackToAdvisor = () => {
    const threadId = advisorThreadId ?? run?.threadId;
    if (locationState.orchestrationMessageId) {
      markQuoteActionConsumed(locationState.orchestrationMessageId);
    }
    if (threadId) scheduleOrchestrationActionsConsumed(threadId);
    navigate("/shipper/assistant", {
      state: { advisorThreadId: threadId },
    });
  };

  const loadRun = useCallback(async () => {
    if (!runId) return null;
    const data = await customerApi.getQuoteOrchestrationRun(runId);
    setRun(data);
    return data;
  }, [runId]);

  useEffect(() => {
    if (runId !== "start") return;
    const intent = readOrchestrationStartIntent();
    const tid = locationState.orchestrationThreadId ?? intent?.threadId ?? "";
    const raw = locationState.orchestrationRawMessage ?? intent?.rawMessage ?? "";
    if (!tid || !raw) {
      setErr("Missing orchestration context. Open the advisor and try again.");
      setStarting(false);
      return;
    }
    if (!tryAcquireOrchestrationStartLock(tid)) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const created = await customerApi.startQuoteOrchestrationRun({ threadId: tid, rawMessage: raw });
        if (cancelled) return;
        clearOrchestrationStartIntent();
        if (locationState.orchestrationMessageId) {
          markQuoteActionConsumed(locationState.orchestrationMessageId);
        }
        navigate(`/shipper/quotes/orchestrate/${created.id}`, {
          replace: true,
          state: {
            advisorThreadId: locationState.advisorThreadId ?? tid,
            orchestrationMessageId: locationState.orchestrationMessageId,
          },
        });
      } catch (e) {
        releaseOrchestrationStartLock(tid);
        if (!cancelled) {
          setErr(getAxiosErrorMessage(e, "Could not start quote orchestration"));
          setStarting(false);
          toast.error(getAxiosErrorMessage(e, "Could not start quote orchestration"));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    runId,
    locationState.orchestrationThreadId,
    locationState.orchestrationRawMessage,
    locationState.orchestrationMessageId,
    locationState.advisorThreadId,
    navigate,
  ]);

  useEffect(() => {
    if (!runId || runId === "start") return;
    let cancelled = false;
    const tick = async () => {
      try {
        const data = await loadRun();
        if (!cancelled) setErr(null);
        if (
          data &&
          (data.status === "awaiting_human" ||
            data.status === "completed" ||
            data.status === "cancelled" ||
            data.status === "failed")
        ) {
          return "stop";
        }
      } catch (e) {
        if (!cancelled) setErr(getAxiosErrorMessage(e, "Could not load orchestration run"));
      }
      return "continue";
    };
    void tick();
    const pollMs = 2500;
    const id = window.setInterval(async () => {
      const r = await tick();
      if (r === "stop") window.clearInterval(id);
    }, pollMs);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [runId, loadRun]);

  useEffect(() => {
    if (!run || run.status !== "awaiting_human" || !run.draft) return;
    const d = run.draft;
    if (d.pickup) setPickup(d.pickup);
    if (d.delivery) setDelivery(d.delivery);
    if (d.pickupArea) setPickupArea(d.pickupArea);
    if (d.deliveryArea) setDeliveryArea(d.deliveryArea);
    if (d.pickupAt) setPickupAt(toDatetimeLocal(d.pickupAt));
    if (d.deliveryAt) setDeliveryAt(toDatetimeLocal(d.deliveryAt));
    if (d.cargoDescription) setCargoDescription(d.cargoDescription);
    if (d.weightKg != null) setWeightKg(String(d.weightKg));
    if (d.shipmentType) setShipmentType(d.shipmentType);
    if (d.vehicleType) setVehicleType(d.vehicleType);
    if (d.urgencyLevel) {
      setUrgencyLevel(d.urgencyLevel);
      setQuoteType(d.urgencyLevel === "high" || d.urgencyLevel === "critical" ? "urgent" : "normal");
    }
    if (d.recommendedAmount != null) setAmount(String(d.recommendedAmount));
    if (d.currency) setCurrency(d.currency);
    setSelectedCarrierIds(d.matchedCarrierProfileIds ?? []);
  }, [run?.status, run?.id]);

  const showReview = run?.status === "awaiting_human";
  const carriersStepDone = Boolean(
    run?.steps.some((s) => s.taskId === "find_carriers" && s.status === "done")
  );

  useEffect(() => {
    if (!pickup || (!showReview && !carriersStepDone)) {
      if (!showReview) setCarriers([]);
      return;
    }
    let cancelled = false;
    void customerApi.getNearbyCarriers({ pickupLat: pickup.lat, pickupLng: pickup.lng, limit: 15 }).then((res) => {
      if (cancelled) return;
      const matched = new Set(run?.draft?.matchedCarrierProfileIds ?? []);
      const items =
        matched.size > 0 ? res.items.filter((c) => matched.has(c.carrierProfileId)) : res.items;
      setCarriers(items);
      if (showReview && selectedCarrierIds.length === 0 && items.length > 0) {
        setSelectedCarrierIds(items.map((c) => c.carrierProfileId));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pickup, carriersStepDone, showReview, run?.draft?.matchedCarrierProfileIds, run?.id]);

  useEffect(() => {
    if (!run || run.status !== "awaiting_planner_input" || !run.draft) return;
    if (run.draft.urgencyLevel === "high" || run.draft.urgencyLevel === "critical") {
      setQuoteType("urgent");
    }
  }, [run?.status, run?.id, run?.draft?.urgencyLevel]);

  useEffect(() => {
    if (!run || run.status !== "awaiting_lane_input" || !run.draft) return;
    const d = run.draft;
    if (d.pickupArea && !pickupArea) setPickupArea(d.pickupArea);
    if (d.deliveryArea && !deliveryArea) setDeliveryArea(d.deliveryArea);
    if (d.pickup && !pickup) setPickup(d.pickup);
    if (d.delivery && !delivery) setDelivery(d.delivery);
    if (!pickupAt) {
      const mode = d.laneCaptureMode;
      if (d.pickupAt && (mode === "lane_time" || mode === "lane_with_date")) {
        setPickupAt(toTimeLocal(d.pickupAt));
      } else if (d.pickupAt) {
        setPickupAt(toDatetimeLocal(d.pickupAt));
      }
    }
  }, [run?.status, run?.id, run?.draft?.pickupArea, run?.draft?.deliveryArea, run?.draft?.pickupAt, run?.draft?.laneCaptureMode]);

  const isActiveRun =
    run?.status === "planning" ||
    run?.status === "running" ||
    run?.status === "awaiting_planner_input" ||
    run?.status === "awaiting_lane_input";
  const awaitingPlanner = run?.status === "awaiting_planner_input";
  const awaitingLane = run?.status === "awaiting_lane_input";
  const showCarrierMap = Boolean(pickup && carriersStepDone && !showReview);
  const showOrchestration = Boolean(run);
  const showLoading = (starting || !run) && !err;

  const missingReviewFields: string[] = [];
  if (showReview && run?.draft) {
    if (!pickup || !pickupArea.trim()) missingReviewFields.push("complete pickup address");
    if (!delivery || !deliveryArea.trim()) missingReviewFields.push("complete delivery address");
    if (!pickupAt.trim()) missingReviewFields.push("pickup date and time");
    if (!deliveryAt.trim()) missingReviewFields.push("delivery date and time");
  }

  const needsRoutePreview = (awaitingLane || showReview) && Boolean(pickup && delivery);

  useEffect(() => {
    if (!needsRoutePreview) {
      setRoutePreview(null);
      setRouteLoading(false);
      return;
    }
    let cancelled = false;
    setRouteLoading(true);
    if (!pickup || !delivery) return;
    const p = pickup;
    const d = delivery;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const preview = await customerApi.getRoutePreview({
            pickupLat: p.lat,
            pickupLng: p.lng,
            deliveryLat: d.lat,
            deliveryLng: d.lng,
            pickupAt: pickupAt ? new Date(pickupAt).toISOString() : undefined,
          });
          if (!cancelled) setRoutePreview(preview);
        } catch {
          if (!cancelled) setRoutePreview(null);
        } finally {
          if (!cancelled) setRouteLoading(false);
        }
      })();
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [needsRoutePreview, pickup, delivery, pickupAt]);

  useEffect(() => {
    if (!routePreview || !pickupAt || !deliveryAtAuto) return;
    const pickupDate = new Date(pickupAt);
    if (Number.isNaN(pickupDate.getTime())) return;
    const autoDelivery = new Date(pickupDate.getTime() + routePreview.durationSeconds * 1000);
    const nextLocal = toDatetimeLocal(autoDelivery.toISOString());
    if (nextLocal && deliveryAt !== nextLocal) {
      setDeliveryAt(nextLocal);
    }
  }, [routePreview, pickupAt, deliveryAtAuto, deliveryAt]);

  async function handleApprove() {
    if (!runId || !pickup || !delivery) {
      toast.error("Pickup and delivery are required.");
      return;
    }
    setSubmitting(true);
    try {
      const out = await customerApi.resumeQuoteOrchestrationRun(runId, {
        action: "approve",
        overrides: {
          pickup,
          delivery,
          pickupArea: pickupArea.trim(),
          deliveryArea: deliveryArea.trim(),
          pickupAt: new Date(pickupAt).toISOString(),
          deliveryAt: new Date(deliveryAt).toISOString(),
          cargoDescription,
          weightKg: Number(weightKg),
          shipmentType,
          vehicleType,
          urgencyLevel,
          amount: Number(amount),
          currency,
          notifyCarrierProfileIds: selectedCarrierIds,
        },
      });
      toast.success(out.threadMessage);
      const threadId = advisorThreadId ?? run?.threadId;
      if (locationState.orchestrationMessageId) {
        markQuoteActionConsumed(locationState.orchestrationMessageId);
      }
      if (threadId) scheduleOrchestrationActionsConsumed(threadId);
      navigate("/shipper/assistant", {
        replace: true,
        state: { advisorThreadId: threadId, advisorPostMessage: out.threadMessage },
      });
    } catch (e) {
      toast.error(getAxiosErrorMessage(e, "Could not submit quote"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    if (!runId) return;
    setSubmitting(true);
    try {
      const out = await customerApi.resumeQuoteOrchestrationRun(runId, { action: "cancel" });
      toast.message(out.threadMessage);
      const threadId = advisorThreadId ?? run?.threadId;
      if (locationState.orchestrationMessageId) {
        markQuoteActionConsumed(locationState.orchestrationMessageId);
      }
      if (threadId) scheduleOrchestrationActionsConsumed(threadId);
      navigate("/shipper/assistant", {
        replace: true,
        state: { advisorThreadId: threadId },
      });
    } catch (e) {
      toast.error(getAxiosErrorMessage(e, "Could not cancel"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <button type="button" onClick={goBackToAdvisor} className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline">
          <svg className="h-3.5 w-3.5 shrink-0 text-slate-400" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
            <path
              fillRule="evenodd"
              d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z"
              clipRule="evenodd"
            />
          </svg>
          Back to logistics advisor
        </button>
        <h1 className="mt-1.5 text-lg font-semibold tracking-tight text-slate-900">Quote orchestration</h1>
      </div>

      {err ? <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div> : null}

      {showLoading ? (
        <div className={clsx(cardSurface, "p-6 text-sm text-slate-600")}>
          {starting ? "Starting quote orchestration…" : "Loading orchestration…"}
        </div>
      ) : null}

      {showOrchestration && run ? (
        <div className="space-y-4">
          <OrchestrationPipelineView
            run={run}
            isActiveRun={isActiveRun}
            plannerForm={
              awaitingPlanner
                ? {
                    quoteType,
                    plannerSummary: run.draft?.plannerSummary ?? null,
                    onQuoteType: setQuoteType,
                    submitting: plannerSubmitting,
                    onSubmit: () => {
                      if (!runId) return;
                      setPlannerSubmitting(true);
                      void customerApi
                        .submitQuoteOrchestrationPlanner(runId, { quoteType })
                        .then((updated) => {
                          setRun(updated);
                          setUrgencyLevel(quoteType === "urgent" ? "high" : "normal");
                          setErr(null);
                        })
                        .catch((e) => toast.error(getAxiosErrorMessage(e, "Could not save quote type")))
                        .finally(() => setPlannerSubmitting(false));
                    },
                  }
                : undefined
            }
            laneForm={
              awaitingLane
                ? {
                    pickup,
                    delivery,
                    pickupArea,
                    deliveryArea,
                    pickupAt,
                    pickupDateOnly: run.draft?.pickupDateOnly ?? null,
                    laneCaptureMode: run.draft?.laneCaptureMode ?? null,
                    onPickup: setPickup,
                    onDelivery: setDelivery,
                    onPickupArea: setPickupArea,
                    onDeliveryArea: setDeliveryArea,
                    onPickupAt: setPickupAt,
                    routePreview,
                    routeLoading,
                    submitting: laneSubmitting,
                    onSubmit: () => {
                      const mode = run.draft?.laneCaptureMode;
                      const dateOnly = run.draft?.pickupDateOnly;
                      if (!runId || !pickupArea.trim() || !deliveryArea.trim() || !pickupAt.trim()) {
                        toast.error("Pickup address, delivery address, and pickup time are required.");
                        return;
                      }
                      if (!pickup || !delivery) {
                        toast.error(
                          "Could not locate one or both addresses on the map. Adjust the address or click the map to set pins."
                        );
                        return;
                      }
                      let pickupAtPayload = pickupAt.trim();
                      const timeOnly =
                        mode === "lane_time" || (mode === "lane_with_date" && Boolean(dateOnly));
                      if (timeOnly && dateOnly && /^\d{1,2}:\d{2}$/.test(pickupAtPayload)) {
                        pickupAtPayload = pickupAtPayload;
                      } else {
                        const parsed = new Date(pickupAt);
                        if (Number.isNaN(parsed.getTime())) {
                          toast.error("Enter a valid pickup date and time.");
                          return;
                        }
                        pickupAtPayload = parsed.toISOString();
                      }
                      setLaneSubmitting(true);
                      void customerApi
                        .submitQuoteOrchestrationLane(runId, {
                          pickupArea: pickupArea.trim(),
                          deliveryArea: deliveryArea.trim(),
                          pickupAt: pickupAtPayload,
                          pickup,
                          delivery,
                        })
                        .then((updated) => {
                          setRun(updated);
                          setErr(null);
                        })
                        .catch((e) => toast.error(getAxiosErrorMessage(e, "Could not confirm lane")))
                        .finally(() => setLaneSubmitting(false));
                    },
                  }
                : undefined
            }
          />
        </div>
      ) : null}

      {run?.status === "failed" ? (
        <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {run.errorMessage ?? "Orchestration failed."}
        </div>
      ) : null}

      {showCarrierMap ? (
        <div className={clsx(cardSurface, "p-4")}>
          <p className="mb-2 text-sm font-medium text-slate-900">
            {carriersStepDone && !showReview ? "Carriers near pickup" : "Route & nearby carriers"}
          </p>
          {carriers.length === 0 && carriersStepDone ? (
            <p className="mb-2 text-xs text-slate-500">No carrier locations to show on the map yet.</p>
          ) : null}
          <QuoteRouteMapPicker
            pickup={pickup}
            delivery={delivery}
            plannedRoadRoute={routePreview?.geometry ?? null}
            pickupLabel={pickupArea}
            deliveryLabel={deliveryArea}
            heightClass="h-[220px]"
            interactive={false}
            markerStyle="pin"
            nearbyCarriers={carriers}
            selectedNearbyCarrierIds={selectedCarrierIds}
            onToggleNearbyCarrier={
              showReview
                ? (id, checked) => {
                    setSelectedCarrierIds((prev) =>
                      checked ? [...prev, id] : prev.filter((x) => x !== id)
                    );
                  }
                : undefined
            }
          />
        </div>
      ) : null}

      {showReview && run ? (
        <div className="space-y-4">
          <div className={clsx(cardSurface, "border-emerald-200 bg-emerald-50/40 p-4")}>
            <h2 className="text-sm font-semibold text-slate-900">Review your quote</h2>
            <p className="mt-1 text-xs text-slate-600">
              Agents finished. Edit any field, then approve to notify carriers or cancel to return to the advisor.
            </p>
            {run.draft?.negotiationSummary ? (
              <p className="mt-2 text-xs text-slate-700">{run.draft.negotiationSummary}</p>
            ) : null}
            {run.draft?.riskSummary ? (
              <p className="mt-1 text-xs text-amber-800">Risk: {run.draft.riskSummary}</p>
            ) : null}
          </div>

          {missingReviewFields.length > 0 ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Agents need you to confirm: {missingReviewFields.join("; ")}.
            </div>
          ) : null}

          <div className={clsx(cardSurface, "p-4")}>
            {routeLoading ? (
              <p className="mb-2 text-xs text-slate-500">Loading driving route…</p>
            ) : routePreview ? (
              <p className="mb-2 text-xs text-slate-600">
                Driving route: {Math.round(routePreview.distanceMeters / 1000)} km · ~
                {Math.max(1, Math.round(routePreview.durationSeconds / 3600))} h transit
              </p>
            ) : null}
            <QuoteRouteMapPicker
              pickup={pickup}
              delivery={delivery}
              plannedRoadRoute={routePreview?.geometry ?? null}
              pickupLabel={pickupArea}
              deliveryLabel={deliveryArea}
              heightClass="h-[240px]"
              interactive
              markerStyle="pin"
              nearbyCarriers={carriers}
              selectedNearbyCarrierIds={selectedCarrierIds}
              onToggleNearbyCarrier={(id, checked) => {
                setSelectedCarrierIds((prev) => (checked ? [...prev, id] : prev.filter((x) => x !== id)));
              }}
            />
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className={fieldLabel}>Pickup address</label>
                <input className={fieldInput} value={pickupArea} onChange={(e) => setPickupArea(e.target.value)} />
              </div>
              <div>
                <label className={fieldLabel}>Delivery address</label>
                <input className={fieldInput} value={deliveryArea} onChange={(e) => setDeliveryArea(e.target.value)} />
              </div>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className={fieldLabel}>Pickup date & time</label>
                <input
                  type="datetime-local"
                  className={fieldInput}
                  value={pickupAt}
                  onChange={(e) => {
                    setPickupAt(e.target.value);
                    setDeliveryAtAuto(true);
                  }}
                />
              </div>
              <div>
                <label className={fieldLabel}>Delivery date & time</label>
                <input
                  type="datetime-local"
                  className={fieldInput}
                  value={deliveryAt}
                  onChange={(e) => {
                    setDeliveryAt(e.target.value);
                    setDeliveryAtAuto(false);
                  }}
                />
                {deliveryAtAuto && routePreview ? (
                  <p className="mt-1 text-xs text-slate-500">Estimated from driving distance</p>
                ) : null}
              </div>
            </div>
            <div className="mt-3">
              <label className={fieldLabel}>Cargo description</label>
              <textarea rows={3} className={fieldInput} value={cargoDescription} onChange={(e) => setCargoDescription(e.target.value)} />
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className={fieldLabel}>Weight (kg)</label>
                <input className={fieldInput} value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
              </div>
              <div>
                <label className={fieldLabel}>Amount</label>
                <input className={fieldInput} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className={fieldLabel}>Shipment type</label>
                <input className={fieldInput} value={shipmentType} onChange={(e) => setShipmentType(e.target.value)} />
              </div>
              <div>
                <label className={fieldLabel}>Vehicle type</label>
                <select className={fieldInput} value={vehicleType} onChange={(e) => setVehicleType(e.target.value)}>
                  {VEHICLE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {carriers.length > 0 ? (
              <div className="mt-4">
                <p className="text-sm font-medium text-slate-900">Notify carriers</p>
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                  {carriers.map((c) => (
                    <li key={c.carrierProfileId}>
                      <label className="flex cursor-pointer items-center justify-between rounded border border-slate-200 bg-white px-2 py-1.5 text-xs">
                        <span>{c.companyName}</span>
                        <input
                          type="checkbox"
                          checked={selectedCarrierIds.includes(c.carrierProfileId)}
                          onChange={(e) => {
                            setSelectedCarrierIds((prev) =>
                              e.target.checked
                                ? [...prev, c.carrierProfileId]
                                : prev.filter((id) => id !== c.carrierProfileId)
                            );
                          }}
                        />
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={btnPrimaryTeal} disabled={submitting} onClick={() => void handleApprove()}>
                {submitting ? "Submitting…" : "Approve & notify carriers"}
              </button>
              <button type="button" className={btnSecondary} disabled={submitting} onClick={() => void handleCancel()}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
