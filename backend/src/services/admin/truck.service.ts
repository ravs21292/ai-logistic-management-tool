import { Types } from "mongoose";
import { Truck } from "../../models/Truck.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { ApiError } from "../../utils/ApiError.js";
import { TruckStatus } from "../../models/Truck.js";
import type { z } from "zod";
import type { createTruckBodySchema, updateTruckBodySchema } from "../../validators/adminSchemas.js";

type CreateTruckInput = z.infer<typeof createTruckBodySchema>;
type UpdateTruckInput = z.infer<typeof updateTruckBodySchema>;

function serializeTruck(doc: {
  _id: Types.ObjectId;
  carrierProfileId: Types.ObjectId;
  vin: string;
  licensePlate: string;
  truckType: string;
  capacityWeightKg: number;
  yearManufactured: number;
  status: string;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: String(doc._id),
    carrierProfileId: String(doc.carrierProfileId),
    vin: doc.vin,
    licensePlate: doc.licensePlate,
    truckType: doc.truckType,
    capacityWeightKg: doc.capacityWeightKg,
    yearManufactured: doc.yearManufactured,
    status: doc.status,
    notes: doc.notes,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

async function assertCarrierExists(carrierProfileId: string): Promise<Types.ObjectId> {
  if (!Types.ObjectId.isValid(carrierProfileId)) {
    throw ApiError.badRequest("Invalid carrier id");
  }
  const oid = new Types.ObjectId(carrierProfileId);
  const exists = await CarrierProfile.exists({ _id: oid });
  if (!exists) {
    throw ApiError.notFound("Carrier not found");
  }
  return oid;
}

export async function createTruckForCarrier(carrierProfileId: string, input: CreateTruckInput) {
  const carrierOid = await assertCarrierExists(carrierProfileId);
  const vin = input.vin.trim().toUpperCase();
  const licensePlate = input.licensePlate.trim().toUpperCase();
  const truck = await Truck.create({
    carrierProfileId: carrierOid,
    vin,
    licensePlate,
    truckType: input.truckType.trim(),
    capacityWeightKg: input.capacityWeightKg,
    yearManufactured: input.yearManufactured,
    status: input.status ?? TruckStatus.ACTIVE,
    notes: input.notes?.trim(),
  });
  return serializeTruck(truck);
}

export async function listTrucksForCarrier(carrierProfileId: string) {
  await assertCarrierExists(carrierProfileId);
  const rows = await Truck.find({ carrierProfileId: new Types.ObjectId(carrierProfileId) })
    .sort({ createdAt: -1 })
    .lean()
    .exec();
  return rows.map((row) =>
    serializeTruck({
      _id: row._id as Types.ObjectId,
      carrierProfileId: row.carrierProfileId as Types.ObjectId,
      vin: row.vin,
      licensePlate: row.licensePlate,
      truckType: row.truckType,
      capacityWeightKg: row.capacityWeightKg,
      yearManufactured: row.yearManufactured,
      status: row.status,
      notes: row.notes,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })
  );
}

export async function updateTruck(carrierProfileId: string, truckId: string, input: UpdateTruckInput) {
  await assertCarrierExists(carrierProfileId);
  if (!Types.ObjectId.isValid(truckId)) {
    throw ApiError.badRequest("Invalid truck id");
  }
  const truck = await Truck.findOne({
    _id: new Types.ObjectId(truckId),
    carrierProfileId: new Types.ObjectId(carrierProfileId),
  }).exec();
  if (!truck) {
    throw ApiError.notFound("Truck not found");
  }

  if (input.vin !== undefined) truck.vin = input.vin.trim().toUpperCase();
  if (input.licensePlate !== undefined) truck.licensePlate = input.licensePlate.trim().toUpperCase();
  if (input.truckType !== undefined) truck.truckType = input.truckType.trim();
  if (input.capacityWeightKg !== undefined) truck.capacityWeightKg = input.capacityWeightKg;
  if (input.yearManufactured !== undefined) truck.yearManufactured = input.yearManufactured;
  if (input.status !== undefined) truck.status = input.status;
  if (input.notes !== undefined) truck.notes = input.notes?.trim();

  await truck.save();
  return serializeTruck(truck);
}

export async function deleteTruck(carrierProfileId: string, truckId: string): Promise<void> {
  await assertCarrierExists(carrierProfileId);
  if (!Types.ObjectId.isValid(truckId)) {
    throw ApiError.badRequest("Invalid truck id");
  }
  const res = await Truck.deleteOne({
    _id: new Types.ObjectId(truckId),
    carrierProfileId: new Types.ObjectId(carrierProfileId),
  });
  if (res.deletedCount === 0) {
    throw ApiError.notFound("Truck not found");
  }
}
