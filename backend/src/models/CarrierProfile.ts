import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export interface ICarrierProfile extends Document {
  userId: Types.ObjectId;
  companyName: string;
  contactName: string;
  phone: string;
  email: string;
  dotNumber?: string;
  mcNumber?: string;
  insuranceProvider?: string;
  insurancePolicyNumber?: string;
  insuranceExpiryDate?: Date;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  stateOrRegion: string;
  postalCode: string;
  country: string;
  /** Optional home/base location used for nearby quote matching. */
  baseLocation?: {
    type: "Point";
    coordinates: [number, number];
  } | null;
  notes?: string;
  createdByAdminId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const carrierProfileSchema = new Schema<ICarrierProfile>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    companyName: { type: String, required: true, trim: true, maxlength: 200 },
    contactName: { type: String, required: true, trim: true, maxlength: 200 },
    phone: { type: String, required: true, trim: true, maxlength: 40 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 320 },
    dotNumber: { type: String, trim: true, maxlength: 32 },
    mcNumber: { type: String, trim: true, maxlength: 32 },
    insuranceProvider: { type: String, trim: true, maxlength: 200 },
    insurancePolicyNumber: { type: String, trim: true, maxlength: 120 },
    insuranceExpiryDate: { type: Date },
    addressLine1: { type: String, required: true, trim: true, maxlength: 200 },
    addressLine2: { type: String, trim: true, maxlength: 200 },
    city: { type: String, required: true, trim: true, maxlength: 100 },
    stateOrRegion: { type: String, required: true, trim: true, maxlength: 100 },
    postalCode: { type: String, required: true, trim: true, maxlength: 20 },
    country: { type: String, required: true, trim: true, maxlength: 100 },
    baseLocation: {
      type: new Schema(
        {
          type: {
            type: String,
            enum: ["Point"],
            required: true,
          },
          coordinates: {
            type: [Number],
            required: true,
            validate: {
              validator(v: unknown) {
                if (!Array.isArray(v) || v.length !== 2) return false;
                const [lng, lat] = v as [number, number];
                return (
                  Number.isFinite(lng) &&
                  Number.isFinite(lat) &&
                  lng >= -180 &&
                  lng <= 180 &&
                  lat >= -90 &&
                  lat <= 90
                );
              },
              message: "baseLocation coordinates must be [lng, lat]",
            },
          },
        },
        { _id: false }
      ),
      required: false,
    },
    notes: { type: String, trim: true, maxlength: 4000 },
    createdByAdminId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  },
  { timestamps: true }
);

carrierProfileSchema.index({ companyName: "text", contactName: "text", email: "text" });
carrierProfileSchema.index({ baseLocation: "2dsphere" });

export const CarrierProfile: Model<ICarrierProfile> = mongoose.model<ICarrierProfile>(
  "CarrierProfile",
  carrierProfileSchema
);
