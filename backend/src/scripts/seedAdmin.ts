import { z } from "zod";
import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { CarrierProfile } from "../models/CarrierProfile.js";
import { CustomerProfile } from "../models/CustomerProfile.js";
import { User } from "../models/User.js";
import { ensureAdminExistsForSeed } from "../services/auth.service.js";
import { UserRole, type UserRoleType } from "../types/roles.js";
import { hashPassword } from "../utils/password.js";

const blankToUndefined = (value: unknown) => {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text === "" ? undefined : text;
};

const seedSchema = z.object({
  SEED_ADMIN_EMAIL: z.string().email(),
  SEED_ADMIN_PASSWORD: z.string().min(12),
  SEED_SHIPPER_EMAIL: z.preprocess(blankToUndefined, z.string().email().optional()),
  SEED_CARRIER_EMAIL: z.preprocess(blankToUndefined, z.string().email().optional()),
  SEED_SHIPPER_PASSWORD: z.preprocess(blankToUndefined, z.string().min(12).optional()),
  SEED_CARRIER_PASSWORD: z.preprocess(blankToUndefined, z.string().min(12).optional()),
});

const DEFAULT_SHIPPER_EMAIL = "shipper@example.com";
const DEFAULT_CARRIER_EMAIL = "carrier@example.com";

async function ensurePortalUser(input: {
  email: string;
  password: string;
  role: typeof UserRole.CUSTOMER | typeof UserRole.CARRIER;
  adminId: string;
}): Promise<"created" | "skipped"> {
  const email = input.email.trim().toLowerCase();
  const existing = await User.findOne({ email });
  if (existing) return "skipped";

  const passwordHash = await hashPassword(input.password);
  const user = await User.create({
    email,
    passwordHash,
    role: input.role,
    isActive: true,
  });

  const profile = {
    userId: user._id,
    contactName: input.role === UserRole.CUSTOMER ? "Demo Shipper" : "Demo Carrier",
    companyName: input.role === UserRole.CUSTOMER ? "Demo Shipper Co" : "Demo Carrier Co",
    phone: input.role === UserRole.CUSTOMER ? "905-555-0101" : "905-555-0102",
    email,
    addressLine1: input.role === UserRole.CUSTOMER ? "100 Main Street" : "200 Queen Street",
    city: "Brampton",
    stateOrRegion: "Ontario",
    postalCode: "L6V 1A1",
    country: "Canada",
    createdByAdminId: input.adminId,
  };

  try {
    if (input.role === UserRole.CUSTOMER) {
      await CustomerProfile.create(profile);
    } else {
      await CarrierProfile.create(profile);
    }
  } catch (err) {
    await User.deleteOne({ _id: user._id });
    throw err;
  }

  return "created";
}

function labelFor(role: UserRoleType): string {
  return role === UserRole.CUSTOMER ? "shipper" : "carrier";
}

async function run(): Promise<void> {
  const parsed = seedSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid seed environment: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
  }
  const {
    SEED_ADMIN_EMAIL,
    SEED_ADMIN_PASSWORD,
    SEED_SHIPPER_EMAIL,
    SEED_CARRIER_EMAIL,
    SEED_SHIPPER_PASSWORD,
    SEED_CARRIER_PASSWORD,
  } = parsed.data;

  await connectDatabase();
  await ensureAdminExistsForSeed(SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD);

  const admin = await User.findOne({ email: SEED_ADMIN_EMAIL.trim().toLowerCase() });
  if (!admin) {
    throw new Error("Admin user is missing after seed.");
  }

  const shipperEmail = SEED_SHIPPER_EMAIL ?? DEFAULT_SHIPPER_EMAIL;
  const carrierEmail = SEED_CARRIER_EMAIL ?? DEFAULT_CARRIER_EMAIL;
  const shipperPassword = SEED_SHIPPER_PASSWORD ?? SEED_ADMIN_PASSWORD;
  const carrierPassword = SEED_CARRIER_PASSWORD ?? SEED_ADMIN_PASSWORD;

  const shipperResult = await ensurePortalUser({
    email: shipperEmail,
    password: shipperPassword,
    role: UserRole.CUSTOMER,
    adminId: String(admin._id),
  });
  const carrierResult = await ensurePortalUser({
    email: carrierEmail,
    password: carrierPassword,
    role: UserRole.CARRIER,
    adminId: String(admin._id),
  });

  // eslint-disable-next-line no-console
  console.log(
    `Seed complete (admin created if missing; ${labelFor(UserRole.CUSTOMER)} ${shipperEmail} ${shipperResult}; ${labelFor(UserRole.CARRIER)} ${carrierEmail} ${carrierResult}).`
  );
}

run()
  .then(() => disconnectDatabase())
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err);
    process.exit(1);
  });
