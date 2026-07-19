import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const ShipmentStatus = {
  PENDING: "pending",
  IN_PROGRESS: "in_progress",
  /** Carrier marked goods delivered; shipper must confirm to close the quote. */
  DELIVERED: "delivered",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
} as const;

export type ShipmentStatusType = (typeof ShipmentStatus)[keyof typeof ShipmentStatus];

export interface ShipmentRatingEntry {
  stars: number;
  comment?: string;
  ratedAt: Date;
}

export interface ShipmentLastKnownLocation {
  lat: number;
  lng: number;
  recordedAt: Date;
  accuracy?: number | null;
  source?: "gps" | "manual";
}

export interface IShipment extends Document {
  quoteId?: Types.ObjectId;
  customerProfileId: Types.ObjectId;
  carrierProfileId: Types.ObjectId;
  referenceCode: string;
  status: ShipmentStatusType;
  /** Revenue recognized when shipment completes (for admin totals). */
  revenue: number;
  currency: string;
  startedAt?: Date;
  /** Set when carrier marks delivery (before shipper confirms completion). */
  deliveredAt?: Date;
  completedAt?: Date;
  /** Denormalized from latest carrier ping for quick reads. */
  lastKnownLocation?: ShipmentLastKnownLocation | null;
  /** Carrier rates the shipper (one-time after deliver, or forfeited when shipper completes). */
  carrierToShipperRating?: ShipmentRatingEntry;
  carrierToShipperSkippedAt?: Date;
  /** Shipper rates the carrier (one-time when confirming quote complete). */
  shipperToCarrierRating?: ShipmentRatingEntry;
  shipperToCarrierSkippedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const shipmentRatingEntrySchema = new Schema<ShipmentRatingEntry>(
  {
    stars: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 2000 },
    ratedAt: { type: Date, required: true },
  },
  { _id: false }
);

const lastKnownLocationSchema = new Schema<ShipmentLastKnownLocation>(
  {
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
    recordedAt: { type: Date, required: true },
    accuracy: { type: Number, default: null, min: 0 },
    source: { type: String, enum: ["gps", "manual"] },
  },
  { _id: false }
);

const shipmentSchema = new Schema<IShipment>(
  {
    quoteId: { type: Schema.Types.ObjectId, ref: "Quote", index: true },
    customerProfileId: { type: Schema.Types.ObjectId, ref: "CustomerProfile", required: true, index: true },
    carrierProfileId: { type: Schema.Types.ObjectId, ref: "CarrierProfile", required: true, index: true },
    referenceCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 64, unique: true },
    status: {
      type: String,
      required: true,
      enum: Object.values(ShipmentStatus),
      default: ShipmentStatus.PENDING,
      index: true,
    },
    revenue: { type: Number, required: true, min: 0, default: 0 },
    currency: { type: String, required: true, trim: true, uppercase: true, maxlength: 8, default: "USD" },
    startedAt: { type: Date },
    deliveredAt: { type: Date, index: true },
    completedAt: { type: Date, index: true },
    carrierToShipperRating: { type: shipmentRatingEntrySchema },
    carrierToShipperSkippedAt: { type: Date },
    shipperToCarrierRating: { type: shipmentRatingEntrySchema },
    shipperToCarrierSkippedAt: { type: Date },
    lastKnownLocation: { type: lastKnownLocationSchema, default: null },
  },
  { timestamps: true }
);

shipmentSchema.index({ status: 1, completedAt: 1 });

export const Shipment: Model<IShipment> = mongoose.model<IShipment>("Shipment", shipmentSchema);
