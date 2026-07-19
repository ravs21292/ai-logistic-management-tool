import PDFDocument from "pdfkit";
import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { ApiError } from "../utils/ApiError.js";
import { Invoice, InvoiceEventType, InvoicePaymentStatus, type IInvoice } from "../models/Invoice.js";
import { Quote } from "../models/Quote.js";
import { Shipment } from "../models/Shipment.js";
import { CustomerProfile } from "../models/CustomerProfile.js";
import { CarrierProfile } from "../models/CarrierProfile.js";
import { QuoteDealRequest, QuoteDealRequestStatus } from "../models/QuoteDealRequest.js";

function ensureId(id: string, name: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest(`Invalid ${name}`);
  }
  return new Types.ObjectId(id);
}

function formatCurrency(amount: number, currency: string): string {
  return `${Number.isFinite(amount) ? amount.toFixed(2) : "0.00"} ${currency.toUpperCase()}`;
}

async function allocateInvoiceNumber(): Promise<string> {
  for (let i = 0; i < 10; i += 1) {
    const code = `INV-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
    const exists = await Invoice.exists({ invoiceNumber: code });
    if (!exists) {
      return code;
    }
  }
  throw ApiError.internal("Could not allocate invoice number");
}

function serializeInvoice(row: IInvoice) {
  return {
    id: String(row._id),
    invoiceNumber: row.invoiceNumber,
    quoteId: String(row.quoteId),
    shipmentId: String(row.shipmentId),
    dealRequestId: row.dealRequestId ? String(row.dealRequestId) : null,
    paymentStatus: row.paymentStatus,
    issuedForEvent: row.issuedForEvent,
    amount: row.amount,
    currency: row.currency,
    issuedAt: row.issuedAt.toISOString(),
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    supersedesInvoiceId: row.supersedesInvoiceId ? String(row.supersedesInvoiceId) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function createPendingInvoiceOnDealApproval(input: {
  quoteId: Types.ObjectId;
  shipmentId: Types.ObjectId;
  dealRequestId: Types.ObjectId;
  customerProfileId: Types.ObjectId;
  carrierProfileId: Types.ObjectId;
  amount: number;
  currency: string;
}): Promise<void> {
  const existing = await Invoice.findOne({
    quoteId: input.quoteId,
    paymentStatus: InvoicePaymentStatus.PENDING,
  })
    .select("_id")
    .lean()
    .exec();
  if (existing) {
    return;
  }
  await Invoice.create({
    invoiceNumber: await allocateInvoiceNumber(),
    quoteId: input.quoteId,
    shipmentId: input.shipmentId,
    dealRequestId: input.dealRequestId,
    customerProfileId: input.customerProfileId,
    carrierProfileId: input.carrierProfileId,
    paymentStatus: InvoicePaymentStatus.PENDING,
    issuedForEvent: InvoiceEventType.DEAL_APPROVED,
    amount: input.amount,
    currency: input.currency.toUpperCase(),
    issuedAt: new Date(),
  });
}

export async function createPaidInvoiceOnShipmentComplete(input: {
  quoteId: Types.ObjectId;
  shipmentId: Types.ObjectId;
  customerProfileId: Types.ObjectId;
  carrierProfileId: Types.ObjectId;
  amount: number;
  currency: string;
}): Promise<void> {
  const existingPaid = await Invoice.findOne({
    quoteId: input.quoteId,
    paymentStatus: InvoicePaymentStatus.PAID,
  })
    .select("_id")
    .lean()
    .exec();
  if (existingPaid) {
    return;
  }
  const pending = await Invoice.findOne({
    quoteId: input.quoteId,
    paymentStatus: InvoicePaymentStatus.PENDING,
  })
    .select("_id dealRequestId")
    .lean()
    .exec();
  await Invoice.create({
    invoiceNumber: await allocateInvoiceNumber(),
    quoteId: input.quoteId,
    shipmentId: input.shipmentId,
    dealRequestId: pending?.dealRequestId ?? null,
    customerProfileId: input.customerProfileId,
    carrierProfileId: input.carrierProfileId,
    paymentStatus: InvoicePaymentStatus.PAID,
    issuedForEvent: InvoiceEventType.SHIPMENT_COMPLETED,
    amount: input.amount,
    currency: input.currency.toUpperCase(),
    issuedAt: new Date(),
    paidAt: new Date(),
    supersedesInvoiceId: pending?._id ?? null,
  });
  // Keep only final paid invoice retained after completion.
  await Invoice.deleteMany({
    quoteId: input.quoteId,
    paymentStatus: InvoicePaymentStatus.PENDING,
  }).exec();
}

async function listInvoicesForQuote(quoteId: Types.ObjectId) {
  const hasPaid = await Invoice.exists({
    quoteId,
    paymentStatus: InvoicePaymentStatus.PAID,
  });
  if (hasPaid) {
    // Backfill cleanup for legacy rows where pending invoice still exists.
    await Invoice.deleteMany({
      quoteId,
      paymentStatus: InvoicePaymentStatus.PENDING,
    }).exec();
  }
  const rows = await Invoice.find({
    quoteId,
    ...(hasPaid ? { paymentStatus: InvoicePaymentStatus.PAID } : {}),
  })
    .sort({ issuedAt: -1 })
    .exec();
  return rows.map(serializeInvoice);
}

export async function listInvoicesForCustomerQuote(customerProfileId: string, quoteId: string) {
  const qid = ensureId(quoteId, "quote id");
  const quote = await Quote.findById(qid).select("customerProfileId").lean().exec();
  if (!quote || String(quote.customerProfileId) !== customerProfileId) {
    throw ApiError.notFound("Quote not found");
  }
  return listInvoicesForQuote(qid);
}

export async function listInvoicesForCarrierQuote(carrierProfileId: string, quoteId: string) {
  const qid = ensureId(quoteId, "quote id");
  const quote = await Quote.findById(qid).select("carrierProfileId").lean().exec();
  if (!quote || !quote.carrierProfileId || String(quote.carrierProfileId) !== carrierProfileId) {
    throw ApiError.notFound("Quote not found");
  }
  return listInvoicesForQuote(qid);
}

export async function listInvoicesForAdminQuote(quoteId: string) {
  const qid = ensureId(quoteId, "quote id");
  const quote = await Quote.findById(qid).select("_id").lean().exec();
  if (!quote) {
    throw ApiError.notFound("Quote not found");
  }
  return listInvoicesForQuote(qid);
}

type InvoiceAccessRole = "admin" | "customer" | "carrier";

async function loadInvoiceWithAccessCheck(params: {
  role: InvoiceAccessRole;
  invoiceId: string;
  customerProfileId?: string;
  carrierProfileId?: string;
}) {
  const iid = ensureId(params.invoiceId, "invoice id");
  const invoice = await Invoice.findById(iid).exec();
  if (!invoice) {
    throw ApiError.notFound("Invoice not found");
  }
  if (params.role === "customer") {
    if (!params.customerProfileId || String(invoice.customerProfileId) !== params.customerProfileId) {
      throw ApiError.forbidden("You do not have access to this invoice");
    }
  } else if (params.role === "carrier") {
    if (!params.carrierProfileId || String(invoice.carrierProfileId) !== params.carrierProfileId) {
      throw ApiError.forbidden("You do not have access to this invoice");
    }
  }
  return invoice;
}

async function buildInvoicePdf(invoice: IInvoice): Promise<Buffer> {
  const [quote, shipment, customer, carrier, deal] = await Promise.all([
    Quote.findById(invoice.quoteId)
      .select("pickupArea deliveryArea originSummary destinationSummary cargoDescription amount currency")
      .lean()
      .exec(),
    Shipment.findById(invoice.shipmentId)
      .select("referenceCode status startedAt deliveredAt completedAt")
      .lean()
      .exec(),
    CustomerProfile.findById(invoice.customerProfileId).select("companyName contactName email phone").lean().exec(),
    CarrierProfile.findById(invoice.carrierProfileId).select("companyName contactName email phone").lean().exec(),
    invoice.dealRequestId
      ? QuoteDealRequest.findById(invoice.dealRequestId)
          .select("truckNumberPlate driverName routeSummary loadAt status")
          .lean()
          .exec()
      : Promise.resolve(null),
  ]);
  if (!quote || !shipment || !customer || !carrier) {
    throw ApiError.notFound("Invoice data is missing required references");
  }

  const doc = new PDFDocument({ size: "A4", margin: 50 });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  });
  const ended = new Promise<Buffer>((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  const statusLabel = invoice.paymentStatus === InvoicePaymentStatus.PAID ? "Paid" : "Pending";
  const title = invoice.paymentStatus === InvoicePaymentStatus.PAID ? "Freight Invoice (Final)" : "Freight Invoice (Provisional)";
  const routeLabel =
    `${(quote.pickupArea ?? "").trim() || (quote.originSummary ?? "").trim() || "Origin"} -> ${(quote.deliveryArea ?? "").trim() || (quote.destinationSummary ?? "").trim() || "Destination"}`;
  const pageWidth = doc.page.width;
  const rightX = pageWidth - 220;

  // Logo block (drawn vector mark) + portal brand
  doc.roundedRect(50, 44, 42, 42, 8).fill("#0F766E");
  doc.fillColor("#FFFFFF").fontSize(14).font("Helvetica-Bold").text("FSM", 57, 59);
  doc.fillColor("#0F172A").fontSize(17).font("Helvetica-Bold").text("Freight & Shipping Portal", 102, 50);
  doc.fontSize(10).font("Helvetica").fillColor("#475569").text("Official Invoice Document", 102, 72);

  // Header right metadata
  doc.fillColor("#0F172A").fontSize(11).font("Helvetica-Bold").text(`Invoice # ${invoice.invoiceNumber}`, rightX, 50, {
    width: 170,
    align: "right",
  });
  doc.font("Helvetica").fillColor("#334155").text(`Status: ${statusLabel}`, rightX, 67, {
    width: 170,
    align: "right",
  });
  doc.text(`Issued: ${invoice.issuedAt.toISOString().slice(0, 10)}`, rightX, 82, {
    width: 170,
    align: "right",
  });
  if (invoice.paidAt) {
    doc.text(`Paid On: ${invoice.paidAt.toISOString().slice(0, 10)}`, rightX, 97, {
      width: 170,
      align: "right",
    });
  }

  doc.moveTo(50, 102).lineTo(pageWidth - 50, 102).lineWidth(1).stroke("#CBD5E1");
  doc.y = 116;

  doc.font("Helvetica-Bold").fontSize(14).fillColor("#0F172A").text(title);
  doc.moveDown(0.6);

  // Parties section with aligned columns
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#0F172A").text("Bill To (Shipper)", 50, doc.y);
  doc.text("Service Provider (Carrier)", 320, doc.y);
  doc.moveDown(0.2);

  const leftY = doc.y;
  doc.font("Helvetica").fontSize(10).fillColor("#1E293B");
  doc.text(customer.companyName, 50, leftY);
  doc.text(customer.contactName, 50);
  doc.text(customer.email, 50);
  doc.text(customer.phone, 50);

  doc.text(carrier.companyName, 320, leftY);
  doc.text(carrier.contactName, 320);
  doc.text(carrier.email, 320);
  doc.text(carrier.phone, 320);

  doc.y = Math.max(doc.y, leftY + 72);
  doc.moveDown(0.7);

  doc.font("Helvetica-Bold").fontSize(11).fillColor("#0F172A").text("Shipment Details");
  doc.moveDown(0.3);
  doc.font("Helvetica").fontSize(10).fillColor("#1E293B");
  doc.text(`Route: ${routeLabel}`);
  doc.text(`Shipment Ref: ${shipment.referenceCode}`);
  doc.text(`Shipment Status: ${shipment.status.replace(/_/g, " ")}`);
  doc.text(`Cargo: ${quote.cargoDescription}`);
  if (deal) {
    doc.text(`Driver: ${deal.driverName}`);
    doc.text(`Truck Plate: ${deal.truckNumberPlate}`);
    doc.text(`Carrier Route Note: ${deal.routeSummary}`);
    if (deal.loadAt) {
      doc.text(`Planned Load: ${new Date(deal.loadAt).toLocaleString()}`);
    }
    if (deal.status === QuoteDealRequestStatus.APPROVED) {
      doc.text("Deal Status: Approved");
    }
  }

  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#0F172A").text("Billing Summary");
  doc.moveDown(0.3);

  // Professional summary table
  const tableX = 50;
  const tableW = pageWidth - 100;
  const rowH = 24;
  const col1 = tableX + 10;
  const col2 = tableX + tableW - 160;
  const tableY = doc.y;

  doc.rect(tableX, tableY, tableW, rowH).fill("#E2E8F0");
  doc.fillColor("#0F172A").font("Helvetica-Bold").fontSize(10).text("Description", col1, tableY + 7);
  doc.text("Amount", col2, tableY + 7, { width: 140, align: "right" });

  const r1 = tableY + rowH;
  doc.rect(tableX, r1, tableW, rowH).stroke("#CBD5E1");
  doc.font("Helvetica").fillColor("#1E293B").text("Freight Charge", col1, r1 + 7);
  doc.text(formatCurrency(invoice.amount, invoice.currency), col2, r1 + 7, { width: 140, align: "right" });

  const r2 = r1 + rowH;
  doc.rect(tableX, r2, tableW, rowH).stroke("#CBD5E1");
  doc.text("Quote Amount Snapshot", col1, r2 + 7);
  doc.text(formatCurrency(quote.amount, quote.currency), col2, r2 + 7, { width: 140, align: "right" });

  const r3 = r2 + rowH;
  doc.rect(tableX, r3, tableW, rowH).fill("#F8FAFC");
  doc.fillColor("#0F172A").font("Helvetica-Bold").text("Payment Status", col1, r3 + 7);
  doc.text(statusLabel, col2, r3 + 7, { width: 140, align: "right" });

  doc.y = r3 + rowH + 18;
  doc.font("Helvetica").fontSize(9).fillColor("#64748B").text(
    "This invoice is generated by Freight & Shipping Portal from approved deal and shipment lifecycle events.",
    50,
    doc.y,
    { width: tableW }
  );
  doc.end();
  return ended;
}

export async function getInvoicePdfForCustomer(customerProfileId: string, invoiceId: string) {
  const invoice = await loadInvoiceWithAccessCheck({
    role: "customer",
    invoiceId,
    customerProfileId,
  });
  const pdf = await buildInvoicePdf(invoice);
  return {
    filename: `${invoice.invoiceNumber}.pdf`,
    contentType: "application/pdf",
    pdf,
  };
}

export async function getInvoicePdfForCarrier(carrierProfileId: string, invoiceId: string) {
  const invoice = await loadInvoiceWithAccessCheck({
    role: "carrier",
    invoiceId,
    carrierProfileId,
  });
  const pdf = await buildInvoicePdf(invoice);
  return {
    filename: `${invoice.invoiceNumber}.pdf`,
    contentType: "application/pdf",
    pdf,
  };
}

export async function getInvoicePdfForAdmin(invoiceId: string) {
  const invoice = await loadInvoiceWithAccessCheck({
    role: "admin",
    invoiceId,
  });
  const pdf = await buildInvoicePdf(invoice);
  return {
    filename: `${invoice.invoiceNumber}.pdf`,
    contentType: "application/pdf",
    pdf,
  };
}

