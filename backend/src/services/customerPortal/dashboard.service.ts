import { Types } from "mongoose";
import { Quote, QuoteStatus } from "../../models/Quote.js";
import { Invoice, InvoicePaymentStatus } from "../../models/Invoice.js";

export async function getCustomerDashboardStats(customerProfileId: string) {
  const oid = new Types.ObjectId(customerProfileId);
  const [totalQuotes, inProgressQuotes, incompleteOrCancelledQuotes, completedQuotes, spendAgg] = await Promise.all([
    Quote.countDocuments({ customerProfileId: oid }),
    Quote.countDocuments({
      customerProfileId: oid,
      status: { $in: [QuoteStatus.DRAFT, QuoteStatus.SUBMITTED, QuoteStatus.QUOTED] },
    }),
    Quote.countDocuments({
      customerProfileId: oid,
      status: { $in: [QuoteStatus.REJECTED, QuoteStatus.EXPIRED, QuoteStatus.CANCELLED] },
    }),
    Quote.countDocuments({
      customerProfileId: oid,
      status: QuoteStatus.COMPLETED,
    }),
    Invoice.aggregate<{ _id: null; total: number }>([
      { $match: { customerProfileId: oid, paymentStatus: InvoicePaymentStatus.PAID } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
  ]);
  const totalSpendings = spendAgg[0]?.total ?? 0;

  return {
    totalQuotes,
    inProgressQuotes,
    incompleteOrCancelledQuotes,
    completedQuotes,
    totalSpendings,
  };
}
