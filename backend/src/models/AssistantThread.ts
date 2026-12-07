import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import { UserRole, type UserRoleType } from "../types/roles.js";

export interface IAssistantThread extends Document {
  ownerUserId: Types.ObjectId;
  ownerRole: UserRoleType;
  audience: UserRoleType;
  title: string;
  /** Original NL quote request before yes/no confirmation (orchestration path). */
  pendingQuoteMessage?: string | null;
  advisorState?: {
    flow: "create_quote";
    stage:
      | "confirm_start"
      | "collect_pickup_address"
      | "confirm_pickup_address"
      | "collect_delivery_address"
      | "confirm_delivery_address"
      | "collect_route_map"
      | "collect_pickup_at"
      | "confirm_pickup_at"
      | "collect_cargo_description"
      | "collect_weight_kg"
      | "collect_urgency_level"
      | "collect_shipment_type"
      | "collect_vehicle_type"
      | "ready_to_open_quote";
    pickup?: { lat: number; lng: number } | null;
    delivery?: { lat: number; lng: number } | null;
    pickupArea?: string | null;
    deliveryArea?: string | null;
    pendingPickupAtIso?: string | null;
    pickupAtIso?: string | null;
    cargoDescription?: string | null;
    weightKg?: number | null;
    urgencyLevel?: "low" | "normal" | "high" | "critical" | null;
    shipmentType?: string | null;
    vehicleType?: string | null;
  } | null;
  lastMessageAt: Date;
  archivedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const assistantThreadSchema = new Schema<IAssistantThread>(
  {
    ownerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    ownerRole: { type: String, required: true, enum: Object.values(UserRole), index: true },
    audience: { type: String, required: true, enum: Object.values(UserRole), index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    pendingQuoteMessage: { type: String, default: null, maxlength: 4000 },
    advisorState: {
      flow: { type: String, enum: ["create_quote"] },
      stage: {
        type: String,
        enum: [
          "confirm_start",
          "collect_pickup_address",
          "confirm_pickup_address",
          "collect_delivery_address",
          "confirm_delivery_address",
          "collect_route_map",
          "collect_pickup_at",
          "confirm_pickup_at",
          "collect_cargo_description",
          "collect_weight_kg",
          "collect_urgency_level",
          "collect_shipment_type",
          "collect_vehicle_type",
          "ready_to_open_quote",
        ],
      },
      pickup: {
        lat: { type: Number, default: null },
        lng: { type: Number, default: null },
      },
      delivery: {
        lat: { type: Number, default: null },
        lng: { type: Number, default: null },
      },
      pickupArea: { type: String, default: null },
      deliveryArea: { type: String, default: null },
      pendingPickupAtIso: { type: String, default: null },
      pickupAtIso: { type: String, default: null },
      cargoDescription: { type: String, default: null },
      weightKg: { type: Number, default: null },
      urgencyLevel: { type: String, enum: ["low", "normal", "high", "critical"], default: null },
      shipmentType: { type: String, default: null },
      vehicleType: { type: String, default: null },
    },
    lastMessageAt: { type: Date, required: true, default: () => new Date(), index: true },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

assistantThreadSchema.index({ ownerUserId: 1, archivedAt: 1, lastMessageAt: -1 });

export const AssistantThread: Model<IAssistantThread> = mongoose.model<IAssistantThread>(
  "AssistantThread",
  assistantThreadSchema
);
