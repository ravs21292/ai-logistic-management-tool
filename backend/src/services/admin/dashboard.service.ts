import { CustomerProfile } from "../../models/CustomerProfile.js";
import { CarrierProfile } from "../../models/CarrierProfile.js";
import { Quote } from "../../models/Quote.js";
import { Shipment } from "../../models/Shipment.js";
import { QuoteStatus } from "../../models/Quote.js";
import { ShipmentStatus } from "../../models/Shipment.js";
import { Invoice, InvoicePaymentStatus } from "../../models/Invoice.js";
import { QuoteChatMessage } from "../../models/QuoteChatMessage.js";
const LOST_LEAD_STATUSES = [QuoteStatus.REJECTED, QuoteStatus.EXPIRED, QuoteStatus.CANCELLED] as const;

export type TrendPeriod = "week" | "month" | "year";

export type SignupGranularity = "day" | "week" | "month" | "year";

function utcDayStart(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function utcMondayOf(d: Date): Date {
  const x = utcDayStart(d);
  const dow = x.getUTCDay();
  const offset = (dow + 6) % 7;
  x.setUTCDate(x.getUTCDate() - offset);
  return x;
}

function buildSignupBucketKeys(granularity: SignupGranularity): { start: Date; keys: string[] } {
  const now = new Date();
  const today = utcDayStart(now);

  if (granularity === "day") {
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - 29);
    const keys: string[] = [];
    const cur = new Date(start);
    while (cur <= today) {
      keys.push(cur.toISOString());
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return { start, keys };
  }

  if (granularity === "week") {
    const thisMon = utcMondayOf(now);
    const keys: string[] = [];
    for (let i = 0; i < 12; i++) {
      const dt = new Date(thisMon);
      dt.setUTCDate(dt.getUTCDate() - 7 * (11 - i));
      keys.push(dt.toISOString());
    }
    const start = new Date(keys[0]!);
    return { start, keys };
  }

  if (granularity === "month") {
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    const keys: string[] = [];
    for (let i = 0; i < 12; i++) {
      keys.push(new Date(Date.UTC(y, m - 11 + i, 1)).toISOString());
    }
    return { start: new Date(keys[0]!), keys };
  }

  const y = now.getUTCFullYear();
  const keys: string[] = [];
  for (let i = 0; i < 5; i++) {
    keys.push(new Date(Date.UTC(y - 4 + i, 0, 1)).toISOString());
  }
  return { start: new Date(keys[0]!), keys };
}

function formatSignupLabel(granularity: SignupGranularity, bucketIso: string): string {
  const d = new Date(bucketIso);
  if (granularity === "day") {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  }
  if (granularity === "week") {
    return `Week of ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
  }
  if (granularity === "month") {
    return d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  }
  return String(d.getUTCFullYear());
}

async function aggregateSignupByTrunc(
  model: typeof CustomerProfile | typeof CarrierProfile,
  start: Date,
  unit: "day" | "week" | "month" | "year"
): Promise<Map<string, number>> {
  const dateTrunc: Record<string, unknown> = { date: "$createdAt", unit, timezone: "UTC" };
  if (unit === "week") {
    dateTrunc.startOfWeek = "monday";
  }
  const rows = await model
    .aggregate<{ _id: Date; count: number }>([
      { $match: { createdAt: { $gte: start } } },
      {
        $group: {
          _id: { $dateTrunc: dateTrunc },
          count: { $sum: 1 },
        },
      },
    ])
    .exec();
  const map = new Map<string, number>();
  for (const row of rows) {
    map.set(new Date(row._id).toISOString(), row.count);
  }
  return map;
}

export async function getPortalSignupTrend(granularity: SignupGranularity) {
  const { start, keys } = buildSignupBucketKeys(granularity);
  const unit = granularity;

  const [shipMap, carMap] = await Promise.all([
    aggregateSignupByTrunc(CustomerProfile, start, unit),
    aggregateSignupByTrunc(CarrierProfile, start, unit),
  ]);

  const series = keys.map((key) => ({
    label: formatSignupLabel(granularity, key),
    shippersJoined: shipMap.get(key) ?? 0,
    carriersJoined: carMap.get(key) ?? 0,
  }));

  return {
    granularity,
    startDate: start.toISOString(),
    endDate: new Date().toISOString(),
    series,
  };
}

/**
 * First UTC calendar day included in the trend (inclusive), aligned with Mongo
 * `$year` / `$month` / `$dayOfMonth` defaulting to UTC on BSON dates.
 */
function startDateForPeriod(period: TrendPeriod): Date {
  const todayUtc = utcDayStart(new Date());
  const start = new Date(todayUtc);
  if (period === "week") {
    start.setUTCDate(start.getUTCDate() - 6);
  } else if (period === "month") {
    start.setUTCDate(start.getUTCDate() - 29);
  } else {
    start.setUTCDate(start.getUTCDate() - 364);
  }
  return start;
}

/** Start of the next UTC day after `utcDay` (exclusive upper bound for `receivedAt`). */
function utcNextDayStart(utcDay: Date): Date {
  const next = new Date(utcDay);
  next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

function formatDayKeyUTC(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export async function getAdminSummary() {
  const [totalCustomers, totalCarriers, revenueAgg, completedCount, inProgressCount] = await Promise.all([
    CustomerProfile.countDocuments(),
    CarrierProfile.countDocuments(),
    Invoice.aggregate<{ _id: null; total: number }>([
      { $match: { paymentStatus: InvoicePaymentStatus.PAID } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    Shipment.countDocuments({ status: ShipmentStatus.COMPLETED }),
    Shipment.countDocuments({
      status: {
        $in: [ShipmentStatus.PENDING, ShipmentStatus.IN_PROGRESS, ShipmentStatus.DELIVERED],
      },
    }),
  ]);

  const totalRevenue = revenueAgg[0]?.total ?? 0;

  return {
    totalCustomers,
    totalCarriers,
    totalRevenue,
    completedShipments: completedCount,
    inProgressShipments: inProgressCount,
  };
}

export async function getQuoteReceiveTrend(period: TrendPeriod) {
  const start = startDateForPeriod(period);
  const todayUtc = utcDayStart(new Date());
  const rangeEndExclusive = utcNextDayStart(todayUtc);
  const receivedInRange = { receivedAt: { $gte: start, $lt: rangeEndExclusive } };

  const [rows, quotesInPeriod] = await Promise.all([
    Quote.aggregate<{ _id: { y: number; m: number; d: number }; count: number }>([
      { $match: receivedInRange },
      {
        $group: {
          _id: {
            y: { $year: { date: "$receivedAt", timezone: "UTC" } },
            m: { $month: { date: "$receivedAt", timezone: "UTC" } },
            d: { $dayOfMonth: { date: "$receivedAt", timezone: "UTC" } },
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { "_id.y": 1, "_id.m": 1, "_id.d": 1 } },
    ]),
    Quote.countDocuments(receivedInRange),
  ]);

  const countsByDay = new Map<string, number>();
  for (const row of rows) {
    const dt = new Date(Date.UTC(row._id.y, row._id.m - 1, row._id.d));
    const key = formatDayKeyUTC(dt);
    countsByDay.set(key, row.count);
  }

  const series: { date: string; quotesReceived: number }[] = [];
  const cursor = new Date(start);
  while (cursor <= todayUtc) {
    const key = formatDayKeyUTC(cursor);
    series.push({ date: key, quotesReceived: countsByDay.get(key) ?? 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return {
    period,
    startDate: start.toISOString(),
    endDate: new Date().toISOString(),
    /** Count of quotes whose `receivedAt` falls in the chart range (matches sum of `series[].quotesReceived`). */
    quotesInPeriod,
    series,
  };
}

export async function getShipmentOutcomePie() {
  const [completedShipments, lostLeads] = await Promise.all([
    Shipment.countDocuments({ status: ShipmentStatus.COMPLETED }),
    Quote.countDocuments({ status: { $in: [...LOST_LEAD_STATUSES] } }),
  ]);

  return {
    completedShipments,
    lostLeads,
    segments: [
      { label: "completed_shipments", value: completedShipments },
      { label: "lost_leads", value: lostLeads },
    ],
  };
}

export async function getAdminOpsStats() {
  const communicationEligibleStatuses = [QuoteStatus.SUBMITTED, QuoteStatus.QUOTED, QuoteStatus.ACCEPTED];
  const onWayStatuses = [ShipmentStatus.IN_PROGRESS];

  const [quotesCreated, approvedForShipment, quotesCompleted, chatQuoteRows, onWayRows] = await Promise.all([
    Quote.countDocuments(),
    Quote.countDocuments({ status: QuoteStatus.ACCEPTED }),
    Quote.countDocuments({ status: QuoteStatus.COMPLETED }),
    QuoteChatMessage.aggregate<{ _id: unknown }>([
      { $group: { _id: "$quoteId" } },
      {
        $lookup: {
          from: "quotes",
          localField: "_id",
          foreignField: "_id",
          as: "quote",
        },
      },
      { $unwind: "$quote" },
      { $match: { "quote.status": { $in: communicationEligibleStatuses } } },
    ]).exec(),
    Shipment.aggregate<{ _id: unknown }>([
      { $match: { status: { $in: onWayStatuses } } },
      { $group: { _id: "$quoteId" } },
      { $match: { _id: { $ne: null } } },
    ]).exec(),
  ]);

  return {
    quotesCreated,
    quotesInCommunication: chatQuoteRows.length,
    quotesApprovedForShipment: approvedForShipment,
    quotesShipmentOnWay: onWayRows.length,
    quotesCompleted,
  };
}
