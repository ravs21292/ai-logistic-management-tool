import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import { UserRole, type UserRoleType } from "../types/roles.js";

export type AssistantMessageRole = "user" | "assistant" | "system";

export interface IAssistantCitation {
  sourceId: string;
  title: string;
  score: number;
}

export interface IAssistantMessage extends Document {
  threadId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  ownerRole: UserRoleType;
  role: AssistantMessageRole;
  body: string;
  citations: IAssistantCitation[];
  /** Clickable follow-up questions when the advisor has no grounded answer. */
  suggestions?: string[];
  actions?: Array<{
    type: "open_route_picker" | "open_quote_form" | "open_quote_orchestration";
    label: string;
    payload?: {
      source: "advisor";
      threadId: string;
      autoRunAiAgent?: boolean;
      prefill?: {
        pickup: { lat: number; lng: number };
        delivery: { lat: number; lng: number };
        pickupArea: string;
        deliveryArea: string;
        pickupAt: string;
        cargoDescription: string;
        weightKg: number;
        urgencyLevel: "low" | "normal" | "high" | "critical";
        shipmentType: string;
        vehicleType: string;
      };
    };
  }>;
  tokenCount?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const assistantCitationSchema = new Schema<IAssistantCitation>(
  {
    sourceId: { type: String, required: true, trim: true, maxlength: 200 },
    title: { type: String, required: true, trim: true, maxlength: 300 },
    score: { type: Number, required: true, min: -1, max: 1 },
  },
  { _id: false }
);

const assistantActionSchema = new Schema(
  {
    type: {
      type: String,
      required: true,
      enum: ["open_route_picker", "open_quote_form", "open_quote_orchestration"],
    },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    payload: { type: Schema.Types.Mixed, default: null },
  },
  { _id: false }
);

const assistantMessageSchema = new Schema<IAssistantMessage>(
  {
    threadId: { type: Schema.Types.ObjectId, ref: "AssistantThread", required: true, index: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    ownerRole: { type: String, required: true, enum: Object.values(UserRole), index: true },
    role: { type: String, required: true, enum: ["user", "assistant", "system"], index: true },
    body: { type: String, required: true, trim: true, maxlength: 30_000 },
    citations: { type: [assistantCitationSchema], default: [] },
    suggestions: { type: [String], default: [] },
    actions: { type: [assistantActionSchema], default: [] },
    tokenCount: { type: Number, min: 0, default: null },
  },
  { timestamps: true }
);

assistantMessageSchema.index({ threadId: 1, createdAt: 1 });

export const AssistantMessage: Model<IAssistantMessage> = mongoose.model<IAssistantMessage>(
  "AssistantMessage",
  assistantMessageSchema
);
