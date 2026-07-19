import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import * as adminApi from "@/api/adminApi";
import type { Customer } from "@/api/types";

export function CustomerDetailPage() {
  const { customerId } = useParams<{ customerId: string }>();
  const navigate = useNavigate();
  const [c, setC] = useState<Customer | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!customerId) return;
    let cancelled = false;
    (async () => {
      try {
        const row = await adminApi.getCustomer(customerId);
        if (!cancelled) setC(row);
      } catch {
        if (!cancelled) setErr("Customer not found");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [customerId]);

  async function handleDelete() {
    if (!c) return;
    if (!window.confirm(`Delete ${c.companyName}?`)) return;
    try {
      await adminApi.deleteCustomer(c.id);
      navigate("/customers", { replace: true });
    } catch {
      setErr("Delete failed");
    }
  }

  if (err || !customerId) {
    return (
      <div className="space-y-4">
        <p className="text-red-600">{err ?? "Invalid id"}</p>
        <Link to="/customers" className="text-indigo-600">
          Back to list
        </Link>
      </div>
    );
  }

  if (!c) {
    return <p className="text-slate-600">Loading…</p>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/customers" className="text-sm text-indigo-600 hover:underline">
            ← Customers
          </Link>
          <h1 className="mt-2 text-xl font-semibold text-slate-900">{c.companyName}</h1>
          <p className="text-slate-600">{c.contactName}</p>
        </div>
        <div className="flex gap-2">
          <Link
            to={`/customers/${c.id}/edit`}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Edit
          </Link>
          <button
            type="button"
            onClick={() => void handleDelete()}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
          >
            Delete
          </button>
        </div>
      </div>

      <dl className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-2">
        <Detail label="Login email" value={c.email} />
        <Detail label="Profile email" value={c.profileEmail} />
        <Detail label="Phone" value={c.phone} />
        <Detail label="Active" value={c.isActive ? "Yes" : "No"} />
        {c.ratingCount != null && c.ratingCount > 0 && c.ratingAverage != null && (
          <Detail
            label="Avg rating (from carriers)"
            value={`${c.ratingAverage.toFixed(1)} ★ (${c.ratingCount} rating${c.ratingCount === 1 ? "" : "s"})`}
          />
        )}
        <Detail label="Address" value={`${c.addressLine1}${c.addressLine2 ? `, ${c.addressLine2}` : ""}`} />
        <Detail label="City / region" value={`${c.city}, ${c.stateOrRegion} ${c.postalCode}`} />
        <Detail label="Country" value={c.country} />
        {c.taxId && <Detail label="Tax ID" value={c.taxId} />}
        {c.notes && <Detail label="Notes" value={c.notes} className="sm:col-span-2" />}
      </dl>
    </div>
  );
}

function Detail({ label, value, className = "" }: { label: string; value: string; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-slate-900">{value}</dd>
    </div>
  );
}
