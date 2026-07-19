import { Types } from "mongoose";
import { User } from "../../models/User.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { Truck } from "../../models/Truck.js";
import { Quote } from "../../models/Quote.js";
import { Shipment } from "../../models/Shipment.js";
import { ApiError } from "../../utils/ApiError.js";
import * as profileRatingAggregates from "./profileRatingAggregates.js";
import { hashPassword } from "../../utils/password.js";
import { UserRole } from "../../types/roles.js";
import type { z } from "zod";
import type { createCarrierBodySchema, updateCarrierBodySchema } from "../../validators/adminSchemas.js";
import { geocodeBusinessAddress } from "../addressGeocode.service.js";

type CreateCarrierInput = z.infer<typeof createCarrierBodySchema>;
type UpdateCarrierInput = z.infer<typeof updateCarrierBodySchema>;

function toPublicCarrier(
  user: { _id: Types.ObjectId; email: string; isActive: boolean; role: string },
  profile: {
    _id: Types.ObjectId;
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
    baseLocation?: { type: "Point"; coordinates: [number, number] } | null;
    notes?: string;
    createdAt: Date;
    updatedAt: Date;
  }
) {
  return {
    id: String(profile._id),
    userId: String(user._id),
    email: user.email,
    profileEmail: profile.email,
    isActive: user.isActive,
    role: user.role,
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
    baseLocation:
      profile.baseLocation?.coordinates && profile.baseLocation.coordinates.length === 2
        ? { lat: profile.baseLocation.coordinates[1], lng: profile.baseLocation.coordinates[0] }
        : null,
    notes: profile.notes,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export async function createCarrier(adminUserId: string, input: CreateCarrierInput) {
  const adminObjectId = new Types.ObjectId(adminUserId);
  const email = input.email.trim().toLowerCase();
  const existing = await User.findOne({ email });
  if (existing) {
    throw ApiError.conflict("A user with this email already exists");
  }

  const passwordHash = await hashPassword(input.password);
  const user = await User.create({
    email,
    passwordHash,
    role: UserRole.CARRIER,
    isActive: true,
  });

  try {
    const fallbackBase = input.baseLocation
      ? input.baseLocation
      : await geocodeBusinessAddress({
          addressLine1: input.addressLine1,
          addressLine2: input.addressLine2,
          city: input.city,
          stateOrRegion: input.stateOrRegion,
          postalCode: input.postalCode,
          country: input.country,
        });
    const profile = await CarrierProfile.create({
      userId: user._id,
      companyName: input.companyName,
      contactName: input.contactName,
      phone: input.phone,
      email,
      dotNumber: input.dotNumber,
      mcNumber: input.mcNumber,
      insuranceProvider: input.insuranceProvider,
      insurancePolicyNumber: input.insurancePolicyNumber,
      insuranceExpiryDate: input.insuranceExpiryDate,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      city: input.city,
      stateOrRegion: input.stateOrRegion,
      postalCode: input.postalCode,
      country: input.country,
      baseLocation: fallbackBase ? { type: "Point", coordinates: [fallbackBase.lng, fallbackBase.lat] } : null,
      notes: input.notes,
      createdByAdminId: adminObjectId,
    });
    return { ...toPublicCarrier(user, profile), ratingAverage: null, ratingCount: null };
  } catch (err) {
    await User.deleteOne({ _id: user._id });
    throw err;
  }
}

export async function listCarriers(page: number, limit: number, search?: string) {
  const skip = (page - 1) * limit;
  const filter: Record<string, unknown> = {};
  if (search && search.length > 0) {
    const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ companyName: rx }, { contactName: rx }, { email: rx }];
  }

  const [rows, total] = await Promise.all([
    CarrierProfile.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate<{ _id: Types.ObjectId; email: string; isActive: boolean; role: string }>("userId", "email isActive role")
      .lean()
      .exec(),
    CarrierProfile.countDocuments(filter),
  ]);

  const profileIds = rows.map((row) => row._id as Types.ObjectId);
  const ratingMap = await profileRatingAggregates.aggregateCarrierRatingsByCarrierIds(profileIds);

  const items = rows.map((row) => {
    const u = row.userId as unknown as {
      _id: Types.ObjectId;
      email: string;
      isActive: boolean;
      role: string;
    };
    const base = toPublicCarrier(u, {
      _id: row._id as Types.ObjectId,
      companyName: row.companyName,
      contactName: row.contactName,
      phone: row.phone,
      email: row.email,
      dotNumber: row.dotNumber,
      mcNumber: row.mcNumber,
      insuranceProvider: row.insuranceProvider,
      insurancePolicyNumber: row.insurancePolicyNumber,
      insuranceExpiryDate: row.insuranceExpiryDate,
      addressLine1: row.addressLine1,
      addressLine2: row.addressLine2,
      city: row.city,
      stateOrRegion: row.stateOrRegion,
      postalCode: row.postalCode,
      country: row.country,
      notes: row.notes,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
    const r = ratingMap.get(String(row._id));
    return {
      ...base,
      ratingAverage: r ? r.average : null,
      ratingCount: r ? r.count : null,
    };
  });

  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function getCarrierById(profileId: string) {
  if (!Types.ObjectId.isValid(profileId)) {
    throw ApiError.badRequest("Invalid carrier id");
  }
  const profile = await CarrierProfile.findById(profileId)
    .populate<{ _id: Types.ObjectId; email: string; isActive: boolean; role: string }>("userId", "email isActive role")
    .exec();
  if (!profile) {
    throw ApiError.notFound("Carrier not found");
  }
  const u = profile.userId as unknown as {
    _id: Types.ObjectId;
    email: string;
    isActive: boolean;
    role: string;
  };
  const base = toPublicCarrier(u, profile);
  const ratingMap = await profileRatingAggregates.aggregateCarrierRatingsByCarrierIds([
    profile._id as Types.ObjectId,
  ]);
  const r = ratingMap.get(profileId);
  return {
    ...base,
    ratingAverage: r ? r.average : null,
    ratingCount: r ? r.count : null,
  };
}

export async function updateCarrier(profileId: string, input: UpdateCarrierInput) {
  if (!Types.ObjectId.isValid(profileId)) {
    throw ApiError.badRequest("Invalid carrier id");
  }
  const profile = await CarrierProfile.findById(profileId).exec();
  if (!profile) {
    throw ApiError.notFound("Carrier not found");
  }

  const user = await User.findById(profile.userId).exec();
  if (!user || user.role !== UserRole.CARRIER) {
    throw ApiError.notFound("Carrier not found");
  }

  if (input.email) {
    const nextEmail = input.email.trim().toLowerCase();
    const clash = await User.findOne({ email: nextEmail, _id: { $ne: user._id } });
    if (clash) {
      throw ApiError.conflict("Email already in use");
    }
    user.email = nextEmail;
    profile.email = nextEmail;
  }
  if (input.password) {
    user.passwordHash = await hashPassword(input.password);
  }
  if (typeof input.isActive === "boolean") {
    user.isActive = input.isActive;
  }

  const assign = <K extends keyof UpdateCarrierInput>(key: K) => {
    const v = input[key];
    if (v !== undefined) {
      (profile as unknown as Record<string, unknown>)[key as string] = v;
    }
  };
  assign("companyName");
  assign("contactName");
  assign("phone");
  assign("dotNumber");
  assign("mcNumber");
  assign("insuranceProvider");
  assign("insurancePolicyNumber");
  assign("insuranceExpiryDate");
  assign("addressLine1");
  assign("addressLine2");
  assign("city");
  assign("stateOrRegion");
  assign("postalCode");
  assign("country");
  assign("notes");
  if (input.baseLocation !== undefined) {
    profile.baseLocation = input.baseLocation
      ? { type: "Point", coordinates: [input.baseLocation.lng, input.baseLocation.lat] }
      : null;
  } else {
    const addressChanged = Boolean(
      input.addressLine1 !== undefined ||
        input.addressLine2 !== undefined ||
        input.city !== undefined ||
        input.stateOrRegion !== undefined ||
        input.postalCode !== undefined ||
        input.country !== undefined
    );
    if (addressChanged && !profile.baseLocation) {
      const fallbackBase = await geocodeBusinessAddress({
        addressLine1: profile.addressLine1,
        addressLine2: profile.addressLine2,
        city: profile.city,
        stateOrRegion: profile.stateOrRegion,
        postalCode: profile.postalCode,
        country: profile.country,
      });
      if (fallbackBase) {
        profile.baseLocation = { type: "Point", coordinates: [fallbackBase.lng, fallbackBase.lat] };
      }
    }
  }

  await user.save();
  await profile.save();

  return getCarrierById(profileId);
}

export async function deleteCarrier(profileId: string): Promise<void> {
  if (!Types.ObjectId.isValid(profileId)) {
    throw ApiError.badRequest("Invalid carrier id");
  }
  const profile = await CarrierProfile.findById(profileId).exec();
  if (!profile) {
    throw ApiError.notFound("Carrier not found");
  }
  const userId = profile.userId as Types.ObjectId;
  const carrierProfileId = profile._id as Types.ObjectId;

  await Truck.deleteMany({ carrierProfileId });
  await Quote.deleteMany({ carrierProfileId });
  await Shipment.deleteMany({ carrierProfileId });
  await CarrierProfile.deleteOne({ _id: profile._id });
  await User.deleteOne({ _id: userId });
}
