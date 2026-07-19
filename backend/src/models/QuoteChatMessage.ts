import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import { UserRole, type UserRoleType } from "../types/roles.js";

export interface IQuoteChatMessage extends Document {
  quoteId: Types.ObjectId;
  senderUserId: Types.ObjectId;
  senderRole: UserRoleType;
  recipientUserId: Types.ObjectId;
  recipientRole: UserRoleType;
  body: string;
  deletedByUserIds: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const quoteChatMessageSchema = new Schema<IQuoteChatMessage>(
  {
    quoteId: { type: Schema.Types.ObjectId, ref: "Quote", required: true, index: true },
    senderUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    senderRole: { type: String, required: true, enum: Object.values(UserRole) },
    recipientUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    recipientRole: { type: String, required: true, enum: Object.values(UserRole) },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    deletedByUserIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true }
);

quoteChatMessageSchema.index({ quoteId: 1, createdAt: 1 });

export const QuoteChatMessage: Model<IQuoteChatMessage> = mongoose.model<IQuoteChatMessage>(
  "QuoteChatMessage",
  quoteChatMessageSchema
);
