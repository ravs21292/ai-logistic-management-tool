import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const InvoicePaymentStatus = {
  PENDING: "pending",
  PAID: "paid",
} as const;

export type InvoicePaymentStatusType = (typeof InvoicePaymentStatus)[keyof typeof InvoicePaymentStatus];

export const InvoiceEventType = {
  DEAL_APPROVED: "deal_approved",
  SHIPMENT_COMPLETED: "shipment_completed",
} as const;

export type InvoiceEventType = (typeof InvoiceEventType)[keyof typeof InvoiceEventType];

export interface IInvoice extends Document {
  invoiceNumber: string;
  quoteId: Types.ObjectId;
  shipmentId: Types.ObjectId;
  dealRequestId?: Types.ObjectId | null;
  customerProfileId: Types.ObjectId;
  carrierProfileId: Types.ObjectId;
  paymentStatus: InvoicePaymentStatusType;
  issuedForEvent: InvoiceEventType;
  amount: number;
  currency: string;
  issuedAt: Date;
  paidAt?: Date | null;
  supersedesInvoiceId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const invoiceSchema = new Schema<IInvoice>(
  {
    invoiceNumber: { type: String, required: true, unique: true, index: true, trim: true, maxlength: 64 },
    quoteId: { type: Schema.Types.ObjectId, ref: "Quote", required: true, index: true },
    shipmentId: { type: Schema.Types.ObjectId, ref: "Shipment", required: true, index: true },
    dealRequestId: { type: Schema.Types.ObjectId, ref: "QuoteDealRequest", default: null },
    customerProfileId: { type: Schema.Types.ObjectId, ref: "CustomerProfile", required: true, index: true },
    carrierProfileId: { type: Schema.Types.ObjectId, ref: "CarrierProfile", required: true, index: true },
    paymentStatus: {
      type: String,
      required: true,
      enum: Object.values(InvoicePaymentStatus),
      index: true,
    },
    issuedForEvent: {
      type: String,
      required: true,
      enum: Object.values(InvoiceEventType),
      index: true,
    },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, trim: true, uppercase: true, maxlength: 8, default: "USD" },
    issuedAt: { type: Date, required: true, default: () => new Date(), index: true },
    paidAt: { type: Date, default: null },
    supersedesInvoiceId: { type: Schema.Types.ObjectId, ref: "Invoice", default: null },
  },
  { timestamps: true }
);

invoiceSchema.index({ quoteId: 1, paymentStatus: 1 }, { unique: true });
invoiceSchema.index({ shipmentId: 1, paymentStatus: 1 });

export const Invoice: Model<IInvoice> = mongoose.model<IInvoice>("Invoice", invoiceSchema);

