import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const QuoteDeleteRequestStatus = {
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
} as const;

export type QuoteDeleteRequestStatusType =
  (typeof QuoteDeleteRequestStatus)[keyof typeof QuoteDeleteRequestStatus];

export interface IQuoteDeleteRequest extends Document {
  quoteId: Types.ObjectId;
  customerProfileId: Types.ObjectId;
  reason: string;
  status: QuoteDeleteRequestStatusType;
  reviewedByAdminId?: Types.ObjectId;
  reviewedAt?: Date;
  adminNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

const quoteDeleteRequestSchema = new Schema<IQuoteDeleteRequest>(
  {
    quoteId: { type: Schema.Types.ObjectId, ref: "Quote", required: true, index: true },
    customerProfileId: { type: Schema.Types.ObjectId, ref: "CustomerProfile", required: true, index: true },
    reason: { type: String, required: true, trim: true, maxlength: 4000 },
    status: {
      type: String,
      required: true,
      enum: Object.values(QuoteDeleteRequestStatus),
      default: QuoteDeleteRequestStatus.PENDING,
      index: true,
    },
    reviewedByAdminId: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
    adminNote: { type: String, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

quoteDeleteRequestSchema.index({ quoteId: 1, status: 1 });

export const QuoteDeleteRequest: Model<IQuoteDeleteRequest> = mongoose.model<IQuoteDeleteRequest>(
  "QuoteDeleteRequest",
  quoteDeleteRequestSchema
);
