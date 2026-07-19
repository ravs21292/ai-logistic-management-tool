import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import * as carrierApi from "@/api/carrierApi";
import type { CustomerQuote } from "@/api/types";
import { CarrierBackLink } from "@/components/CarrierBackLink";
import { quoteListingRouteTitle } from "@/lib/quoteRouteDisplay";
import { QuoteStatusBadge } from "@/components/QuoteStatusBadge";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";
import {
  btnPrimaryOrange,
  cardSurface,
  fieldInput,
  fieldLabel,
  linkAccentOrange,
  responsiveDataTableMin,
  responsiveDataTableShell,
} from "@/lib/uiClasses";
import clsx from "clsx";

export function CarrierQuotesPage() {
  const PAGE_SIZE = 10;
  const [data, setData] = useState<{
    items: CustomerQuote[];
    total: number;
    page: number;
    totalPages: number;
  } | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const res = await carrierApi.searchCarrierQuotes({
        page,
        limit: PAGE_SIZE,
        ...(activeSearch.trim() ? { search: activeSearch.trim() } : {}),
      });
      setData(res);
    } catch (e) {
      setErr(getAxiosErrorMessage(e, "Failed to load quotes"));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [activeSearch, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onDealOutcome = () => void load();
    window.addEventListener("fsm-carrier-deal-outcome", onDealOutcome);
    return () => window.removeEventListener("fsm-carrier-deal-outcome", onDealOutcome);
  }, [load]);

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const showInListSearch = !err && (total > 0 || activeSearch.length > 0 || items.length > 0);

  return (
    <div className="space-y-4">
      <div>
        <CarrierBackLink to="/carrier">Dashboard</CarrierBackLink>
        <h1 className="mt-1.5 text-base font-semibold tracking-tight text-slate-900 sm:text-lg">Quotes for you</h1>
        <p className="text-xs text-slate-600 sm:text-sm">
          Only quote requests routed to your carrier (shipper selection or nearby match).
        </p>
      </div>

      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      {showInListSearch ? (
        <div className={clsx(cardSurface, "p-4")}>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Search your quotes</h2>
          <p className="mt-1 text-xs text-slate-500">
            Narrows the list below (route, regions, site notes, cargo). Only applies to requests you already received.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="min-w-[12rem] flex-1">
              <label className={fieldLabel} htmlFor="carrier-quote-search">
                Search
              </label>
              <input
                id="carrier-quote-search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    setActiveSearch(searchInput.trim());
                    setPage(1);
                  }
                }}
                placeholder="City, route, cargo keywords…"
                className={fieldInput}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveSearch(searchInput.trim());
                setPage(1);
              }}
              className={btnPrimaryOrange}
            >
              Search
            </button>
            {activeSearch ? (
              <button
                type="button"
                className="text-sm font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
                onClick={() => {
                  setSearchInput("");
                  setActiveSearch("");
                  setPage(1);
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className={responsiveDataTableShell}>
        <div className="border-b border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-xs font-medium text-slate-600">
            {loading ? "Loading…" : `${total} quote${total === 1 ? "" : "s"} found`}
          </p>
        </div>
        <table className={responsiveDataTableMin}>
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Route</th>
              <th className="whitespace-nowrap px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Status
              </th>
              <th className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Amount</th>
              <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-sm text-slate-500">
                  Loading…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-sm text-slate-500">
                  {activeSearch.trim().length > 0
                    ? "No quotes match your search. Try different keywords or clear search."
                    : "No quote requests routed to you yet. When a shipper selects your company or you appear in their nearby carrier list, new work will show here."}
                </td>
              </tr>
            ) : (
              items.map((q) => (
                <tr key={q.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-3 py-2.5 align-top">
                    <span className="text-sm font-medium text-slate-900">{quoteListingRouteTitle(q)}</span>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{q.cargoDescription}</p>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <div className="flex flex-col items-start gap-1">
                      <QuoteStatusBadge status={q.displayStatus ?? q.status} />
                      {q.myDealRequestStatus === "pending" ? (
                        <span className="inline-flex w-fit rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                          Awaiting shipper
                        </span>
                      ) : null}
                      {q.myDealRequestStatus === "rejected" ? (
                        <span className="inline-flex w-fit rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">
                          Your proposal: Rejected
                        </span>
                      ) : null}
                      {q.myDealRequestStatus === "cancelled" ? (
                        <span className="inline-flex w-fit rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800">
                          Not selected — another carrier
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 align-top text-sm text-slate-700">
                    {q.amount} {q.currency}
                  </td>
                  <td className="px-3 py-2.5 text-right align-top">
                    <Link to={`/carrier/quotes/${q.id}`} className={clsx(linkAccentOrange, "font-medium")}>
                      View quote
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {data && data.total > PAGE_SIZE ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded border border-slate-300 px-3 py-1 text-sm disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-sm text-slate-600">
            Page {data.page} of {data.totalPages}
          </span>
          <button
            type="button"
            disabled={page >= data.totalPages}
            onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            className="rounded border border-slate-300 px-3 py-1 text-sm disabled:opacity-40"
          >
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}
