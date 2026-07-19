import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

/** Lifecycle of a freight quote request (received from customer / system). */
export const QuoteStatus = {
  DRAFT: "draft",
  SUBMITTED: "submitted",
  QUOTED: "quoted",
  ACCEPTED: "accepted",
  COMPLETED: "completed",
  REJECTED: "rejected",
  EXPIRED: "expired",
  CANCELLED: "cancelled",
} as const;

export type QuoteStatusType = (typeof QuoteStatus)[keyof typeof QuoteStatus];

export interface QuoteLatLngPoint {
  lat: number;
  lng: number;
}

export interface IQuote extends Document {
  customerProfileId: Types.ObjectId;
  /** Set when the shipper accepts a carrier; until then stays unset so all carriers can see open quotes. */
  carrierProfileId?: Types.ObjectId;
  /** Shipper-chosen pickup pin (WGS84). */
  pickupGeo?: QuoteLatLngPoint | null;
  /** Shipper-chosen delivery pin (WGS84). */
  deliveryGeo?: QuoteLatLngPoint | null;
  /** Human-readable pickup region for listings (e.g. city, province). */
  pickupArea: string;
  /** Human-readable delivery region for listings. */
  deliveryArea: string;
  /** Optional pickup-side notes (dock, gate, etc.); may be empty. */
  originSummary: string;
  /** Optional delivery-side notes; may be empty. */
  destinationSummary: string;
  cargoDescription: string;
  /** Cargo weight in kilograms (shipper-provided; required on new quotes). */
  weightKg?: number;
  /** e.g. FTL, LTL, Reefer — shipper-provided label. */
  shipmentType?: string;
  /** e.g. Dry van, Flatbed — shipper-provided label. */
  vehicleType?: string;
  /** low | normal | high | critical */
  urgencyLevel?: string;
  amount: number;
  currency: string;
  status: QuoteStatusType;
  /** When the quote request was received (for daily trend charts). */
  receivedAt: Date;
  /** Customer (shipper) may PATCH the quote at most once while allowed. */
  customerSelfEditUsed: boolean;
  /** End of window for the one customer self-edit (set on create; legacy quotes infer from receivedAt). */
  customerEditWindowEndsAt?: Date;
  /** Shipper-requested pickup window (date/time). */
  pickupAt?: Date | null;
  /** Shipper-requested delivery window (date/time). */
  deliveryAt?: Date | null;
  /**
   * Submitted quotes only: carrier profiles this request was routed to (shipper selection or nearby match).
   * Empty array = open marketplace (any carrier). Omitted on older rows = treat as open (backward compatible).
   */
  notifiedCarrierProfileIds?: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const latLngPointSchema = new Schema<QuoteLatLngPoint>(
  {
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
  },
  { _id: false }
);

const quoteSchema = new Schema<IQuote>(
  {
    customerProfileId: { type: Schema.Types.ObjectId, ref: "CustomerProfile", required: true, index: true },
    /** Awarded carrier after shipper approves a deal request; not set during open bidding. */
    carrierProfileId: { type: Schema.Types.ObjectId, ref: "CarrierProfile", index: true },
    pickupGeo: { type: latLngPointSchema, default: null },
    deliveryGeo: { type: latLngPointSchema, default: null },
    pickupArea: { type: String, trim: true, maxlength: 200, default: "" },
    deliveryArea: { type: String, trim: true, maxlength: 200, default: "" },
    originSummary: { type: String, trim: true, maxlength: 500, default: "" },
    destinationSummary: { type: String, trim: true, maxlength: 500, default: "" },
    cargoDescription: { type: String, required: true, trim: true, maxlength: 2000 },
    weightKg: { type: Number, min: 0 },
    shipmentType: { type: String, trim: true, maxlength: 120 },
    vehicleType: { type: String, trim: true, maxlength: 120 },
    urgencyLevel: { type: String, trim: true, maxlength: 32 },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, trim: true, uppercase: true, maxlength: 8, default: "USD" },
    status: {
      type: String,
      required: true,
      enum: Object.values(QuoteStatus),
      default: QuoteStatus.SUBMITTED,
      index: true,
    },
    receivedAt: { type: Date, required: true, default: () => new Date(), index: true },
    customerSelfEditUsed: { type: Boolean, default: false, index: true },
    customerEditWindowEndsAt: { type: Date },
    pickupAt: { type: Date, default: null },
    deliveryAt: { type: Date, default: null },
    notifiedCarrierProfileIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "CarrierProfile" }],
      default: undefined,
    },
  },
  { timestamps: true }
);

quoteSchema.index({ receivedAt: 1, status: 1 });
quoteSchema.index({ status: 1, notifiedCarrierProfileIds: 1 });

export const Quote: Model<IQuote> = mongoose.model<IQuote>("Quote", quoteSchema);
