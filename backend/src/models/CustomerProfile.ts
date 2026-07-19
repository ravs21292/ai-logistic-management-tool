import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export interface ICustomerProfile extends Document {
  userId: Types.ObjectId;
  companyName: string;
  contactName: string;
  phone: string;
  email: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  stateOrRegion: string;
  postalCode: string;
  country: string;
  taxId?: string;
  notes?: string;
  createdByAdminId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const customerProfileSchema = new Schema<ICustomerProfile>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    companyName: { type: String, required: true, trim: true, maxlength: 200 },
    contactName: { type: String, required: true, trim: true, maxlength: 200 },
    phone: { type: String, required: true, trim: true, maxlength: 40 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 320 },
    addressLine1: { type: String, required: true, trim: true, maxlength: 200 },
    addressLine2: { type: String, trim: true, maxlength: 200 },
    city: { type: String, required: true, trim: true, maxlength: 100 },
    stateOrRegion: { type: String, required: true, trim: true, maxlength: 100 },
    postalCode: { type: String, required: true, trim: true, maxlength: 20 },
    country: { type: String, required: true, trim: true, maxlength: 100 },
    taxId: { type: String, trim: true, maxlength: 64 },
    notes: { type: String, trim: true, maxlength: 4000 },
    createdByAdminId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  },
  { timestamps: true }
);

customerProfileSchema.index({ companyName: "text", contactName: "text", email: "text" });

export const CustomerProfile: Model<ICustomerProfile> = mongoose.model<ICustomerProfile>(
  "CustomerProfile",
  customerProfileSchema
);
