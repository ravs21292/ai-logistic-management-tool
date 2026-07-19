import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import * as carrierApi from "@/api/carrierApi";
import { CarrierBackLink } from "@/components/CarrierBackLink";
import { btnPrimaryOrange, cardSurface, fieldInput, fieldLabel } from "@/lib/uiClasses";
import clsx from "clsx";

export function CarrierProfilePage() {
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const { register, handleSubmit, reset } = useForm<Record<string, string>>();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadErr(null);
      try {
        const p = await carrierApi.getCarrierProfile();
        if (!cancelled) {
          reset({
            companyName: p.companyName ?? "",
            contactName: p.contactName ?? "",
            phone: p.phone ?? "",
            email: p.email ?? "",
            dotNumber: p.dotNumber ?? "",
            mcNumber: p.mcNumber ?? "",
            insuranceProvider: p.insuranceProvider ?? "",
            insurancePolicyNumber: p.insurancePolicyNumber ?? "",
            insuranceExpiryDate:
              typeof p.insuranceExpiryDate === "string" && p.insuranceExpiryDate
                ? p.insuranceExpiryDate.slice(0, 10)
                : "",
            addressLine1: p.addressLine1 ?? "",
            addressLine2: p.addressLine2 ?? "",
            city: p.city ?? "",
            stateOrRegion: p.stateOrRegion ?? "",
            postalCode: p.postalCode ?? "",
            country: p.country ?? "",
            notes: p.notes ?? "",
          });
        }
      } catch {
        if (!cancelled) setLoadErr("Failed to load profile");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reset]);

  async function onSubmit(v: Record<string, string>) {
    const body: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if (val === "") continue;
      body[k] = val;
    }
    if (v.insuranceExpiryDate?.trim()) {
      body.insuranceExpiryDate = new Date(v.insuranceExpiryDate).toISOString();
    }
    await carrierApi.updateCarrierProfile(body);
    toast.success("Carrier profile updated successfully.");
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <CarrierBackLink to="/carrier">Dashboard</CarrierBackLink>
        <h1 className="mt-1.5 text-lg font-semibold tracking-tight text-slate-900">Carrier profile</h1>
        <p className="text-sm text-slate-600">Update company and contact details linked to your carrier account.</p>
      </div>

      {loadErr && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{loadErr}</div>}

      <form onSubmit={handleSubmit(onSubmit)} className={clsx(cardSurface, "space-y-3 p-4")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>Company</label>
            <input className={fieldInput} {...register("companyName")} />
          </div>
          <div>
            <label className={fieldLabel}>Contact name</label>
            <input className={fieldInput} {...register("contactName")} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>Login email</label>
            <input type="email" className={fieldInput} {...register("email")} />
          </div>
          <div>
            <label className={fieldLabel}>Phone</label>
            <input className={fieldInput} {...register("phone")} />
          </div>
        </div>

        <h2 className="border-t border-slate-200 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Compliance & insurance
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>DOT number</label>
            <input className={fieldInput} {...register("dotNumber")} />
          </div>
          <div>
            <label className={fieldLabel}>MC number</label>
            <input className={fieldInput} {...register("mcNumber")} />
          </div>
          <div>
            <label className={fieldLabel}>Insurance provider</label>
            <input className={fieldInput} {...register("insuranceProvider")} />
          </div>
          <div>
            <label className={fieldLabel}>Policy number</label>
            <input className={fieldInput} {...register("insurancePolicyNumber")} />
          </div>
          <div className="sm:col-span-2">
            <label className={fieldLabel}>Insurance expiry</label>
            <input type="date" className={fieldInput} {...register("insuranceExpiryDate")} />
          </div>
        </div>

        <h2 className="border-t border-slate-200 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Address
        </h2>
        <div>
          <label className={fieldLabel}>Address line 1</label>
          <input className={fieldInput} {...register("addressLine1")} />
        </div>
        <div>
          <label className={fieldLabel}>Address line 2</label>
          <input className={fieldInput} {...register("addressLine2")} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>City</label>
            <input className={fieldInput} {...register("city")} />
          </div>
          <div>
            <label className={fieldLabel}>State / region</label>
            <input className={fieldInput} {...register("stateOrRegion")} />
          </div>
          <div>
            <label className={fieldLabel}>Postal code</label>
            <input className={fieldInput} {...register("postalCode")} />
          </div>
          <div>
            <label className={fieldLabel}>Country</label>
            <input className={fieldInput} {...register("country")} />
          </div>
        </div>
        <div>
          <label className={fieldLabel}>Notes</label>
          <textarea rows={3} className={fieldInput} {...register("notes")} />
        </div>
        <button type="submit" className={btnPrimaryOrange}>
          Save profile
        </button>
      </form>
    </div>
  );
}
