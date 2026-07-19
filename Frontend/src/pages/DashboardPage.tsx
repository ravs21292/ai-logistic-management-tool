import { useEffect, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  BarChart,
  Bar,
} from "recharts";
import * as adminApi from "@/api/adminApi";
import type {
  AdminOpsStats,
  DashboardSummary,
  PortalSignupGranularity,
  PortalSignupTrend,
  QuoteTrend,
  ShipmentOutcomes,
} from "@/api/types";

const PIE_COLORS = ["#4f46e5", "#94a3b8"];
const SHIPPER_BAR = "#0d9488";
const CARRIER_BAR = "#ea580c";

const QUOTE_CHART_RANGE_LABEL: Record<"week" | "month" | "year", string> = {
  week: "weekly",
  month: "monthly",
  year: "yearly",
};

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [opsStats, setOpsStats] = useState<AdminOpsStats | null>(null);
  const [trend, setTrend] = useState<QuoteTrend | null>(null);
  const [outcomes, setOutcomes] = useState<ShipmentOutcomes | null>(null);
  const [period, setPeriod] = useState<"week" | "month" | "year">("month");
  const [signupGranularity, setSignupGranularity] = useState<PortalSignupGranularity>("month");
  const [signupTrend, setSignupTrend] = useState<PortalSignupTrend | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [s, o, ops] = await Promise.all([
          adminApi.getDashboardSummary(),
          adminApi.getShipmentOutcomes(),
          adminApi.getAdminOpsStats(),
        ]);
        if (!cancelled) {
          setSummary(s);
          setOutcomes(o);
          setOpsStats(ops);
        }
      } catch (e) {
        if (!cancelled) setErr("Failed to load dashboard");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const t = await adminApi.getQuoteTrend(period);
        if (!cancelled) setTrend(t);
      } catch {
        if (!cancelled) setTrend(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [period]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await adminApi.getPortalSignupTrend(signupGranularity);
        if (!cancelled) setSignupTrend(s);
      } catch {
        if (!cancelled) setSignupTrend(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signupGranularity]);

  const pieData =
    outcomes?.segments.map((s) => ({
      name: s.label.replace(/_/g, " "),
      value: s.value,
    })) ?? [];

  if (loading && !summary) {
    return <p className="text-slate-600">Loading dashboard…</p>;
  }

  if (err) {
    return <p className="text-red-600">{err}</p>;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-lg font-semibold text-slate-900 sm:text-xl">Dashboard</h1>
        <p className="text-sm text-slate-600 sm:text-base">Operational overview</p>
      </div>

      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <StatCard label="Customers" value={summary.totalCustomers} />
          <StatCard label="Carriers" value={summary.totalCarriers} />
          <StatCard label="Revenue (completed)" value={`$${summary.totalRevenue.toLocaleString()}`} />
          <StatCard label="Shipments completed" value={summary.completedShipments} />
          <StatCard label="Shipments in progress" value={summary.inProgressShipments} />
        </div>
      )}
      {opsStats && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <StatCard label="Quotes created" value={opsStats.quotesCreated} />
          <StatCard label="Quotes in communication" value={opsStats.quotesInCommunication} />
          <StatCard label="Quotes approved for shipment" value={opsStats.quotesApprovedForShipment} />
          <StatCard label="Quotes shipment on way" value={opsStats.quotesShipmentOnWay} />
          <StatCard label="Quotes completed" value={opsStats.quotesCompleted} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch">
        <div className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-medium text-slate-900 sm:text-lg">
                Quotes received ({QUOTE_CHART_RANGE_LABEL[period]})
              </h2>
              {trend != null && (
                <p className="mt-0.5 text-xs text-slate-500">
                  {trend.quotesInPeriod} in range (by <code className="rounded bg-slate-100 px-1">receivedAt</code>, all
                  statuses). Filtered quote lists can differ.
                </p>
              )}
            </div>
            <div className="flex shrink-0 gap-1 rounded-lg bg-slate-100 p-1">
              {(["week", "month", "year"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`rounded-md px-3 py-1 text-sm capitalize ${
                    period === p ? "bg-white shadow text-indigo-700" : "text-slate-600"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <div className="h-56 min-h-[14rem] w-full flex-1 sm:h-64 sm:min-h-[16rem]">
            {trend?.series?.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend.series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="#64748b" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="#64748b" />
                  <Tooltip />
                  <Line type="monotone" dataKey="quotesReceived" stroke="#4f46e5" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="flex h-full items-center justify-center text-slate-500">No quote data for this range</p>
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-medium text-slate-900 sm:text-lg">Shippers & carriers joined</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                New customer (shipper) and carrier profiles by when they were added to the portal
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-1 rounded-lg bg-slate-100 p-1">
              {(["day", "week", "month", "year"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setSignupGranularity(g)}
                  className={`rounded-md px-3 py-1 text-sm capitalize ${
                    signupGranularity === g ? "bg-white shadow text-indigo-700" : "text-slate-600"
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
          <div className="h-56 min-h-[14rem] w-full flex-1 sm:h-64 sm:min-h-[16rem]">
            {signupTrend?.series?.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={signupTrend.series} margin={{ top: 8, right: 8, left: 0, bottom: signupGranularity === "day" ? 16 : 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10 }}
                    stroke="#64748b"
                    interval={signupGranularity === "day" ? 2 : 0}
                    angle={signupGranularity === "day" ? -35 : 0}
                    textAnchor={signupGranularity === "day" ? "end" : "middle"}
                    height={signupGranularity === "day" ? 56 : 32}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="#64748b" />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="shippersJoined" name="Shippers" fill={SHIPPER_BAR} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="carriersJoined" name="Carriers" fill={CARRIER_BAR} radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="flex h-full items-center justify-center text-slate-500">No signup data for this range</p>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <h2 className="mb-4 text-base font-medium text-slate-900 sm:text-lg">Completed shipments vs lost leads</h2>
        <div className="h-52 w-full min-h-[12rem] sm:h-60">
          {pieData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label>
                  {pieData.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <p className="text-slate-500">No data</p>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="text-xs font-medium text-slate-500 sm:text-sm">{label}</div>
      <div className="mt-2 break-words text-2xl font-semibold tabular-nums text-slate-900 sm:text-3xl">{value}</div>
    </div>
  );
}
