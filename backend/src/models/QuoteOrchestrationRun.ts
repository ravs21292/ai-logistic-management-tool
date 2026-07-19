import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export type OrchestrationTaskId =
  | "extract_shipment"
  | "price_lane"
  | "evaluate_risk"
  | "find_carriers"
  | "negotiate"
  | "submit_quote";

export type OrchestrationRunStatus =
  | "planning"
  | "running"
  | "awaiting_planner_input"
  | "awaiting_lane_input"
  | "awaiting_human"
  | "completed"
  | "cancelled"
  | "failed";

export interface IOrchestrationStep {
  taskId: OrchestrationTaskId | "planner" | "assemble_review" | "human_review" | "finalize_chat";
  agentName: string;
  status: "queued" | "running" | "done" | "failed" | "skipped";
  inputSummary?: string | null;
  outputSummary?: string | null;
  error?: string | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
}

export interface IQuoteOrchestrationRun extends Document {
  ownerUserId: Types.ObjectId;
  customerProfileId: Types.ObjectId;
  threadId: Types.ObjectId;
  rawUserMessage: string;
  status: OrchestrationRunStatus;
  plan?: {
    tasks: OrchestrationTaskId[];
    reasoning?: string | null;
  } | null;
  draft: {
    originText?: string | null;
    destinationText?: string | null;
    pickup?: { lat: number; lng: number } | null;
    delivery?: { lat: number; lng: number } | null;
    pickupArea?: string | null;
    deliveryArea?: string | null;
    pickupAt?: Date | null;
    deliveryAt?: Date | null;
    cargoDescription?: string | null;
    weightKg?: number | null;
    shipmentType?: string | null;
    vehicleType?: string | null;
    urgencyLevel?: "low" | "normal" | "high" | "critical" | null;
    budgetMax?: number | null;
    currency?: string | null;
    recommendedAmount?: number | null;
    minAmount?: number | null;
    maxAmount?: number | null;
    confidence?: string | null;
    matchedCarrierProfileIds?: Types.ObjectId[];
    riskLevel?: "low" | "medium" | "high" | null;
    riskSummary?: string | null;
    negotiationSummary?: string | null;
    roadDistanceMeters?: number | null;
    pickupDateOnly?: string | null;
    laneCaptureMode?: "full" | "lane_datetime" | "lane_time" | "lane_with_date" | null;
    plannerSummary?: string | null;
  };
  steps: IOrchestrationStep[];
  taskIndex: number;
  graphThreadId: string;
  dispatchedQuoteId?: Types.ObjectId | null;
  terminalChatMessage?: string | null;
  errorMessage?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const latLngSchema = new Schema(
  {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
  },
  { _id: false }
);

const stepSchema = new Schema<IOrchestrationStep>(
  {
    taskId: { type: String, required: true },
    agentName: { type: String, required: true, trim: true, maxlength: 80 },
    status: {
      type: String,
      enum: ["queued", "running", "done", "failed", "skipped"],
      required: true,
    },
    inputSummary: { type: String, default: null, maxlength: 2000 },
    outputSummary: { type: String, default: null, maxlength: 2000 },
    error: { type: String, default: null, maxlength: 2000 },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { _id: false }
);

const quoteOrchestrationRunSchema = new Schema<IQuoteOrchestrationRun>(
  {
    ownerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    customerProfileId: { type: Schema.Types.ObjectId, ref: "CustomerProfile", required: true, index: true },
    threadId: { type: Schema.Types.ObjectId, ref: "AssistantThread", required: true, index: true },
    rawUserMessage: { type: String, required: true, trim: true, maxlength: 4000 },
    status: {
      type: String,
      enum: [
        "planning",
        "running",
        "awaiting_planner_input",
        "awaiting_lane_input",
        "awaiting_human",
        "completed",
        "cancelled",
        "failed",
      ],
      required: true,
      index: true,
    },
    plan: {
      tasks: [{ type: String }],
      reasoning: { type: String, default: null, maxlength: 4000 },
    },
    draft: {
      originText: { type: String, default: null },
      destinationText: { type: String, default: null },
      pickup: { type: latLngSchema, default: null },
      delivery: { type: latLngSchema, default: null },
      pickupArea: { type: String, default: null },
      deliveryArea: { type: String, default: null },
      pickupAt: { type: Date, default: null },
      deliveryAt: { type: Date, default: null },
      cargoDescription: { type: String, default: null },
      weightKg: { type: Number, default: null },
      shipmentType: { type: String, default: null },
      vehicleType: { type: String, default: null },
      urgencyLevel: { type: String, enum: ["low", "normal", "high", "critical"], default: null },
      budgetMax: { type: Number, default: null },
      currency: { type: String, default: "USD" },
      recommendedAmount: { type: Number, default: null },
      minAmount: { type: Number, default: null },
      maxAmount: { type: Number, default: null },
      confidence: { type: String, default: null },
      matchedCarrierProfileIds: [{ type: Schema.Types.ObjectId, ref: "CarrierProfile" }],
      riskLevel: { type: String, enum: ["low", "medium", "high"], default: null },
      riskSummary: { type: String, default: null },
      negotiationSummary: { type: String, default: null },
      roadDistanceMeters: { type: Number, default: null },
      pickupDateOnly: { type: String, default: null },
      laneCaptureMode: {
        type: String,
        enum: ["full", "lane_datetime", "lane_time", "lane_with_date"],
        default: null,
      },
      plannerSummary: { type: String, default: null },
    },
    steps: { type: [stepSchema], default: [] },
    taskIndex: { type: Number, default: 0 },
    graphThreadId: { type: String, required: true, index: true },
    dispatchedQuoteId: { type: Schema.Types.ObjectId, ref: "Quote", default: null },
    terminalChatMessage: { type: String, default: null, maxlength: 4000 },
    errorMessage: { type: String, default: null, maxlength: 2000 },
  },
  { timestamps: true }
);

quoteOrchestrationRunSchema.index({ customerProfileId: 1, createdAt: -1 });

export const QuoteOrchestrationRun: Model<IQuoteOrchestrationRun> = mongoose.model<IQuoteOrchestrationRun>(
  "QuoteOrchestrationRun",
  quoteOrchestrationRunSchema
);
