import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const QuoteEditRequestStatus = {
  PENDING: "pending",
  APPLIED: "applied",
  REJECTED: "rejected",
} as const;

export type QuoteEditRequestStatusType =
  (typeof QuoteEditRequestStatus)[keyof typeof QuoteEditRequestStatus];

export interface IQuoteEditRequest extends Document {
  quoteId: Types.ObjectId;
  customerProfileId: Types.ObjectId;
  reason: string;
  /** Optional structured fields the customer asks to change (admin reviews). */
  requestedChanges?: Record<string, unknown>;
  status: QuoteEditRequestStatusType;
  reviewedByAdminId?: Types.ObjectId;
  reviewedAt?: Date;
  adminNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

const quoteEditRequestSchema = new Schema<IQuoteEditRequest>(
  {
    quoteId: { type: Schema.Types.ObjectId, ref: "Quote", required: true, index: true },
    customerProfileId: { type: Schema.Types.ObjectId, ref: "CustomerProfile", required: true, index: true },
    reason: { type: String, required: true, trim: true, maxlength: 4000 },
    requestedChanges: { type: Schema.Types.Mixed },
    status: {
      type: String,
      required: true,
      enum: Object.values(QuoteEditRequestStatus),
      default: QuoteEditRequestStatus.PENDING,
      index: true,
    },
    reviewedByAdminId: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
    adminNote: { type: String, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

quoteEditRequestSchema.index({ quoteId: 1, status: 1 });

export const QuoteEditRequest: Model<IQuoteEditRequest> = mongoose.model<IQuoteEditRequest>(
  "QuoteEditRequest",
  quoteEditRequestSchema
);
