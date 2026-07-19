import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import type { QuoteOrchestrationRun, RoutePreview } from "@/api/types";
import { QuoteLaneAddressStep } from "@/components/QuoteLaneAddressStep";
import { btnPrimaryTeal, cardSurface, fieldInput, fieldLabel } from "@/lib/uiClasses";

const MIN_REVEAL_MS = 900;
const FIRST_REVEAL_MS = 400;

const TASK_LABELS: Record<string, string> = {
  planner: "Planner",
  extract_shipment: "Geo",
  price_lane: "Pricing",
  evaluate_risk: "Risk",
  find_carriers: "Carriers",
  negotiate: "Budget",
  assemble_review: "Review",
};

const PIPELINE: Array<
  | { kind: "single"; taskId: string }
  | { kind: "parallel"; taskIds: [string, string] }
> = [
  { kind: "single", taskId: "planner" },
  { kind: "single", taskId: "extract_shipment" },
  { kind: "single", taskId: "price_lane" },
  { kind: "parallel", taskIds: ["evaluate_risk", "find_carriers"] },
  { kind: "single", taskId: "negotiate" },
  { kind: "single", taskId: "assemble_review" },
];

function stepFor(run: QuoteOrchestrationRun, taskId: string) {
  return run.steps.find((s) => s.taskId === taskId);
}

type NodeStatus = "planning" | "running" | "done" | "failed" | "waiting" | "next";

function HLine({ dashed = false, wide = false }: { dashed?: boolean; wide?: boolean }) {
  return (
    <div
      className={clsx(
        "mx-0.5 shrink-0 self-center",
        wide ? "w-10" : "w-7",
        dashed ? "h-0 border-t-2 border-dashed border-slate-400" : "h-px bg-slate-300"
      )}
      aria-hidden
    />
  );
}

function CircleNode({
  label,
  status,
  highlight,
}: {
  label: string;
  status: NodeStatus;
  highlight?: "running" | "next" | null;
}) {
  const ring =
    status === "done"
      ? "border-emerald-500 bg-emerald-50 text-emerald-800"
      : status === "running" || highlight === "running"
        ? "border-teal-500 bg-teal-50 text-teal-900"
        : status === "waiting"
          ? "border-amber-500 bg-amber-50 text-amber-900"
          : status === "failed"
            ? "border-red-500 bg-red-50 text-red-800"
            : status === "next" || highlight === "next"
              ? "border-slate-400 border-dashed bg-white text-slate-600"
              : "border-slate-300 bg-white text-slate-500";

  return (
    <div
      className={clsx(
        "relative flex h-[4.25rem] w-[4.25rem] shrink-0 items-center justify-center rounded-full border-[3px] px-1 text-center text-[10px] font-semibold leading-tight shadow-sm transition-all",
        ring,
        (status === "running" || highlight === "running") && "animate-pulse ring-4 ring-teal-200/80"
      )}
      title={label}
    >
      <span className="select-none">{label}</span>
      {status === "running" ? (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-teal-600">
          <span className="inline-block h-2.5 w-2.5 animate-spin rounded-full border border-white border-t-transparent" />
        </span>
      ) : null}
      {status === "done" ? (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-[9px] text-white">
          ✓
        </span>
      ) : null}
      {status === "failed" ? (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[9px] text-white">
          ✕
        </span>
      ) : null}
      {status === "waiting" ? (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-white">
          ?
        </span>
      ) : null}
    </div>
  );
}

/** Horizontal parallel: dotted fork/merge, Risk above Carriers */
function ParallelForkH({
  left,
  right,
}: {
  left: { label: string; status: NodeStatus; highlight?: "running" | "next" | null };
  right: { label: string; status: NodeStatus; highlight?: "running" | "next" | null };
}) {
  const forkW = 36;
  const mergeW = 36;
  const colH = 148;
  const midY = colH / 2;
  const topY = 34;
  const botY = colH - 34;

  return (
    <div className="flex shrink-0 flex-row items-center">
      <div className="relative shrink-0" style={{ width: forkW, height: colH }}>
        <svg width={forkW} height={colH} className="absolute inset-0 overflow-visible" aria-hidden>
          <path
            d={`M 0 ${midY} H 14 M 14 ${midY} V ${topY} M 14 ${midY} V ${botY} M 14 ${topY} H ${forkW} M 14 ${botY} H ${forkW}`}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="2"
            strokeDasharray="5 4"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <div className="flex flex-col justify-between gap-3 py-1">
        <CircleNode label={left.label} status={left.status} highlight={left.highlight} />
        <CircleNode label={right.label} status={right.status} highlight={right.highlight} />
      </div>
      <div className="relative shrink-0" style={{ width: mergeW, height: colH }}>
        <svg width={mergeW} height={colH} className="absolute inset-0 overflow-visible" aria-hidden>
          <path
            d={`M 0 ${topY} H 12 M 0 ${botY} H 12 M 12 ${topY} V ${midY} M 12 ${botY} V ${midY} M 12 ${midY} H ${mergeW}`}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="2"
            strokeDasharray="5 4"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
}

type LaneFormProps = {
  pickup: { lat: number; lng: number } | null;
  delivery: { lat: number; lng: number } | null;
  pickupArea: string;
  deliveryArea: string;
  pickupAt: string;
  pickupDateOnly?: string | null;
  laneCaptureMode?: "full" | "lane_datetime" | "lane_time" | "lane_with_date" | null;
  onPickup: (pt: { lat: number; lng: number } | null) => void;
  onDelivery: (pt: { lat: number; lng: number } | null) => void;
  onPickupArea: (v: string) => void;
  onDeliveryArea: (v: string) => void;
  onPickupAt: (v: string) => void;
  routePreview: RoutePreview | null;
  routeLoading: boolean;
  onSubmit: () => void;
  submitting: boolean;
};

type PlannerFormProps = {
  quoteType: "normal" | "urgent";
  plannerSummary?: string | null;
  onQuoteType: (v: "normal" | "urgent") => void;
  onSubmit: () => void;
  submitting: boolean;
};

function PlannerPrefsForm({ quoteType, plannerSummary, onQuoteType, onSubmit, submitting }: PlannerFormProps) {
  return (
    <div className={clsx(cardSurface, "w-full max-w-md space-y-2 border border-teal-200 bg-teal-50/50 p-3")}>
      <p className="text-xs font-medium text-slate-700">Planner — quote priority</p>
      {plannerSummary ? (
        <p className="rounded-md border border-slate-200 bg-white/80 px-2.5 py-2 text-xs text-slate-700">
          <span className="font-medium text-slate-800">From your message:</span> {plannerSummary}
        </p>
      ) : null}
      <div>
        <label className={fieldLabel}>Type of quote</label>
        <select
          className={fieldInput}
          value={quoteType}
          onChange={(e) => onQuoteType(e.target.value as "normal" | "urgent")}
        >
          <option value="normal">Normal</option>
          <option value="urgent">Urgent</option>
        </select>
      </div>
      <button type="button" className={clsx(btnPrimaryTeal, "w-full")} disabled={submitting} onClick={onSubmit}>
        {submitting ? "Processing..." : "Continue"}
      </button>
    </div>
  );
}

function GeoLaneForm(props: LaneFormProps) {
  return (
    <div className={clsx(cardSurface, "w-full border border-amber-200 bg-amber-50/60 p-4")}>
      <p className="mb-3 text-xs font-medium text-slate-700">Geo — pickup & delivery</p>
      <QuoteLaneAddressStep {...props} />
    </div>
  );
}

function labelForTask(taskId: string) {
  return TASK_LABELS[taskId] ?? taskId;
}

function stepDone(run: QuoteOrchestrationRun, taskId: string) {
  return stepFor(run, taskId)?.status === "done";
}

function resolveProgress(
  run: QuoteOrchestrationRun,
  isActiveRun: boolean,
  awaitingPlanner: boolean,
  awaitingLane: boolean,
  plannerPlanning: boolean
): { running: string | null; next: string | null } {
  if (run.status === "awaiting_human") {
    return { running: null, next: "Confirm quote on the form below" };
  }
  if (run.status === "completed" || run.status === "cancelled") {
    return { running: null, next: null };
  }
  if (run.status === "failed") {
    const failed = run.steps.find((s) => s.status === "failed");
    return { running: null, next: failed ? `Fix: ${labelForTask(failed.taskId)}` : null };
  }

  if (awaitingPlanner) return { running: "Planner", next: "Geo" };
  if (plannerPlanning) return { running: "Planner", next: "Geo" };
  if (awaitingLane) return { running: "Geo", next: "Pricing" };

  const runningSteps = run.steps.filter((s) => s.status === "running");
  if (runningSteps.length === 1) {
    const id = runningSteps[0].taskId;
    return { running: labelForTask(id), next: nextLabelAfter(run, id) };
  }
  if (runningSteps.length >= 2) {
    const parallel = runningSteps.every((s) =>
      s.taskId === "evaluate_risk" || s.taskId === "find_carriers"
    );
    if (parallel) return { running: "Risk & Carriers", next: "Budget" };
    return {
      running: runningSteps.map((s) => labelForTask(s.taskId)).join(" & "),
      next: nextLabelAfter(run, runningSteps[runningSteps.length - 1].taskId),
    };
  }

  if (!isActiveRun) return { running: null, next: null };

  for (const stage of PIPELINE) {
    if (stage.kind === "single") {
      const s = stepFor(run, stage.taskId);
      if (s?.status === "running") return { running: labelForTask(stage.taskId), next: nextLabelAfter(run, stage.taskId) };
      if (!stepDone(run, stage.taskId) && s?.status !== "failed") {
        return { running: null, next: labelForTask(stage.taskId) };
      }
    } else {
      const [a, b] = stage.taskIds;
      const sa = stepFor(run, a);
      const sb = stepFor(run, b);
      if (sa?.status === "running" || sb?.status === "running") {
        return { running: "Risk & Carriers", next: "Budget" };
      }
      if (!stepDone(run, a) || !stepDone(run, b)) {
        return { running: null, next: "Risk & Carriers" };
      }
    }
  }
  return { running: null, next: "Review" };
}

function nextLabelAfter(run: QuoteOrchestrationRun, taskId: string): string | null {
  const idx = PIPELINE.findIndex((s) =>
    s.kind === "single" ? s.taskId === taskId : s.taskIds.includes(taskId)
  );
  if (idx < 0) return null;
  for (let i = idx + 1; i < PIPELINE.length; i++) {
    const stage = PIPELINE[i];
    if (stage.kind === "single") {
      if (!stepDone(run, stage.taskId)) return labelForTask(stage.taskId);
    } else {
      const [a, b] = stage.taskIds;
      if (!stepDone(run, a) || !stepDone(run, b)) return "Risk & Carriers";
    }
  }
  if (run.status === "awaiting_human") return "Confirm quote";
  return null;
}

type Props = {
  run: QuoteOrchestrationRun;
  isActiveRun: boolean;
  plannerForm?: PlannerFormProps;
  laneForm?: LaneFormProps;
};

export function OrchestrationPipelineView({ run, isActiveRun, plannerForm, laneForm }: Props) {
  const awaitingPlanner = run.status === "awaiting_planner_input";
  const awaitingLane = run.status === "awaiting_lane_input";
  const runFinished = run.status === "awaiting_human" || run.status === "failed" || run.status === "completed";
  const plannerPlanning = isActiveRun && !run.plan && !awaitingPlanner;

  const { running: runningLabel, next: nextLabel } = useMemo(
    () => resolveProgress(run, isActiveRun, awaitingPlanner, awaitingLane, plannerPlanning),
    [run, isActiveRun, awaitingPlanner, awaitingLane, plannerPlanning]
  );

  const visibleStageCount = useMemo(() => {
    if (awaitingPlanner) return 0;
    if (awaitingLane) return 1;
    if (runFinished) return 5;
    const doneTasks = new Set(run.steps.filter((s) => s.status === "done").map((s) => s.taskId));
    let count = 0;
    if (doneTasks.has("planner") || stepFor(run, "planner")?.status === "running") count++;
    else return count;
    if (doneTasks.has("extract_shipment") || stepFor(run, "extract_shipment")?.status === "running") count++;
    else return count;
    if (doneTasks.has("price_lane") || stepFor(run, "price_lane")?.status === "running") count++;
    else return count;
    if (
      doneTasks.has("evaluate_risk") ||
      doneTasks.has("find_carriers") ||
      stepFor(run, "evaluate_risk")?.status === "running" ||
      stepFor(run, "find_carriers")?.status === "running"
    )
      count++;
    else return count;
    if (doneTasks.has("negotiate") || stepFor(run, "negotiate")?.status === "running") count++;
    else return count;
    if (isActiveRun && count < 5) count += 1;
    return Math.max(count, awaitingLane ? 1 : 0);
  }, [run.steps, run.status, isActiveRun, awaitingLane, runFinished]);

  const [revealedStages, setRevealedStages] = useState(0);

  useEffect(() => {
    setRevealedStages(0);
  }, [run.id]);

  useEffect(() => {
    if (runFinished) {
      setRevealedStages(5);
      return;
    }
    if (revealedStages >= visibleStageCount) return;
    const delay = revealedStages === 0 ? FIRST_REVEAL_MS : MIN_REVEAL_MS;
    const t = window.setTimeout(() => setRevealedStages((n) => n + 1), delay);
    return () => window.clearTimeout(t);
  }, [visibleStageCount, revealedStages, runFinished]);

  function stageStatus(taskId: string): NodeStatus {
    if (taskId === "planner" && awaitingPlanner) return "waiting";
    if (taskId === "extract_shipment" && awaitingLane) return "waiting";
    const s = stepFor(run, taskId);
    if (!s) return "planning";
    if (s.status === "failed") return "failed";
    if (s.status === "done") return "done";
    if (s.status === "running") return "running";
    return "planning";
  }

  function nodeHighlight(taskId: string): "running" | "next" | null {
    const st = stageStatus(taskId);
    if (st === "running" || (taskId === "extract_shipment" && awaitingLane)) return "running";
    if (taskId === "planner" && (plannerPlanning || awaitingPlanner)) return "running";
    const label = labelForTask(taskId);
    if (nextLabel === label) return "next";
    if (
      nextLabel === "Risk & Carriers" &&
      (taskId === "evaluate_risk" || taskId === "find_carriers") &&
      st === "planning"
    ) {
      return "next";
    }
    return null;
  }

  const plannerStatus: NodeStatus = awaitingPlanner
    ? "waiting"
    : plannerPlanning
      ? "running"
      : stepFor(run, "planner")?.status === "done"
        ? "done"
        : stepFor(run, "planner")?.status === "failed"
          ? "failed"
          : "planning";

  const showStatusBar = isActiveRun && (runningLabel || nextLabel);

  return (
    <div className="w-full py-2">
      {showStatusBar ? (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-center text-sm">
          {runningLabel ? (
            <p className="text-slate-700">
              Running: <span className="font-semibold text-teal-700">{runningLabel}</span>
            </p>
          ) : null}
          {nextLabel ? (
            <p className={clsx(runningLabel && "mt-0.5", "text-slate-600")}>
              Next: <span className="font-medium text-slate-800">{nextLabel}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="w-full overflow-x-auto pb-1">
        <div className="flex min-w-max flex-row items-center justify-start px-1">
          <CircleNode label="Planner" status={plannerStatus} highlight={nodeHighlight("planner")} />

          {revealedStages >= 1 ? (
            <>
              <HLine />
              <CircleNode
                label="Geo"
                status={stageStatus("extract_shipment")}
                highlight={awaitingLane ? "running" : nodeHighlight("extract_shipment")}
              />
            </>
          ) : null}

          {revealedStages >= 2 ? (
            <>
              <HLine />
              <CircleNode label="Pricing" status={stageStatus("price_lane")} highlight={nodeHighlight("price_lane")} />
            </>
          ) : null}

          {revealedStages >= 3 ? (
            <>
              <HLine />
              <ParallelForkH
                left={{
                  label: "Risk",
                  status: stageStatus("evaluate_risk"),
                  highlight: nodeHighlight("evaluate_risk"),
                }}
                right={{
                  label: "Carriers",
                  status: stageStatus("find_carriers"),
                  highlight: nodeHighlight("find_carriers"),
                }}
              />
            </>
          ) : null}

          {revealedStages >= 4 ? (
            <>
              <HLine />
              <CircleNode label="Budget" status={stageStatus("negotiate")} highlight={nodeHighlight("negotiate")} />
            </>
          ) : null}

          {revealedStages >= 5 ? (
            <>
              <HLine />
              <CircleNode
                label="Review"
                status={stageStatus("assemble_review")}
                highlight={nodeHighlight("assemble_review")}
              />
            </>
          ) : null}
        </div>
      </div>

      {awaitingPlanner && plannerForm ? (
        <div className="mt-4 flex justify-center">
          <PlannerPrefsForm {...plannerForm} />
        </div>
      ) : null}

      {awaitingLane && laneForm ? (
        <div className="mt-4 flex justify-center px-1">
          <GeoLaneForm {...laneForm} />
        </div>
      ) : null}
    </div>
  );
}
