import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { Quote, QuoteStatus } from "../../models/Quote.js";
import { quoteEditWindowEndsAt } from "../../utils/quoteWindow.js";
import { Shipment, ShipmentStatus } from "../../models/Shipment.js";
import { CustomerProfile } from "../../models/CustomerProfile.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { ApiError } from "../../utils/ApiError.js";
import { allActiveCarrierProfileIdsForBroadcast } from "../customerPortal/carrierMatch.service.js";
import type { z } from "zod";
import type { createQuoteBodySchema, createShipmentBodySchema } from "../../validators/adminSchemas.js";

type CreateQuoteInput = z.infer<typeof createQuoteBodySchema>;
type CreateShipmentInput = z.infer<typeof createShipmentBodySchema>;

async function uniqueShipmentReference(): Promise<string> {
  for (let i = 0; i < 8; i += 1) {
    const code = `SH-${randomBytes(5).toString("hex").toUpperCase()}`;
    const exists = await Shipment.exists({ referenceCode: code });
    if (!exists) {
      return code;
    }
  }
  throw ApiError.internal("Could not allocate unique shipment reference");
}

export async function createQuoteRecord(input: CreateQuoteInput) {
  const customerProfileId = new Types.ObjectId(input.customerProfileId);
  const customer = await CustomerProfile.exists({ _id: customerProfileId });
  if (!customer) {
    throw ApiError.notFound("Customer profile not found");
  }

  let carrierProfileId: Types.ObjectId | undefined;
  if (input.carrierProfileId) {
    carrierProfileId = new Types.ObjectId(input.carrierProfileId);
    const carrier = await CarrierProfile.exists({ _id: carrierProfileId });
    if (!carrier) {
      throw ApiError.notFound("Carrier profile not found");
    }
  }

  const receivedAt = input.receivedAt ?? new Date();
  const st = input.status ?? QuoteStatus.SUBMITTED;
  const notifiedCarrierProfileIds =
    st === QuoteStatus.SUBMITTED ? await allActiveCarrierProfileIdsForBroadcast() : undefined;

  const doc = await Quote.create({
    customerProfileId,
    carrierProfileId,
    ...(input.pickup && input.delivery
      ? {
          pickupGeo: { lat: input.pickup.lat, lng: input.pickup.lng },
          deliveryGeo: { lat: input.delivery.lat, lng: input.delivery.lng },
        }
      : {}),
    ...(input.pickupAt ? { pickupAt: input.pickupAt } : {}),
    ...(input.deliveryAt ? { deliveryAt: input.deliveryAt } : {}),
    ...(input.pickupArea !== undefined ? { pickupArea: input.pickupArea.trim() } : {}),
    ...(input.deliveryArea !== undefined ? { deliveryArea: input.deliveryArea.trim() } : {}),
    originSummary: input.originSummary.trim(),
    destinationSummary: input.destinationSummary.trim(),
    cargoDescription: input.cargoDescription,
    amount: input.amount,
    currency: input.currency.toUpperCase(),
    status: st,
    receivedAt,
    customerSelfEditUsed: false,
    customerEditWindowEndsAt: quoteEditWindowEndsAt(receivedAt),
    ...(st === QuoteStatus.SUBMITTED ? { notifiedCarrierProfileIds: notifiedCarrierProfileIds ?? [] } : {}),
  });

  return {
    id: String(doc._id),
    customerProfileId: String(doc.customerProfileId),
    carrierProfileId: doc.carrierProfileId ? String(doc.carrierProfileId) : null,
    status: doc.status,
    amount: doc.amount,
    currency: doc.currency,
    receivedAt: doc.receivedAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function createShipmentRecord(input: CreateShipmentInput) {
  const customerProfileId = new Types.ObjectId(input.customerProfileId);
  const carrierProfileId = new Types.ObjectId(input.carrierProfileId);

  const [c, ca] = await Promise.all([
    CustomerProfile.exists({ _id: customerProfileId }),
    CarrierProfile.exists({ _id: carrierProfileId }),
  ]);
  if (!c) {
    throw ApiError.notFound("Customer profile not found");
  }
  if (!ca) {
    throw ApiError.notFound("Carrier profile not found");
  }

  let quoteId: Types.ObjectId | undefined;
  if (input.quoteId) {
    quoteId = new Types.ObjectId(input.quoteId);
    const q = await Quote.findById(quoteId).exec();
    if (!q) {
      throw ApiError.notFound("Quote not found");
    }
    if (String(q.customerProfileId) !== String(customerProfileId)) {
      throw ApiError.badRequest("Quote does not belong to the specified customer");
    }
  }

  const referenceCode = input.referenceCode?.trim().toUpperCase() ?? (await uniqueShipmentReference());
  const existsRef = await Shipment.exists({ referenceCode });
  if (existsRef) {
    throw ApiError.conflict("Shipment reference code already exists");
  }

  const doc = await Shipment.create({
    quoteId,
    customerProfileId,
    carrierProfileId,
    referenceCode,
    status: input.status ?? ShipmentStatus.PENDING,
    revenue: input.revenue,
    currency: input.currency.toUpperCase(),
    startedAt: input.startedAt,
    completedAt: input.completedAt,
  });

  return {
    id: String(doc._id),
    referenceCode: doc.referenceCode,
    status: doc.status,
    revenue: doc.revenue,
    currency: doc.currency,
    customerProfileId: String(doc.customerProfileId),
    carrierProfileId: String(doc.carrierProfileId),
    quoteId: doc.quoteId ? String(doc.quoteId) : null,
    startedAt: doc.startedAt?.toISOString() ?? null,
    completedAt: doc.completedAt?.toISOString() ?? null,
    createdAt: doc.createdAt.toISOString(),
  };
}
