import { Types } from "mongoose";
import { ApiError } from "../../../utils/ApiError.js";
import { AssistantThread } from "../../../models/AssistantThread.js";
import { QuoteOrchestrationRun, type IQuoteOrchestrationRun } from "../../../models/QuoteOrchestrationRun.js";
import { appendCustomerAssistantNote } from "../assistantChat.service.js";
import { createMyQuote } from "../../customerPortal/quote.service.js";
import { geoPrepareNode, graphConfig, getQuoteOrchestrationGraph } from "./graph.js";
import { executePostLaneOrchestration } from "./postLaneOrchestration.js";
import type { QuoteOrchestrationGraphState } from "./types.js";
import { draftFromRun, emptyDraft, syncRunFromState } from "./quoteOrchestration.sync.js";

const executingRunIds = new Set<string>();

function isGraphStateChunk(chunk: unknown): chunk is QuoteOrchestrationGraphState {
  return (
    typeof chunk === "object" &&
    chunk !== null &&
    "runId" in chunk &&
    typeof (chunk as QuoteOrchestrationGraphState).runId === "string"
  );
}

function runToGraphState(run: IQuoteOrchestrationRun): QuoteOrchestrationGraphState {
  return {
    runId: String(run._id),
    threadId: String(run.threadId),
    customerProfileId: String(run.customerProfileId),
    ownerUserId: String(run.ownerUserId),
    rawUserMessage: run.rawUserMessage,
    plan: run.plan
      ? { tasks: run.plan.tasks, reasoning: run.plan.reasoning ?? "" }
      : null,
    draft: draftFromRun(run),
    steps: run.steps.map((s) => ({
      taskId: s.taskId,
      agentName: s.agentName,
      status: s.status,
      inputSummary: s.inputSummary,
      outputSummary: s.outputSummary,
      error: s.error,
      startedAt: s.startedAt?.toISOString() ?? null,
      finishedAt: s.finishedAt?.toISOString() ?? null,
    })),
    taskIndex: run.taskIndex,
    status: run.status,
    humanResume: null,
    dispatchedQuoteId: run.dispatchedQuoteId ? String(run.dispatchedQuoteId) : null,
    terminalChatMessage: run.terminalChatMessage,
    errorMessage: run.errorMessage,
  };
}

export function serializeRun(run: IQuoteOrchestrationRun) {
  const draft = run.draft ?? emptyDraft();
  return {
    id: String(run._id),
    threadId: String(run.threadId),
    status: run.status,
    rawUserMessage: run.rawUserMessage,
    plan: run.plan,
    draft: {
      ...draft,
      pickupAt: draft.pickupAt?.toISOString() ?? null,
      deliveryAt: draft.deliveryAt?.toISOString() ?? null,
      matchedCarrierProfileIds: (draft.matchedCarrierProfileIds ?? []).map((id) => String(id)),
    },
    steps: run.steps.map((s) => ({
      taskId: s.taskId,
      agentName: s.agentName,
      status: s.status,
      inputSummary: s.inputSummary,
      outputSummary: s.outputSummary,
      error: s.error,
      startedAt: s.startedAt?.toISOString() ?? null,
      finishedAt: s.finishedAt?.toISOString() ?? null,
    })),
    taskIndex: run.taskIndex,
    dispatchedQuoteId: run.dispatchedQuoteId ? String(run.dispatchedQuoteId) : null,
    terminalChatMessage: run.terminalChatMessage,
    errorMessage: run.errorMessage,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
  };
}

async function loadRunForCustomer(customerProfileId: string, runId: string) {
  if (!Types.ObjectId.isValid(runId)) throw ApiError.badRequest("Invalid run id");
  const run = await QuoteOrchestrationRun.findOne({
    _id: new Types.ObjectId(runId),
    customerProfileId: new Types.ObjectId(customerProfileId),
  }).exec();
  if (!run) throw ApiError.notFound("Quote orchestration run not found");
  return run;
}

export async function startQuoteOrchestration(
  userId: string,
  customerProfileId: string,
  threadId: string,
  rawUserMessage: string
) {
  if (!Types.ObjectId.isValid(threadId)) throw ApiError.badRequest("Invalid thread id");
  const thread = await AssistantThread.findOne({
    _id: new Types.ObjectId(threadId),
    ownerUserId: new Types.ObjectId(userId),
  }).exec();
  if (!thread) throw ApiError.notFound("Assistant thread not found");

  const runObjectId = new Types.ObjectId();
  const runId = String(runObjectId);
  const run = await QuoteOrchestrationRun.create({
    _id: runObjectId,
    ownerUserId: new Types.ObjectId(userId),
    customerProfileId: new Types.ObjectId(customerProfileId),
    threadId: thread._id,
    rawUserMessage: rawUserMessage.trim(),
    status: "planning",
    draft: { currency: "USD" },
    steps: [],
    taskIndex: 0,
    graphThreadId: runId,
  });

  void executeQuoteOrchestrationGraph(run._id as Types.ObjectId).catch(async (err) => {
    const message = err instanceof Error ? err.message : "Orchestration failed";
    await QuoteOrchestrationRun.updateOne(
      {
        _id: run._id,
        status: { $in: ["planning", "running", "awaiting_planner_input", "awaiting_lane_input"] },
      },
      { $set: { status: "failed", errorMessage: message } }
    ).exec();
  });

  return serializeRun(run);
}

async function executeQuoteOrchestrationGraph(runObjectId: Types.ObjectId) {
  const runId = String(runObjectId);
  if (executingRunIds.has(runId)) return;
  executingRunIds.add(runId);
  try {
    const run = await QuoteOrchestrationRun.findById(runObjectId).exec();
    if (!run) return;
    if (
      run.status !== "planning" &&
      run.status !== "running" &&
      run.status !== "awaiting_planner_input" &&
      run.status !== "awaiting_lane_input"
    ) {
      return;
    }

    const graph = getQuoteOrchestrationGraph();
    const initial = runToGraphState(run);
    const config = graphConfig(runId);

    const stream = await graph.stream(initial, { ...config, streamMode: "values" });
    for await (const chunk of stream) {
      if (!isGraphStateChunk(chunk)) continue;
      await syncRunFromState(runObjectId, chunk);
    }
  } finally {
    executingRunIds.delete(runId);
  }
}

export async function getQuoteOrchestrationRun(customerProfileId: string, runId: string) {
  const run = await loadRunForCustomer(customerProfileId, runId);
  return serializeRun(run);
}

export async function submitQuoteOrchestrationPlanner(
  customerProfileId: string,
  runId: string,
  body: { quoteType: "normal" | "urgent" }
) {
  const run = await loadRunForCustomer(customerProfileId, runId);
  if (run.status !== "awaiting_planner_input") {
    throw ApiError.conflict("This run is not waiting for planner input.");
  }

  const runObjectId = run._id as Types.ObjectId;
  const urgencyLevel = body.quoteType === "urgent" ? "high" : "normal";
  const quoteLabel = body.quoteType === "urgent" ? "Urgent" : "Normal";

  const state = runToGraphState(run);
  const plannerDone = state.steps.map((s) =>
    s.taskId === "planner"
      ? {
          ...s,
          status: "done" as const,
          outputSummary: `Quote priority: ${quoteLabel}.`,
          finishedAt: new Date().toISOString(),
        }
      : s
  );

  await QuoteOrchestrationRun.updateOne(
    { _id: runObjectId },
    {
      $set: {
        status: "running",
        "draft.urgencyLevel": urgencyLevel,
      },
    }
  ).exec();

  const runAfterPrefs = await QuoteOrchestrationRun.findById(runObjectId).exec();
  if (!runAfterPrefs) throw ApiError.notFound("Quote orchestration run not found");

  try {
    const geoState = runToGraphState(runAfterPrefs);
    geoState.steps = plannerDone;
    const partial = await geoPrepareNode(geoState);
    const merged: QuoteOrchestrationGraphState = {
      ...geoState,
      ...partial,
      draft: { ...geoState.draft, ...(partial.draft ?? {}) },
      steps: [...plannerDone, ...(partial.steps ?? [])],
    };
    await syncRunFromState(runObjectId, merged);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Geo agent failed";
    await QuoteOrchestrationRun.updateOne(
      { _id: runObjectId },
      { $set: { status: "failed", errorMessage: message } }
    ).exec();
    throw err;
  }

  const updated = await QuoteOrchestrationRun.findById(runObjectId).exec();
  return serializeRun(updated!);
}

export async function submitQuoteOrchestrationLane(
  customerProfileId: string,
  runId: string,
  body: {
    pickupArea: string;
    deliveryArea: string;
    pickupAt: string;
    pickup?: { lat: number; lng: number };
    delivery?: { lat: number; lng: number };
  }
) {
  const run = await loadRunForCustomer(customerProfileId, runId);
  if (run.status !== "awaiting_lane_input") {
    throw ApiError.conflict("This run is not waiting for lane details.");
  }

  const runObjectId = run._id as Types.ObjectId;
  await QuoteOrchestrationRun.updateOne({ _id: runObjectId }, { $set: { status: "running" } }).exec();

  void executePostLaneOrchestration(runObjectId, body).catch(async (err) => {
    const message = err instanceof Error ? err.message : "Orchestration failed";
    await QuoteOrchestrationRun.updateOne(
      { _id: runObjectId, status: { $in: ["running", "awaiting_lane_input"] } },
      { $set: { status: "failed", errorMessage: message } }
    ).exec();
  });

  const updated = await QuoteOrchestrationRun.findById(runObjectId).exec();
  return serializeRun(updated!);
}

type ResumeBody = {
  action: "approve" | "cancel";
  overrides?: {
    pickup?: { lat: number; lng: number };
    delivery?: { lat: number; lng: number };
    pickupAt?: string;
    deliveryAt?: string;
    pickupArea?: string;
    deliveryArea?: string;
    cargoDescription?: string;
    weightKg?: number;
    shipmentType?: string;
    vehicleType?: string;
    urgencyLevel?: "low" | "normal" | "high" | "critical";
    amount?: number;
    currency?: string;
    notifyCarrierProfileIds?: string[];
  };
};

export async function resumeQuoteOrchestration(
  userId: string,
  customerProfileId: string,
  runId: string,
  body: ResumeBody,
  options?: { suppressNote?: boolean }
) {
  const suppressNote = Boolean(options?.suppressNote);
  const run = await loadRunForCustomer(customerProfileId, runId);
  if (run.status !== "awaiting_human") {
    throw ApiError.conflict("This run is not waiting for human review.");
  }

  if (body.action === "cancel") {
    const message = "Quote creation was cancelled. You can start a new request anytime.";
    await QuoteOrchestrationRun.updateOne(
      { _id: run._id },
      {
        $set: { status: "cancelled", terminalChatMessage: message },
        $push: {
          steps: {
            taskId: "human_review",
            agentName: "Human review",
            status: "done",
            outputSummary: "Cancelled by shipper.",
            finishedAt: new Date(),
          },
        },
      }
    ).exec();
    if (!suppressNote) await appendCustomerAssistantNote(userId, String(run.threadId), message);
    threadClearAdvisorState(String(run.threadId));
    const updated = await QuoteOrchestrationRun.findById(run._id).exec();
    return { run: serializeRun(updated!), quoteId: null, threadMessage: message };
  }

  const o = body.overrides ?? {};
  const draft = run.draft ?? emptyDraft();
  const pickup = o.pickup ?? draft.pickup;
  const delivery = o.delivery ?? draft.delivery;
  if (!pickup || !delivery) throw ApiError.badRequest("Pickup and delivery are required.");

  const pickupAt = o.pickupAt ? new Date(o.pickupAt) : draft.pickupAt;
  const deliveryAt = o.deliveryAt ? new Date(o.deliveryAt) : draft.deliveryAt;
  if (!pickupAt || !deliveryAt || Number.isNaN(pickupAt.getTime()) || Number.isNaN(deliveryAt.getTime())) {
    throw ApiError.badRequest("Valid pickup and delivery times are required.");
  }

  const amount =
    typeof o.amount === "number" && Number.isFinite(o.amount)
      ? o.amount
      : (draft.recommendedAmount ?? draft.budgetMax ?? 0);
  const notifyIds =
    o.notifyCarrierProfileIds ??
    (draft.matchedCarrierProfileIds ?? []).map((id) => String(id));

  const quote = await createMyQuote(customerProfileId, {
    pickup,
    delivery,
    pickupAt,
    deliveryAt,
    pickupArea: (o.pickupArea ?? draft.pickupArea ?? "").trim(),
    deliveryArea: (o.deliveryArea ?? draft.deliveryArea ?? "").trim(),
    originSummary: "",
    destinationSummary: "",
    cargoDescription: (o.cargoDescription ?? draft.cargoDescription ?? "General freight").trim(),
    weightKg: o.weightKg ?? draft.weightKg ?? 1000,
    shipmentType: (o.shipmentType ?? draft.shipmentType ?? "General").trim(),
    vehicleType: (o.vehicleType ?? draft.vehicleType ?? "Dry Van").trim(),
    urgencyLevel: o.urgencyLevel ?? draft.urgencyLevel ?? "normal",
    amount,
    currency: (o.currency ?? draft.currency ?? "USD").trim().toUpperCase(),
    status: "submitted",
    notifyCarrierProfileIds: notifyIds.filter((id) => Types.ObjectId.isValid(id)),
  });

  const successMsg = `Your quote ${quote.id} was created successfully and selected carriers were notified.`;
  await QuoteOrchestrationRun.updateOne(
    { _id: run._id },
    {
      $set: {
        status: "completed",
        dispatchedQuoteId: new Types.ObjectId(quote.id),
        terminalChatMessage: successMsg,
      },
      $push: {
        steps: {
          taskId: "submit_quote",
          agentName: "Dispatch agent",
          status: "done",
          outputSummary: successMsg,
          finishedAt: new Date(),
        },
      },
    }
  ).exec();

  if (!suppressNote) await appendCustomerAssistantNote(userId, String(run.threadId), successMsg);
  threadClearAdvisorState(String(run.threadId));

  const updated = await QuoteOrchestrationRun.findById(run._id).exec();
  return { run: serializeRun(updated!), quoteId: quote.id, threadMessage: successMsg };
}

/** Poll a run until it leaves the given "waiting" statuses (used by the voice auto-complete flow). */
async function waitForRunStatusChange(
  runObjectId: Types.ObjectId,
  waitingStatuses: string[],
  timeoutMs = 45_000
): Promise<IQuoteOrchestrationRun> {
  const startedAt = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const run = await QuoteOrchestrationRun.findById(runObjectId).exec();
    if (!run) throw ApiError.notFound("Quote orchestration run not found");
    if (!waitingStatuses.includes(run.status)) return run;
    if (Date.now() - startedAt > timeoutMs) {
      throw ApiError.serviceUnavailable("Quote automation timed out. Please try again.");
    }
    await new Promise((r) => setTimeout(r, 350));
  }
}

/**
 * Replies from this endpoint are read aloud, so internal diagnostics (pricing-engine hints,
 * driver errors, stack messages) must never reach the caller. Only errors explicitly tagged
 * `voiceSafe` are passed through; everything else is logged and replaced with one spoken line.
 */
function toVoiceSafeAutoQuoteError(err: unknown): ApiError {
  if (err instanceof ApiError && (err.details as { voiceSafe?: boolean } | undefined)?.voiceSafe) {
    return err;
  }
  console.error("[voice:auto-quote] pipeline failed", err);
  return ApiError.serviceUnavailable(
    "I have all your shipment details saved, but I could not finish creating the quote just now. Would you like me to try again?",
    { voiceSafe: true }
  );
}

/**
 * Voice-mode helper: runs the entire orchestration pipeline server-side with the shipper's
 * already-confirmed advisor details (no UI screens, no human step). Creates the quote, prices it,
 * finds & notifies nearby carriers, and returns a friendly spoken summary.
 */
export async function autoCompleteQuoteOrchestration(
  userId: string,
  customerProfileId: string,
  threadId: string
): Promise<{ quoteId: string | null; message: string }> {
  try {
    return await runAutoCompleteQuoteOrchestration(userId, customerProfileId, threadId);
  } catch (err) {
    throw toVoiceSafeAutoQuoteError(err);
  }
}

async function runAutoCompleteQuoteOrchestration(
  userId: string,
  customerProfileId: string,
  threadId: string
): Promise<{ quoteId: string | null; message: string }> {
  if (!Types.ObjectId.isValid(threadId)) throw ApiError.badRequest("Invalid thread id");
  const thread = await AssistantThread.findOne({
    _id: new Types.ObjectId(threadId),
    ownerUserId: new Types.ObjectId(userId),
  }).exec();
  if (!thread) throw ApiError.notFound("Assistant thread not found");

  const st = thread.advisorState;
  if (
    !st ||
    st.flow !== "create_quote" ||
    !st.pickup ||
    !st.delivery ||
    !st.pickupArea ||
    !st.deliveryArea ||
    !st.pickupAtIso ||
    !st.cargoDescription ||
    !st.weightKg ||
    !st.urgencyLevel ||
    !st.shipmentType ||
    !st.vehicleType
  ) {
    throw ApiError.badRequest(
      "I still need a few details before I can create the quote. Let's continue in chat.",
      { voiceSafe: true }
    );
  }

  const rawUserMessage = (thread.pendingQuoteMessage ?? "").trim() || `Create quote for ${st.pickupArea} to ${st.deliveryArea}.`;

  // 1) Create run + run planner synchronously.
  const runObjectId = new Types.ObjectId();
  await QuoteOrchestrationRun.create({
    _id: runObjectId,
    ownerUserId: new Types.ObjectId(userId),
    customerProfileId: new Types.ObjectId(customerProfileId),
    threadId: thread._id,
    rawUserMessage,
    status: "planning",
    draft: { currency: "USD" },
    steps: [],
    taskIndex: 0,
    graphThreadId: String(runObjectId),
  });
  await executeQuoteOrchestrationGraph(runObjectId);
  await waitForRunStatusChange(runObjectId, ["planning", "running"]);

  // 2) Planner input (urgency) → geo prepare.
  const quoteType = st.urgencyLevel === "high" || st.urgencyLevel === "critical" ? "urgent" : "normal";
  await submitQuoteOrchestrationPlanner(customerProfileId, String(runObjectId), { quoteType });

  // 3) Lane input from confirmed advisor details → pricing, carriers, negotiate, assemble.
  await executePostLaneOrchestration(runObjectId, {
    pickupArea: st.pickupArea,
    deliveryArea: st.deliveryArea,
    pickupAt: st.pickupAtIso,
    pickup: st.pickup,
    delivery: st.delivery,
  });

  const afterLane = await QuoteOrchestrationRun.findById(runObjectId).exec();
  if (!afterLane) throw ApiError.notFound("Quote orchestration run not found");
  if (afterLane.status === "failed") {
    throw ApiError.badRequest(afterLane.errorMessage || "Quote automation failed while pricing the lane.");
  }
  if (afterLane.status !== "awaiting_human") {
    throw ApiError.serviceUnavailable("Quote automation did not reach the review step. Please try again.");
  }

  // 4) Auto-approve with the confirmed details (suppress the generic note; we add a friendly one).
  const result = await resumeQuoteOrchestration(
    userId,
    customerProfileId,
    String(runObjectId),
    {
      action: "approve",
      overrides: {
        pickup: st.pickup,
        delivery: st.delivery,
        pickupAt: st.pickupAtIso,
        pickupArea: st.pickupArea,
        deliveryArea: st.deliveryArea,
        cargoDescription: st.cargoDescription,
        weightKg: st.weightKg,
        shipmentType: st.shipmentType,
        vehicleType: st.vehicleType,
        urgencyLevel: st.urgencyLevel,
      },
    },
    { suppressNote: true }
  );

  const friendly = `Great news — your quote is created for ${st.pickupArea} to ${st.deliveryArea}, and nearby carriers have been notified. They'll reach out to you shortly. If you have any question about the shipper portal or logistics, I'm happy to help.`;
  await appendCustomerAssistantNote(userId, threadId, friendly);
  threadClearAdvisorState(threadId);

  return { quoteId: result.quoteId, message: friendly };
}

function threadClearAdvisorState(threadId: string) {
  void AssistantThread.updateOne({ _id: new Types.ObjectId(threadId) }, { $set: { advisorState: null, pendingQuoteMessage: null } }).exec();
}
