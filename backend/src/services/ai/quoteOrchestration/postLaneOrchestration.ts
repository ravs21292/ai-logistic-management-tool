import { Types } from "mongoose";
import { QuoteOrchestrationRun, type IQuoteOrchestrationRun } from "../../../models/QuoteOrchestrationRun.js";
import { finalizeGeoAgentFromLaneInput } from "./agents/geoAgent.js";
import { runWorkerTask } from "./agents/workers.js";
import { AGENT_LABELS, type QuoteDraftState, type OrchestrationStepRecord } from "./types.js";
import type { QuoteOrchestrationGraphState } from "./types.js";
import { draftFromRun, syncRunFromState } from "./quoteOrchestration.sync.js";

function graphStateFromRun(run: IQuoteOrchestrationRun, draft: QuoteDraftState, steps: OrchestrationStepRecord[]): QuoteOrchestrationGraphState {
  return {
    runId: String(run._id),
    threadId: String(run.threadId),
    customerProfileId: String(run.customerProfileId),
    ownerUserId: String(run.ownerUserId),
    rawUserMessage: run.rawUserMessage,
    plan: run.plan ? { tasks: run.plan.tasks, reasoning: run.plan.reasoning ?? "" } : null,
    draft,
    steps,
    taskIndex: run.taskIndex,
    status: run.status as QuoteOrchestrationGraphState["status"],
    humanResume: null,
    dispatchedQuoteId: run.dispatchedQuoteId ? String(run.dispatchedQuoteId) : null,
    terminalChatMessage: run.terminalChatMessage,
    errorMessage: run.errorMessage,
  };
}

function stepsFromRun(run: IQuoteOrchestrationRun): OrchestrationStepRecord[] {
  return run.steps.map((s) => ({
    taskId: s.taskId,
    agentName: s.agentName,
    status: s.status,
    inputSummary: s.inputSummary,
    outputSummary: s.outputSummary,
    error: s.error,
    startedAt: s.startedAt?.toISOString() ?? null,
    finishedAt: s.finishedAt?.toISOString() ?? null,
  }));
}

async function markGeoStepDone(
  runObjectId: Types.ObjectId,
  run: IQuoteOrchestrationRun,
  draft: QuoteDraftState,
  outputSummary: string
) {
  const steps = stepsFromRun(run).map((s) =>
    s.taskId === "extract_shipment" && s.status === "running"
      ? { ...s, status: "done" as const, outputSummary, finishedAt: new Date().toISOString() }
      : s
  );
  const state = graphStateFromRun(run, draft, steps);
  state.status = "running";
  state.taskIndex = 1;
  await syncRunFromState(runObjectId, state);
}

export async function executePostLaneOrchestration(
  runObjectId: Types.ObjectId,
  laneInput: {
    pickupArea: string;
    deliveryArea: string;
    pickupAt: string;
    pickup?: { lat: number; lng: number };
    delivery?: { lat: number; lng: number };
  }
) {
  const run = await QuoteOrchestrationRun.findById(runObjectId).exec();
  if (!run) return;
  if (run.status !== "awaiting_lane_input" && run.status !== "running") return;

  const prior = draftFromRun(run);
  const { draft, outputSummary } = await finalizeGeoAgentFromLaneInput({
    ...laneInput,
    priorDraft: prior,
  });
  await markGeoStepDone(runObjectId, run, draft, outputSummary);

  let currentRun = (await QuoteOrchestrationRun.findById(runObjectId).exec())!;
  let currentDraft = draftFromRun(currentRun);
  let currentSteps = stepsFromRun(currentRun);

  async function pushState(partial: Partial<QuoteOrchestrationGraphState>) {
    const state = graphStateFromRun(currentRun, partial.draft ?? currentDraft, partial.steps ?? currentSteps);
    Object.assign(state, partial);
    await syncRunFromState(runObjectId, state);
    currentRun = (await QuoteOrchestrationRun.findById(runObjectId).exec())!;
    currentDraft = draftFromRun(currentRun);
    currentSteps = stepsFromRun(currentRun);
  }

  // Pricing (sequential — needs confirmed route)
  try {
    const startedAt = new Date().toISOString();
    const { draft: priced, outputSummary: priceOut } = await runWorkerTask(
      "price_lane",
      currentRun.rawUserMessage,
      currentDraft
    );
    currentDraft = priced;
    currentSteps = [
      ...currentSteps,
      {
        taskId: "price_lane",
        agentName: AGENT_LABELS.price_lane,
        status: "done",
        outputSummary: priceOut,
        startedAt,
        finishedAt: new Date().toISOString(),
      },
    ];
    await pushState({ draft: currentDraft, steps: currentSteps, status: "running", taskIndex: 2 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Pricing failed";
    await pushState({
      status: "failed",
      errorMessage: message,
      steps: [
        ...currentSteps,
        {
          taskId: "price_lane",
          agentName: AGENT_LABELS.price_lane,
          status: "failed",
          error: message,
          finishedAt: new Date().toISOString(),
        },
      ],
    });
    return;
  }

  // Risk + carriers in parallel
  const parallelStarted = new Date().toISOString();
  const [riskResult, carrierResult] = await Promise.allSettled([
    runWorkerTask("evaluate_risk", currentRun.rawUserMessage, currentDraft),
    runWorkerTask("find_carriers", currentRun.rawUserMessage, currentDraft),
  ]);

  let failed = false;
  let failMessage = "";

  if (riskResult.status === "fulfilled") {
    currentDraft = { ...currentDraft, ...riskResult.value.draft };
    currentSteps = [
      ...currentSteps,
      {
        taskId: "evaluate_risk",
        agentName: AGENT_LABELS.evaluate_risk,
        status: "done",
        outputSummary: riskResult.value.outputSummary,
        startedAt: parallelStarted,
        finishedAt: new Date().toISOString(),
      },
    ];
  } else {
    failed = true;
    failMessage = riskResult.reason instanceof Error ? riskResult.reason.message : "Risk evaluation failed";
    currentSteps = [
      ...currentSteps,
      {
        taskId: "evaluate_risk",
        agentName: AGENT_LABELS.evaluate_risk,
        status: "failed",
        error: failMessage,
        startedAt: parallelStarted,
        finishedAt: new Date().toISOString(),
      },
    ];
  }

  if (carrierResult.status === "fulfilled") {
    currentDraft = { ...currentDraft, ...carrierResult.value.draft };
    currentSteps = [
      ...currentSteps,
      {
        taskId: "find_carriers",
        agentName: AGENT_LABELS.find_carriers,
        status: "done",
        outputSummary: carrierResult.value.outputSummary,
        startedAt: parallelStarted,
        finishedAt: new Date().toISOString(),
      },
    ];
  } else if (!failed) {
    failed = true;
    failMessage =
      carrierResult.reason instanceof Error ? carrierResult.reason.message : "Carrier matching failed";
    currentSteps = [
      ...currentSteps,
      {
        taskId: "find_carriers",
        agentName: AGENT_LABELS.find_carriers,
        status: "failed",
        error: failMessage,
        startedAt: parallelStarted,
        finishedAt: new Date().toISOString(),
      },
    ];
  }

  if (failed) {
    await pushState({ draft: currentDraft, steps: currentSteps, status: "failed", errorMessage: failMessage });
    return;
  }

  await pushState({ draft: currentDraft, steps: currentSteps, status: "running", taskIndex: 4 });

  // Negotiate
  try {
    const startedAt = new Date().toISOString();
    const { draft: negotiated, outputSummary } = await runWorkerTask(
      "negotiate",
      currentRun.rawUserMessage,
      currentDraft
    );
    currentDraft = negotiated;
    currentSteps = [
      ...currentSteps,
      {
        taskId: "negotiate",
        agentName: AGENT_LABELS.negotiate,
        status: "done",
        outputSummary,
        startedAt,
        finishedAt: new Date().toISOString(),
      },
    ];
  } catch (err) {
    const message = err instanceof Error ? err.message : "Negotiation step failed";
    await pushState({
      status: "failed",
      errorMessage: message,
      steps: [
        ...currentSteps,
        {
          taskId: "negotiate",
          agentName: AGENT_LABELS.negotiate,
          status: "failed",
          error: message,
          finishedAt: new Date().toISOString(),
        },
      ],
    });
    return;
  }

  // Assemble review
  const missing: string[] = [];
  if (!currentDraft.pickup || !currentDraft.delivery) missing.push("complete route");
  if (!currentDraft.pickupArea?.trim()) missing.push("pickup address");
  if (!currentDraft.deliveryArea?.trim()) missing.push("delivery address");
  if (!currentDraft.pickupAt) missing.push("pickup date and time");
  if (!currentDraft.deliveryAt) missing.push("delivery date and time");

  currentSteps = [
    ...currentSteps,
    {
      taskId: "assemble_review",
      agentName: AGENT_LABELS.assemble_review,
      status: missing.length > 0 ? "failed" : "done",
      outputSummary:
        missing.length > 0
          ? `Missing: ${missing.join(", ")}. You can fix these on the review form.`
          : "Draft quote is ready for your review.",
      finishedAt: new Date().toISOString(),
    },
  ];

  await pushState({
    draft: currentDraft,
    steps: currentSteps,
    status: "awaiting_human",
    taskIndex: 5,
  });
}
