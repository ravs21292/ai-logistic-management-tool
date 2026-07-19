import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export interface IQuoteAssistantSessionEvent {
  step: string;
  message: string;
  createdAt: Date;
}

export interface IQuoteAssistantModelRun {
  step: string;
  modelType: "pricing_engine" | "carrier_matching" | "dispatch_orchestrator";
  modelName: string;
  modelVersion?: string | null;
  status: "success" | "error";
  startedAt: Date;
  finishedAt: Date;
  latencyMs: number;
  inputHash: string;
  outputHash?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface IQuoteAssistantSession extends Document {
  customerProfileId: Types.ObjectId;
  quoteDraft: {
    pickup: { lat: number; lng: number };
    delivery: { lat: number; lng: number };
    pickupAt: Date;
    deliveryAt: Date;
    pickupArea: string;
    deliveryArea: string;
    originSummary: string;
    destinationSummary: string;
    cargoDescription: string;
    weightKg: number;
    shipmentType: string;
    vehicleType: string;
    urgencyLevel: "low" | "normal" | "high" | "critical";
    amount: number;
    currency: string;
    status: "submitted";
  };
  recommendation: {
    recommendedAmount: number;
    minAmount: number;
    maxAmount: number;
    confidence: "low" | "medium" | "high";
    rationale: string[];
  };
  matchedCarriers: Array<{
    carrierProfileId: Types.ObjectId;
    userId: Types.ObjectId;
    companyName: string;
    contactName: string;
    vehicleHint?: string | null;
    distanceMeters: number;
    ratingAverage?: number | null;
    ratingCount?: number | null;
    address: {
      addressLine1: string;
      addressLine2?: string | null;
      city: string;
      stateOrRegion: string;
      postalCode: string;
      country: string;
    };
    location: { lat: number; lng: number };
  }>;
  selectedCarrierProfileIds: Types.ObjectId[];
  status: "ready_for_approval" | "dispatched";
  events: IQuoteAssistantSessionEvent[];
  modelRuns: IQuoteAssistantModelRun[];
  dispatchedQuoteId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const eventSchema = new Schema<IQuoteAssistantSessionEvent>(
  {
    step: { type: String, required: true, trim: true, maxlength: 80 },
    message: { type: String, required: true, trim: true, maxlength: 800 },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false }
);

const modelRunSchema = new Schema<IQuoteAssistantModelRun>(
  {
    step: { type: String, required: true, trim: true, maxlength: 80 },
    modelType: {
      type: String,
      required: true,
      enum: ["pricing_engine", "carrier_matching", "dispatch_orchestrator"],
    },
    modelName: { type: String, required: true, trim: true, maxlength: 120 },
    modelVersion: { type: String, trim: true, maxlength: 120, default: null },
    status: { type: String, required: true, enum: ["success", "error"] },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, required: true },
    latencyMs: { type: Number, required: true, min: 0 },
    inputHash: { type: String, required: true, trim: true, maxlength: 128 },
    outputHash: { type: String, trim: true, maxlength: 128, default: null },
    errorCode: { type: String, trim: true, maxlength: 80, default: null },
    errorMessage: { type: String, trim: true, maxlength: 500, default: null },
  },
  { _id: false }
);

const quoteAssistantSessionSchema = new Schema<IQuoteAssistantSession>(
  {
    customerProfileId: { type: Schema.Types.ObjectId, ref: "CustomerProfile", required: true, index: true },
    quoteDraft: {
      pickup: {
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
      },
      delivery: {
        lat: { type: Number, required: true },
        lng: { type: Number, required: true },
      },
      pickupAt: { type: Date, required: true },
      deliveryAt: { type: Date, required: true },
      pickupArea: { type: String, required: true, trim: true, maxlength: 200 },
      deliveryArea: { type: String, required: true, trim: true, maxlength: 200 },
      originSummary: { type: String, trim: true, maxlength: 500, default: "" },
      destinationSummary: { type: String, trim: true, maxlength: 500, default: "" },
      cargoDescription: { type: String, required: true, trim: true, maxlength: 2000 },
      weightKg: { type: Number, required: true, min: 0 },
      shipmentType: { type: String, required: true, trim: true, maxlength: 120 },
      vehicleType: { type: String, required: true, trim: true, maxlength: 120 },
      urgencyLevel: { type: String, required: true, enum: ["low", "normal", "high", "critical"] },
      amount: { type: Number, required: true, min: 0 },
      currency: { type: String, required: true, trim: true, uppercase: true, maxlength: 8 },
      status: { type: String, required: true, enum: ["submitted"], default: "submitted" },
    },
    recommendation: {
      recommendedAmount: { type: Number, required: true, min: 0 },
      minAmount: { type: Number, required: true, min: 0 },
      maxAmount: { type: Number, required: true, min: 0 },
      confidence: { type: String, required: true, enum: ["low", "medium", "high"] },
      rationale: [{ type: String, required: true }],
    },
    matchedCarriers: [
      {
        carrierProfileId: { type: Schema.Types.ObjectId, ref: "CarrierProfile", required: true },
        userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        companyName: { type: String, required: true, trim: true, maxlength: 200 },
        contactName: { type: String, required: true, trim: true, maxlength: 200 },
        vehicleHint: { type: String, trim: true, default: null },
        distanceMeters: { type: Number, required: true, min: 0 },
        ratingAverage: { type: Number, default: null },
        ratingCount: { type: Number, default: null },
        address: {
          addressLine1: { type: String, required: true, trim: true, maxlength: 200 },
          addressLine2: { type: String, trim: true, maxlength: 200, default: null },
          city: { type: String, required: true, trim: true, maxlength: 100 },
          stateOrRegion: { type: String, required: true, trim: true, maxlength: 100 },
          postalCode: { type: String, required: true, trim: true, maxlength: 20 },
          country: { type: String, required: true, trim: true, maxlength: 100 },
        },
        location: {
          lat: { type: Number, required: true },
          lng: { type: Number, required: true },
        },
      },
    ],
    selectedCarrierProfileIds: [{ type: Schema.Types.ObjectId, ref: "CarrierProfile", required: true }],
    status: { type: String, required: true, enum: ["ready_for_approval", "dispatched"], index: true },
    events: [eventSchema],
    modelRuns: [modelRunSchema],
    dispatchedQuoteId: { type: Schema.Types.ObjectId, ref: "Quote", default: null },
  },
  { timestamps: true }
);

quoteAssistantSessionSchema.index({ customerProfileId: 1, createdAt: -1 });

export const QuoteAssistantSession: Model<IQuoteAssistantSession> = mongoose.model<IQuoteAssistantSession>(
  "QuoteAssistantSession",
  quoteAssistantSessionSchema
);

