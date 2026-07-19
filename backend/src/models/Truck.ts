import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const TruckStatus = {
  ACTIVE: "active",
  MAINTENANCE: "maintenance",
  INACTIVE: "inactive",
} as const;

export type TruckStatusType = (typeof TruckStatus)[keyof typeof TruckStatus];

export interface ITruck extends Document {
  carrierProfileId: Types.ObjectId;
  vin: string;
  licensePlate: string;
  truckType: string;
  capacityWeightKg: number;
  yearManufactured: number;
  status: TruckStatusType;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const truckSchema = new Schema<ITruck>(
  {
    carrierProfileId: { type: Schema.Types.ObjectId, ref: "CarrierProfile", required: true, index: true },
    vin: { type: String, required: true, trim: true, uppercase: true, maxlength: 32 },
    licensePlate: { type: String, required: true, trim: true, uppercase: true, maxlength: 24 },
    truckType: { type: String, required: true, trim: true, maxlength: 120 },
    capacityWeightKg: { type: Number, required: true, min: 0 },
    yearManufactured: { type: Number, required: true, min: 1980, max: 2100 },
    status: {
      type: String,
      required: true,
      enum: [TruckStatus.ACTIVE, TruckStatus.MAINTENANCE, TruckStatus.INACTIVE],
      default: TruckStatus.ACTIVE,
      index: true,
    },
    notes: { type: String, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

truckSchema.index({ carrierProfileId: 1, vin: 1 }, { unique: true });

export const Truck: Model<ITruck> = mongoose.model<ITruck>("Truck", truckSchema);
