import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

/** Admin: pending shipper request (removed when any admin resolves the request). */
export const NotificationCategory = {
  ADMIN_PENDING_QUOTE_DELETE: "admin_pending_quote_delete",
  ADMIN_PENDING_QUOTE_EDIT: "admin_pending_quote_edit",
  /** Shipper: admin acted on their request (cleared when shipper marks read). */
  CUSTOMER_REQUEST_OUTCOME: "customer_request_outcome",
  /** Shipper: carrier asks customer approval for shipment plan. */
  CUSTOMER_DEAL_REQUEST_PENDING: "customer_deal_request_pending",
  /** Carrier: new quote request assigned / notified to this carrier. */
  CARRIER_NEW_QUOTE: "carrier_new_quote",
  /** Carrier: customer approved/rejected shipment approval request. */
  CARRIER_DEAL_REQUEST_OUTCOME: "carrier_deal_request_outcome",
  /** Shipper: carrier started the trip. */
  CUSTOMER_SHIPMENT_STARTED: "customer_shipment_started",
  /** Shipper: carrier marked shipment as delivered (confirm completion on quote). */
  CUSTOMER_SHIPMENT_DELIVERED: "customer_shipment_delivered",
  /** Carrier: shipper confirmed quote/shipment complete after delivery. */
  CARRIER_SHIPMENT_COMPLETED_BY_CUSTOMER: "carrier_shipment_completed_by_customer",
  CUSTOMER_CHAT_MESSAGE: "customer_chat_message",
  CARRIER_CHAT_MESSAGE: "carrier_chat_message",
} as const;

export type NotificationCategoryType = (typeof NotificationCategory)[keyof typeof NotificationCategory];

export type QuoteRequestKindType = "delete" | "edit";

export interface INotification extends Document {
  recipientUserId: Types.ObjectId;
  category: NotificationCategoryType;
  title: string;
  body?: string;
  quoteId: Types.ObjectId;
  quoteRequestId: Types.ObjectId;
  requestKind: QuoteRequestKindType;
  /** Set for customer_request_outcome: approved | rejected (delete), applied | rejected (edit). */
  outcome?: string;
  /** Shipper notifications only; null = unread. Admin rows omit read (rows deleted on resolve). */
  readAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    recipientUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    category: {
      type: String,
      required: true,
      enum: Object.values(NotificationCategory),
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 300 },
    body: { type: String, trim: true, maxlength: 2000 },
    quoteId: { type: Schema.Types.ObjectId, ref: "Quote", required: true, index: true },
    quoteRequestId: { type: Schema.Types.ObjectId, required: true, index: true },
    requestKind: { type: String, required: true, enum: ["delete", "edit"] },
    outcome: { type: String, trim: true, maxlength: 64 },
    readAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientUserId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ quoteRequestId: 1, category: 1 });

export const Notification: Model<INotification> = mongoose.model<INotification>("Notification", notificationSchema);
