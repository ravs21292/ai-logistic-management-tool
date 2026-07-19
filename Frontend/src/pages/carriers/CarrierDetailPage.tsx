import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import * as adminApi from "@/api/adminApi";
import type { Carrier } from "@/api/types";

export function CarrierDetailPage() {
  const { carrierId } = useParams<{ carrierId: string }>();
  const navigate = useNavigate();
  const [c, setC] = useState<Carrier | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!carrierId) return;
    let cancelled = false;
    (async () => {
      try {
        const row = await adminApi.getCarrier(carrierId);
        if (!cancelled) setC(row);
      } catch {
        if (!cancelled) setErr("Carrier not found");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [carrierId]);

  async function handleDelete() {
    if (!c) return;
    if (!window.confirm(`Delete ${c.companyName}?`)) return;
    try {
      await adminApi.deleteCarrier(c.id);
      navigate("/carriers", { replace: true });
    } catch {
      setErr("Delete failed");
    }
  }

  if (err || !carrierId) {
    return (
      <div className="space-y-4">
        <p className="text-red-600">{err ?? "Invalid id"}</p>
        <Link to="/carriers" className="text-indigo-600">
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
          <Link to="/carriers" className="text-sm text-indigo-600 hover:underline">
            ← Carriers
          </Link>
          <h1 className="mt-2 text-xl font-semibold text-slate-900">{c.companyName}</h1>
          <p className="text-slate-600">{c.contactName}</p>
        </div>
        <div className="flex gap-2">
          <Link
            to={`/carriers/${c.id}/edit`}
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
            label="Avg rating (from shippers)"
            value={`${c.ratingAverage.toFixed(1)} ★ (${c.ratingCount} rating${c.ratingCount === 1 ? "" : "s"})`}
          />
        )}
        <Detail label="DOT" value={c.dotNumber ?? "—"} />
        <Detail label="MC" value={c.mcNumber ?? "—"} />
        <Detail label="Insurance" value={c.insuranceProvider ?? "—"} />
        <Detail label="Policy #" value={c.insurancePolicyNumber ?? "—"} />
        <Detail
          label="Insurance expiry"
          value={c.insuranceExpiryDate ? new Date(c.insuranceExpiryDate).toLocaleDateString() : "—"}
        />
        <Detail
          label="Address"
          value={`${c.addressLine1}${c.addressLine2 ? `, ${c.addressLine2}` : ""}`}
          className="sm:col-span-2"
        />
        <Detail label="City / region" value={`${c.city}, ${c.stateOrRegion} ${c.postalCode}`} />
        <Detail label="Country" value={c.country} />
        <Detail
          label="Base location"
          value={
            c.baseLocation
              ? `${c.baseLocation.lat.toFixed(6)}, ${c.baseLocation.lng.toFixed(6)}`
              : "—"
          }
        />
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
