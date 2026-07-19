import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import { env } from "../config/env.js";

export type ShipmentPingSource = "gps" | "manual";

export interface IShipmentLocationPing extends Document {
  shipmentId: Types.ObjectId;
  carrierProfileId: Types.ObjectId;
  lat: number;
  lng: number;
  accuracy: number | null;
  source: ShipmentPingSource;
  recordedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const shipmentLocationPingSchema = new Schema<IShipmentLocationPing>(
  {
    shipmentId: { type: Schema.Types.ObjectId, ref: "Shipment", required: true, index: true },
    carrierProfileId: { type: Schema.Types.ObjectId, ref: "CarrierProfile", required: true, index: true },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
    accuracy: { type: Number, default: null, min: 0 },
    source: { type: String, required: true, enum: ["gps", "manual"], default: "gps" },
    recordedAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: true }
);

shipmentLocationPingSchema.index({ shipmentId: 1, recordedAt: -1 });
shipmentLocationPingSchema.index(
  { recordedAt: 1 },
  { expireAfterSeconds: Math.max(60, env.TRACKING_PING_RETENTION_DAYS * 24 * 60 * 60) }
);

export const ShipmentLocationPing: Model<IShipmentLocationPing> = mongoose.model<IShipmentLocationPing>(
  "ShipmentLocationPing",
  shipmentLocationPingSchema
);
