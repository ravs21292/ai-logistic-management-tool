import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const QuoteDealRequestStatus = {
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
  CANCELLED: "cancelled",
} as const;

export type QuoteDealRequestStatusType = (typeof QuoteDealRequestStatus)[keyof typeof QuoteDealRequestStatus];

export interface IQuoteDealRequest extends Document {
  quoteId: Types.ObjectId;
  customerProfileId: Types.ObjectId;
  carrierProfileId: Types.ObjectId;
  shipmentType: string;
  agreedPrice: number;
  currency: string;
  routeSummary: string;
  truckNumberPlate: string;
  driverName: string;
  loadAt: Date;
  status: QuoteDealRequestStatusType;
  customerDecisionNote?: string;
  reviewedAt?: Date;
  reviewedByCustomerUserId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const quoteDealRequestSchema = new Schema<IQuoteDealRequest>(
  {
    quoteId: { type: Schema.Types.ObjectId, ref: "Quote", required: true, index: true },
    customerProfileId: { type: Schema.Types.ObjectId, ref: "CustomerProfile", required: true, index: true },
    carrierProfileId: { type: Schema.Types.ObjectId, ref: "CarrierProfile", required: true, index: true },
    shipmentType: { type: String, required: true, trim: true, maxlength: 120 },
    agreedPrice: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, trim: true, uppercase: true, maxlength: 8, default: "USD" },
    routeSummary: { type: String, required: true, trim: true, maxlength: 1000 },
    truckNumberPlate: { type: String, required: true, trim: true, maxlength: 64 },
    driverName: { type: String, required: true, trim: true, maxlength: 200 },
    loadAt: { type: Date, required: true },
    status: {
      type: String,
      required: true,
      enum: Object.values(QuoteDealRequestStatus),
      default: QuoteDealRequestStatus.PENDING,
      index: true,
    },
    customerDecisionNote: { type: String, trim: true, maxlength: 2000 },
    reviewedAt: { type: Date },
    reviewedByCustomerUserId: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

quoteDealRequestSchema.index({ quoteId: 1, status: 1 });

export const QuoteDealRequest: Model<IQuoteDealRequest> = mongoose.model<IQuoteDealRequest>(
  "QuoteDealRequest",
  quoteDealRequestSchema
);
