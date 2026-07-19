import { Types } from "mongoose";
import { User } from "../../models/User.js";
import { CustomerProfile } from "../../models/CustomerProfile.js";
import { Quote } from "../../models/Quote.js";
import { Shipment } from "../../models/Shipment.js";
import { QuoteDeleteRequest } from "../../models/QuoteDeleteRequest.js";
import { QuoteEditRequest } from "../../models/QuoteEditRequest.js";
import * as notificationService from "../notifications/notification.service.js";
import * as profileRatingAggregates from "./profileRatingAggregates.js";
import { ApiError } from "../../utils/ApiError.js";
import { hashPassword } from "../../utils/password.js";
import { UserRole } from "../../types/roles.js";
import type { z } from "zod";
import type { createCustomerBodySchema, updateCustomerBodySchema } from "../../validators/adminSchemas.js";

type CreateCustomerInput = z.infer<typeof createCustomerBodySchema>;
type UpdateCustomerInput = z.infer<typeof updateCustomerBodySchema>;

function toPublicCustomer(
  user: { _id: Types.ObjectId; email: string; isActive: boolean; role: string },
  profile: {
    _id: Types.ObjectId;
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
    addressLine1: profile.addressLine1,
    addressLine2: profile.addressLine2,
    city: profile.city,
    stateOrRegion: profile.stateOrRegion,
    postalCode: profile.postalCode,
    country: profile.country,
    taxId: profile.taxId,
    notes: profile.notes,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export async function createCustomer(adminUserId: string, input: CreateCustomerInput) {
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
    role: UserRole.CUSTOMER,
    isActive: true,
  });

  try {
    const profile = await CustomerProfile.create({
      userId: user._id,
      companyName: input.companyName,
      contactName: input.contactName,
      phone: input.phone,
      email,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      city: input.city,
      stateOrRegion: input.stateOrRegion,
      postalCode: input.postalCode,
      country: input.country,
      taxId: input.taxId,
      notes: input.notes,
      createdByAdminId: adminObjectId,
    });
    return { ...toPublicCustomer(user, profile), ratingAverage: null, ratingCount: null };
  } catch (err) {
    await User.deleteOne({ _id: user._id });
    throw err;
  }
}

export async function listCustomers(page: number, limit: number, search?: string) {
  const skip = (page - 1) * limit;
  const filter: Record<string, unknown> = {};
  if (search && search.length > 0) {
    const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [
      { companyName: rx },
      { contactName: rx },
      { email: rx },
    ];
  }

  const [rows, total] = await Promise.all([
    CustomerProfile.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate<{ _id: Types.ObjectId; email: string; isActive: boolean; role: string }>("userId", "email isActive role")
      .lean()
      .exec(),
    CustomerProfile.countDocuments(filter),
  ]);

  const profileIds = rows.map((row) => row._id as Types.ObjectId);
  const ratingMap = await profileRatingAggregates.aggregateShipperRatingsByCustomerIds(profileIds);

  const items = rows.map((row) => {
    const u = row.userId as unknown as {
      _id: Types.ObjectId;
      email: string;
      isActive: boolean;
      role: string;
    };
    const base = toPublicCustomer(u, {
      _id: row._id as Types.ObjectId,
      companyName: row.companyName,
      contactName: row.contactName,
      phone: row.phone,
      email: row.email,
      addressLine1: row.addressLine1,
      addressLine2: row.addressLine2,
      city: row.city,
      stateOrRegion: row.stateOrRegion,
      postalCode: row.postalCode,
      country: row.country,
      taxId: row.taxId,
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

export async function getCustomerById(profileId: string) {
  if (!Types.ObjectId.isValid(profileId)) {
    throw ApiError.badRequest("Invalid customer id");
  }
  const profile = await CustomerProfile.findById(profileId)
    .populate<{ _id: Types.ObjectId; email: string; isActive: boolean; role: string }>("userId", "email isActive role")
    .exec();
  if (!profile) {
    throw ApiError.notFound("Customer not found");
  }
  const u = profile.userId as unknown as {
    _id: Types.ObjectId;
    email: string;
    isActive: boolean;
    role: string;
  };
  const base = toPublicCustomer(u, profile);
  const ratingMap = await profileRatingAggregates.aggregateShipperRatingsByCustomerIds([
    profile._id as Types.ObjectId,
  ]);
  const r = ratingMap.get(profileId);
  return {
    ...base,
    ratingAverage: r ? r.average : null,
    ratingCount: r ? r.count : null,
  };
}

export async function updateCustomer(profileId: string, input: UpdateCustomerInput) {
  if (!Types.ObjectId.isValid(profileId)) {
    throw ApiError.badRequest("Invalid customer id");
  }
  const profile = await CustomerProfile.findById(profileId).exec();
  if (!profile) {
    throw ApiError.notFound("Customer not found");
  }

  const user = await User.findById(profile.userId).exec();
  if (!user || user.role !== UserRole.CUSTOMER) {
    throw ApiError.notFound("Customer not found");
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

  if (input.companyName !== undefined) profile.companyName = input.companyName;
  if (input.contactName !== undefined) profile.contactName = input.contactName;
  if (input.phone !== undefined) profile.phone = input.phone;
  if (input.addressLine1 !== undefined) profile.addressLine1 = input.addressLine1;
  if (input.addressLine2 !== undefined) profile.addressLine2 = input.addressLine2;
  if (input.city !== undefined) profile.city = input.city;
  if (input.stateOrRegion !== undefined) profile.stateOrRegion = input.stateOrRegion;
  if (input.postalCode !== undefined) profile.postalCode = input.postalCode;
  if (input.country !== undefined) profile.country = input.country;
  if (input.taxId !== undefined) profile.taxId = input.taxId;
  if (input.notes !== undefined) profile.notes = input.notes;

  await user.save();
  await profile.save();

  return getCustomerById(profileId);
}

export async function deleteCustomer(profileId: string): Promise<void> {
  if (!Types.ObjectId.isValid(profileId)) {
    throw ApiError.badRequest("Invalid customer id");
  }
  const profile = await CustomerProfile.findById(profileId).exec();
  if (!profile) {
    throw ApiError.notFound("Customer not found");
  }
  const userId = profile.userId as Types.ObjectId;

  const quoteDocs = await Quote.find({ customerProfileId: profile._id }).select("_id").lean();
  const quoteIds = quoteDocs.map((q) => q._id as Types.ObjectId);
  await notificationService.removeNotificationsForCustomerData(userId, quoteIds);

  await QuoteDeleteRequest.deleteMany({ customerProfileId: profile._id });
  await QuoteEditRequest.deleteMany({ customerProfileId: profile._id });
  await Quote.deleteMany({ customerProfileId: profile._id });
  await Shipment.deleteMany({ customerProfileId: profile._id });
  await CustomerProfile.deleteOne({ _id: profile._id });
  await User.deleteOne({ _id: userId });
}
