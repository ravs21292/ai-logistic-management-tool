import { Types } from "mongoose";
import { QuoteOrchestrationRun, type IQuoteOrchestrationRun } from "../../../models/QuoteOrchestrationRun.js";
import type { QuoteDraftState, QuoteOrchestrationGraphState } from "./types.js";

export function emptyDraft(): QuoteDraftState {
  return { currency: "USD" };
}

export function draftFromRun(run: IQuoteOrchestrationRun): QuoteDraftState {
  const d = run.draft ?? emptyDraft();
  return {
    originText: d.originText,
    destinationText: d.destinationText,
    pickup: d.pickup,
    delivery: d.delivery,
    pickupArea: d.pickupArea,
    deliveryArea: d.deliveryArea,
    pickupAt: d.pickupAt?.toISOString() ?? null,
    deliveryAt: d.deliveryAt?.toISOString() ?? null,
    cargoDescription: d.cargoDescription,
    weightKg: d.weightKg,
    shipmentType: d.shipmentType,
    vehicleType: d.vehicleType,
    urgencyLevel: d.urgencyLevel,
    budgetMax: d.budgetMax,
    currency: d.currency ?? "USD",
    recommendedAmount: d.recommendedAmount,
    minAmount: d.minAmount,
    maxAmount: d.maxAmount,
    confidence: d.confidence,
    matchedCarrierProfileIds: (d.matchedCarrierProfileIds ?? []).map((id) => String(id)),
    riskLevel: d.riskLevel,
    riskSummary: d.riskSummary,
    negotiationSummary: d.negotiationSummary,
    roadDistanceMeters: d.roadDistanceMeters,
    pickupDateOnly: d.pickupDateOnly,
    laneCaptureMode: d.laneCaptureMode,
    plannerSummary: d.plannerSummary,
  };
}

export async function syncRunFromState(runId: Types.ObjectId, state: QuoteOrchestrationGraphState) {
  const draft = state.draft ?? emptyDraft();
  await QuoteOrchestrationRun.updateOne(
    { _id: runId },
    {
      $set: {
        status: state.status,
        plan: state.plan,
        taskIndex: state.taskIndex,
        errorMessage: state.errorMessage,
        terminalChatMessage: state.terminalChatMessage,
        dispatchedQuoteId: state.dispatchedQuoteId
          ? new Types.ObjectId(state.dispatchedQuoteId)
          : null,
        draft: {
          originText: draft.originText,
          destinationText: draft.destinationText,
          pickup: draft.pickup,
          delivery: draft.delivery,
          pickupArea: draft.pickupArea,
          deliveryArea: draft.deliveryArea,
          pickupAt: draft.pickupAt ? new Date(draft.pickupAt) : null,
          deliveryAt: draft.deliveryAt ? new Date(draft.deliveryAt) : null,
          cargoDescription: draft.cargoDescription,
          weightKg: draft.weightKg,
          shipmentType: draft.shipmentType,
          vehicleType: draft.vehicleType,
          urgencyLevel: draft.urgencyLevel,
          budgetMax: draft.budgetMax,
          currency: draft.currency ?? "USD",
          recommendedAmount: draft.recommendedAmount,
          minAmount: draft.minAmount,
          maxAmount: draft.maxAmount,
          confidence: draft.confidence,
          matchedCarrierProfileIds: (draft.matchedCarrierProfileIds ?? [])
            .filter((id) => Types.ObjectId.isValid(id))
            .map((id) => new Types.ObjectId(id)),
          riskLevel: draft.riskLevel,
          riskSummary: draft.riskSummary,
          negotiationSummary: draft.negotiationSummary,
          roadDistanceMeters: draft.roadDistanceMeters,
          pickupDateOnly: draft.pickupDateOnly,
          laneCaptureMode: draft.laneCaptureMode,
          plannerSummary: draft.plannerSummary,
        },
        steps: state.steps.map((s) => ({
          taskId: s.taskId,
          agentName: s.agentName,
          status: s.status,
          inputSummary: s.inputSummary,
          outputSummary: s.outputSummary,
          error: s.error,
          startedAt: s.startedAt ? new Date(s.startedAt) : null,
          finishedAt: s.finishedAt ? new Date(s.finishedAt) : null,
        })),
      },
    }
  ).exec();
}
