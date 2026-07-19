import mongoose, { Schema, type Document, type Model } from "mongoose";
import type { UserRoleType } from "../types/roles.js";

export interface IUser extends Document {
  email: string;
  passwordHash: string;
  role: UserRoleType;
  isActive: boolean;
  refreshTokenHash: string | null;
  refreshTokenExpiresAt: Date | null;
  /** Increment to invalidate all outstanding refresh tokens for this user. */
  refreshTokenVersion: number;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 320,
    },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      required: true,
      enum: ["admin", "customer", "carrier"],
      index: true,
    },
    isActive: { type: Boolean, default: true, index: true },
    refreshTokenHash: { type: String, default: null },
    refreshTokenExpiresAt: { type: Date, default: null },
    refreshTokenVersion: { type: Number, default: 0, min: 0 },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const User: Model<IUser> = mongoose.model<IUser>("User", userSchema);
