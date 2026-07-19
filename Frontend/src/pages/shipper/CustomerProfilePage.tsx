import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { shipperProfileSelfSchema } from "@/lib/validations";
import * as customerApi from "@/api/customerApi";
import { ShipperBackLink } from "@/components/ShipperBackLink";
import { btnPrimaryTeal, cardSurface, fieldInput, fieldLabel } from "@/lib/uiClasses";
import clsx from "clsx";

type Form = import("zod").infer<typeof shipperProfileSelfSchema>;

export function CustomerProfilePage() {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<Form>({ resolver: zodResolver(shipperProfileSelfSchema) });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const p = await customerApi.getCustomerProfile();
        if (!cancelled) {
          reset({
            companyName: p.companyName,
            contactName: p.contactName,
            phone: p.phone,
            email: p.email,
            addressLine1: p.addressLine1,
            addressLine2: p.addressLine2 ?? "",
            city: p.city,
            stateOrRegion: p.stateOrRegion,
            postalCode: p.postalCode,
            country: p.country,
            taxId: p.taxId ?? "",
            notes: p.notes ?? "",
          });
        }
      } catch {
        if (!cancelled) setError("root", { message: "Failed to load profile" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reset, setError]);

  async function onSubmit(values: Form) {
    try {
      const body: Record<string, unknown> = {};
      (Object.keys(values) as (keyof Form)[]).forEach((k) => {
        const v = values[k];
        if (v !== undefined && v !== "") body[k] = v;
      });
      const p = await customerApi.updateCustomerProfile(body);
      reset({
        companyName: p.companyName,
        contactName: p.contactName,
        phone: p.phone,
        email: p.email,
        addressLine1: p.addressLine1,
        addressLine2: p.addressLine2 ?? "",
        city: p.city,
        stateOrRegion: p.stateOrRegion,
        postalCode: p.postalCode,
        country: p.country,
        taxId: p.taxId ?? "",
        notes: p.notes ?? "",
      });
    } catch {
      setError("root", { message: "Update failed" });
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <ShipperBackLink to="/shipper">Dashboard</ShipperBackLink>
        <h1 className="mt-1.5 text-lg font-semibold tracking-tight text-slate-900">Your profile</h1>
        <p className="text-sm text-slate-600">Update company and contact details linked to your shipper account.</p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className={clsx(cardSurface, "space-y-3 p-4")}>
        {errors.root && (
          <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{errors.root.message}</div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>Company</label>
            <input className={fieldInput} {...register("companyName")} />
            {errors.companyName && <p className="mt-1 text-xs text-red-600">{errors.companyName.message}</p>}
          </div>
          <div>
            <label className={fieldLabel}>Contact name</label>
            <input className={fieldInput} {...register("contactName")} />
            {errors.contactName && <p className="mt-1 text-xs text-red-600">{errors.contactName.message}</p>}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={fieldLabel}>Login email</label>
            <input type="email" className={fieldInput} {...register("email")} />
            {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>}
          </div>
          <div>
            <label className={fieldLabel}>Phone</label>
            <input className={fieldInput} {...register("phone")} />
            {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p>}
          </div>
        </div>
        <div>
          <label className={fieldLabel}>Address line 1</label>
          <input className={fieldInput} {...register("addressLine1")} />
          {errors.addressLine1 && <p className="mt-1 text-xs text-red-600">{errors.addressLine1.message}</p>}
        </div>
        <div>
          <label className={fieldLabel}>Address line 2</label>
          <input className={fieldInput} {...register("addressLine2")} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className={fieldLabel}>City</label>
            <input className={fieldInput} {...register("city")} />
            {errors.city && <p className="mt-1 text-xs text-red-600">{errors.city.message}</p>}
          </div>
          <div>
            <label className={fieldLabel}>State / region</label>
            <input className={fieldInput} {...register("stateOrRegion")} />
            {errors.stateOrRegion && <p className="mt-1 text-xs text-red-600">{errors.stateOrRegion.message}</p>}
          </div>
          <div>
            <label className={fieldLabel}>Postal code</label>
            <input className={fieldInput} {...register("postalCode")} />
            {errors.postalCode && <p className="mt-1 text-xs text-red-600">{errors.postalCode.message}</p>}
          </div>
        </div>
        <div>
          <label className={fieldLabel}>Country</label>
          <input className={fieldInput} {...register("country")} />
          {errors.country && <p className="mt-1 text-xs text-red-600">{errors.country.message}</p>}
        </div>
        <div>
          <label className={fieldLabel}>Tax ID</label>
          <input className={fieldInput} {...register("taxId")} />
        </div>
        <div>
          <label className={fieldLabel}>Notes</label>
          <textarea rows={3} className={fieldInput} {...register("notes")} />
        </div>
        <button
          type="submit"
          disabled={isSubmitting}
          className={clsx(btnPrimaryTeal, "disabled:opacity-60")}
        >
          {isSubmitting ? "Saving…" : "Save profile"}
        </button>
      </form>
    </div>
  );
}
