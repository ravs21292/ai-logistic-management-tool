import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import * as customerApi from "@/api/customerApi";
import type { AiBidEvaluation, BidsComparisonResult, DealRequest } from "@/api/types";
import { AiWaveIcon } from "@/components/AiWaveIcon";
import { ShipperBackLink } from "@/components/ShipperBackLink";
import { aiGlowTeal, btnPrimaryTeal, btnSecondary, cardSurface } from "@/lib/uiClasses";
import clsx from "clsx";

const aiIconOnlyBtn =
  "inline-flex items-center justify-center rounded-full border-0 bg-transparent p-0 shadow-none outline-none hover:bg-transparent";

function recommendationLabel(rec: AiBidEvaluation["recommendation"]): string {
  if (rec === "approve") return "Favorable";
  if (rec === "review") return "Review suggested";
  return "Unfavorable";
}

function dataSourceLabel(source: AiBidEvaluation["source"]): string {
  if (source === "model") return "Pricing model";
  if (source === "lane_history") return "Lane benchmarks";
  return "Summary";
}

function formatPastRatings(average: number | null, count: number | null): string {
  if (average == null || count == null || count <= 0) return "No prior ratings";
  return `${average.toFixed(1)}/5 · ${count} rated load${count === 1 ? "" : "s"}`;
}

type QuoteAdvisory = { mode: "compare"; data: BidsComparisonResult } | { mode: "single"; data: AiBidEvaluation };

export function CustomerDealRequestsPage() {
  const [items, setItems] = useState<DealRequest[]>([]);
  const [advisoryByQuoteId, setAdvisoryByQuoteId] = useState<Record<string, QuoteAdvisory>>({});
  const [advisoryLoadingQuoteId, setAdvisoryLoadingQuoteId] = useState<string | null>(null);

  const quoteGroups = useMemo(() => {
    const map = new Map<string, DealRequest[]>();
    for (const r of items) {
      const list = map.get(r.quoteId) ?? [];
      list.push(r);
      map.set(r.quoteId, list);
    }
    return Array.from(map.entries()).sort((a, b) => {
      const latest = (rows: DealRequest[]) =>
        Math.max(...rows.map((x) => new Date(x.createdAt).getTime()));
      return latest(b[1]) - latest(a[1]);
    });
  }, [items]);

  async function load() {
    const res = await customerApi.listPendingDealRequests();
    setItems(res.items);
  }
  useEffect(() => {
    void load();
  }, []);

  async function decide(id: string, decision: "approve" | "reject") {
    await customerApi.decideDealRequest(id, decision);
    toast.success(decision === "approve" ? "Shipment request approved." : "Shipment request rejected.");
    await load();
  }

  /** One action per quote: multi-bid comparison (2+) or single-bid pricing advisory (1). */
  async function runPricingAdvisory(quoteId: string, rows: DealRequest[]) {
    if (rows.length === 0) return;
    setAdvisoryLoadingQuoteId(quoteId);
    try {
      if (rows.length >= 2) {
        const result = await customerApi.getPendingBidsComparison(quoteId);
        setAdvisoryByQuoteId((prev) => ({ ...prev, [quoteId]: { mode: "compare", data: result } }));
        toast.success("Offer comparison is ready.");
      } else {
        const result = await customerApi.getAiDealRequestEvaluation(rows[0].id);
        setAdvisoryByQuoteId((prev) => ({ ...prev, [quoteId]: { mode: "single", data: result } }));
        toast.success("Offer score is ready.");
      }
    } catch {
      toast.error(rows.length >= 2 ? "Comparison could not be generated for this quote." : "Score could not be generated for this offer.");
    } finally {
      setAdvisoryLoadingQuoteId(null);
    }
  }

  function renderAdvisoryPanel(adv: QuoteAdvisory) {
    if (adv.mode === "compare") {
      const cmp = adv.data;
      return (
        <div className="space-y-3">
          <p className="text-sm font-medium text-slate-900">All offers on this quote</p>
          <p className="text-xs text-slate-600">
            Your quote: {cmp.quoteAmount} {cmp.currency}. Every pending carrier is listed below, strongest first (pricing signal, then past shipper ratings, then lower bid if still tied). Row 1 is only a starting point—you may approve any carrier.
          </p>
          {cmp.rankedBids.length > 0 && (
            <p className="text-xs font-medium text-slate-800">
              Leading on score: {cmp.rankedBids[0].carrierCompanyName} — advisory only, not a commitment or contract award.
            </p>
          )}
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {cmp.summaryBullets.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {cmp.rankedBids.length > 0 && (
            <div className="overflow-x-auto rounded-md border border-slate-200">
              <p className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                {cmp.rankedBids.length} ranked offer{cmp.rankedBids.length === 1 ? "" : "s"} (scroll if the list is long).
              </p>
              <div className="max-h-[min(28rem,70vh)] overflow-y-auto">
              <table className="min-w-full text-left text-xs text-slate-700">
                <thead className="border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th className="px-3 py-2 font-medium">#</th>
                    <th className="px-3 py-2 font-medium">Carrier</th>
                    <th className="px-3 py-2 font-medium">Bid</th>
                    <th className="px-3 py-2 font-medium">Score</th>
                    <th className="px-3 py-2 font-medium">Signal</th>
                    <th className="px-3 py-2 font-medium">Past ratings</th>
                  </tr>
                </thead>
                <tbody>
                  {cmp.rankedBids.map((b, idx) => (
                    <tr key={b.requestId} className="border-b border-slate-100 last:border-0">
                      <td className="px-3 py-2">{idx + 1}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{b.carrierCompanyName}</td>
                      <td className="px-3 py-2">
                        {b.agreedPrice} {b.currency}
                      </td>
                      <td className="px-3 py-2">{b.decisionScore.toFixed(2)}</td>
                      <td className="px-3 py-2">{recommendationLabel(b.recommendation)}</td>
                      <td className="px-3 py-2 text-slate-600">
                        {formatPastRatings(b.carrierRatingAverage, b.carrierRatingCount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </div>
      );
    }

    const ev = adv.data;
    return (
      <div className="space-y-2 text-sm text-slate-800">
        <p className="text-xs text-slate-600">
          One pending offer—side-by-side comparison appears when a second carrier bids on this quote.
        </p>
        <p className="font-medium text-slate-900">
          {recommendationLabel(ev.recommendation)} · Score {ev.decisionScore.toFixed(2)}
          <span className="ml-2 text-xs font-normal text-slate-500">({dataSourceLabel(ev.source)})</span>
        </p>
        <p className="text-xs text-slate-600">
          Past shipper ratings:{" "}
          {(() => {
            const cr = ev.carrierRating;
            if (!cr) return "none yet";
            return `${cr.average.toFixed(1)}/5 from ${cr.count} completed load${cr.count === 1 ? "" : "s"}`;
          })()}
        </p>
        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-700">
          {ev.rationale.slice(0, 3).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <ShipperBackLink to="/shipper">Dashboard</ShipperBackLink>
        <h1 className="mt-1.5 text-lg font-semibold tracking-tight text-slate-900">Pending shipment approvals</h1>
        <p className="text-sm text-slate-600">
          Review carrier offers. Use one decision-support panel per quote (full comparison when two or more offers exist).
          Guidance only—you still approve or decline each request.
        </p>
      </div>

      {quoteGroups.map(([quoteId, rows]) => {
        const adv = advisoryByQuoteId[quoteId];
        return (
          <div key={quoteId} className="space-y-3">
            <div className="border-b border-slate-200 pb-2">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Quote</p>
              <p className="text-sm font-medium text-slate-900">
                {(rows[0]?.quoteRouteSummary ?? "").trim() || "Freight request (add route on the quote if empty)"}
              </p>
              <p className="text-xs text-slate-500">
                {rows.length} pending offer{rows.length === 1 ? "" : "s"}
              </p>
            </div>

            <div className={clsx(cardSurface, "border border-slate-200 p-4")}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Offer decision support</h2>
                  <p className="mt-1 max-w-xl text-xs text-slate-600">
                    {rows.length >= 2
                      ? "Ranks all pending offers on this quote using pricing benchmarks and past shipper ratings. This does not replace your judgment."
                      : "Scores the pending offer against your listed amount. A second offer enables a ranked comparison across carriers."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={advisoryLoadingQuoteId === quoteId || rows.length === 0}
                  onClick={() => void runPricingAdvisory(quoteId, rows)}
                  aria-label={
                    advisoryLoadingQuoteId === quoteId
                      ? "AI advisory loading"
                      : rows.length >= 2
                        ? "Compare offers with AI"
                        : "Score offer with AI"
                  }
                  title={
                    advisoryLoadingQuoteId === quoteId
                      ? "AI advisory loading"
                      : rows.length >= 2
                        ? "Compare offers with AI"
                        : "Score offer with AI"
                  }
                  className={clsx(aiIconOnlyBtn, "h-14 w-14 disabled:opacity-60")}
                >
                  <AiWaveIcon
                    accent="teal"
                    size="xxl"
                    working={advisoryLoadingQuoteId === quoteId}
                    className={aiGlowTeal}
                  />
                </button>
              </div>
              {adv && <div className="mt-4 border-t border-slate-100 pt-4">{renderAdvisoryPanel(adv)}</div>}
            </div>

            {rows.map((r) => (
              <div key={r.id} className={clsx(cardSurface, "p-4")}>
                <p className="text-sm font-medium text-slate-900">
                  {r.carrierCompanyName ?? "Carrier"} · {r.agreedPrice} {r.currency}
                </p>
                <p className="mt-1 text-sm text-slate-600">{r.routeSummary}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Truck: {r.truckNumberPlate} · Driver: {r.driverName}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void decide(r.id, "approve")} className={btnPrimaryTeal}>
                    Approve
                  </button>
                  <button type="button" onClick={() => void decide(r.id, "reject")} className={btnSecondary}>
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        );
      })}

      {items.length === 0 && (
        <p className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 shadow-sm">
          No pending approvals.
        </p>
      )}
    </div>
  );
}
