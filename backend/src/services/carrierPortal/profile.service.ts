import { Types } from "mongoose";
import { User } from "../../models/User.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { ApiError } from "../../utils/ApiError.js";
import { hashPassword, verifyPassword } from "../../utils/password.js";
import { UserRole } from "../../types/roles.js";
import type { z } from "zod";
import type { carrierSelfProfileSchema, carrierChangePasswordSchema } from "../../validators/carrierPortalSchemas.js";

type SelfProfileInput = z.infer<typeof carrierSelfProfileSchema>;
type ChangePasswordInput = z.infer<typeof carrierChangePasswordSchema>;

export async function getOwnProfile(userId: string) {
  const user = await User.findById(userId).exec();
  if (!user || user.role !== UserRole.CARRIER) {
    throw ApiError.notFound("User not found");
  }
  const profile = await CarrierProfile.findOne({ userId: new Types.ObjectId(userId) }).exec();
  if (!profile) {
    throw ApiError.notFound("Profile not found");
  }
  return {
    id: String(profile._id),
    userId: String(user._id),
    email: user.email,
    profileEmail: profile.email,
    companyName: profile.companyName,
    contactName: profile.contactName,
    phone: profile.phone,
    dotNumber: profile.dotNumber,
    mcNumber: profile.mcNumber,
    insuranceProvider: profile.insuranceProvider,
    insurancePolicyNumber: profile.insurancePolicyNumber,
    insuranceExpiryDate: profile.insuranceExpiryDate?.toISOString() ?? null,
    addressLine1: profile.addressLine1,
    addressLine2: profile.addressLine2,
    city: profile.city,
    stateOrRegion: profile.stateOrRegion,
    postalCode: profile.postalCode,
    country: profile.country,
    notes: profile.notes,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export async function updateOwnProfile(userId: string, input: SelfProfileInput) {
  const user = await User.findById(userId).exec();
  if (!user || user.role !== UserRole.CARRIER) {
    throw ApiError.notFound("User not found");
  }
  const profile = await CarrierProfile.findOne({ userId: new Types.ObjectId(userId) }).exec();
  if (!profile) {
    throw ApiError.notFound("Profile not found");
  }

  if (input.email) {
    const next = input.email.trim().toLowerCase();
    const clash = await User.findOne({ email: next, _id: { $ne: user._id } });
    if (clash) {
      throw ApiError.conflict("Email already in use");
    }
    user.email = next;
    profile.email = next;
  }

  if (input.companyName !== undefined) profile.companyName = input.companyName;
  if (input.contactName !== undefined) profile.contactName = input.contactName;
  if (input.phone !== undefined) profile.phone = input.phone;
  if (input.dotNumber !== undefined) profile.dotNumber = input.dotNumber;
  if (input.mcNumber !== undefined) profile.mcNumber = input.mcNumber;
  if (input.insuranceProvider !== undefined) profile.insuranceProvider = input.insuranceProvider;
  if (input.insurancePolicyNumber !== undefined) profile.insurancePolicyNumber = input.insurancePolicyNumber;
  if (input.insuranceExpiryDate !== undefined) profile.insuranceExpiryDate = input.insuranceExpiryDate;
  if (input.addressLine1 !== undefined) profile.addressLine1 = input.addressLine1;
  if (input.addressLine2 !== undefined) profile.addressLine2 = input.addressLine2;
  if (input.city !== undefined) profile.city = input.city;
  if (input.stateOrRegion !== undefined) profile.stateOrRegion = input.stateOrRegion;
  if (input.postalCode !== undefined) profile.postalCode = input.postalCode;
  if (input.country !== undefined) profile.country = input.country;
  if (input.notes !== undefined) profile.notes = input.notes;

  await user.save();
  await profile.save();
  return getOwnProfile(userId);
}

export async function changeOwnPassword(userId: string, input: ChangePasswordInput): Promise<void> {
  const user = await User.findById(userId).exec();
  if (!user || user.role !== UserRole.CARRIER) {
    throw ApiError.notFound("User not found");
  }
  const ok = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!ok) {
    throw ApiError.unauthorized("Current password is incorrect");
  }
  user.passwordHash = await hashPassword(input.newPassword);
  await user.save();
}
