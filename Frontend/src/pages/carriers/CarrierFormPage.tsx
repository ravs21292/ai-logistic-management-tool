import { useEffect, useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import * as adminApi from "@/api/adminApi";
import { carrierCreateSchema, carrierUpdateSchema } from "@/lib/validations";
import { QuoteRouteMapPicker } from "@/components/QuoteRouteMapPicker";

type CreateForm = import("zod").infer<typeof carrierCreateSchema>;
type UpdateForm = import("zod").infer<typeof carrierUpdateSchema>;

function toIsoDate(s: string): string | undefined {
  if (!s?.trim()) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function parseBaseLocation(baseLat?: string, baseLng?: string): { lat: number; lng: number } | undefined {
  const latTxt = (baseLat ?? "").trim();
  const lngTxt = (baseLng ?? "").trim();
  if (!latTxt || !lngTxt) return undefined;
  const lat = Number(latTxt);
  const lng = Number(lngTxt);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return undefined;
  return { lat, lng };
}

export function CarrierFormPage() {
  const { carrierId } = useParams<{ carrierId: string }>();
  const navigate = useNavigate();
  const isEdit = Boolean(carrierId);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [geoNote, setGeoNote] = useState<string | null>(null);

  const createForm = useForm<CreateForm>({
    resolver: zodResolver(carrierCreateSchema),
    defaultValues: {
      addressLine2: "",
      dotNumber: "",
      mcNumber: "",
      insuranceProvider: "",
      insurancePolicyNumber: "",
      insuranceExpiryDate: "",
      baseLat: "",
      baseLng: "",
      notes: "",
    },
  });

  const updateForm = useForm<UpdateForm>({
    resolver: zodResolver(carrierUpdateSchema),
  });

  useEffect(() => {
    if (!isEdit || !carrierId) return;
    let cancelled = false;
    (async () => {
      try {
        const c = await adminApi.getCarrier(carrierId);
        if (cancelled) return;
        const exp = c.insuranceExpiryDate
          ? new Date(c.insuranceExpiryDate).toISOString().slice(0, 10)
          : "";
        updateForm.reset({
          email: c.email,
          companyName: c.companyName,
          contactName: c.contactName,
          phone: c.phone,
          dotNumber: c.dotNumber ?? "",
          mcNumber: c.mcNumber ?? "",
          insuranceProvider: c.insuranceProvider ?? "",
          insurancePolicyNumber: c.insurancePolicyNumber ?? "",
          insuranceExpiryDate: exp,
          addressLine1: c.addressLine1,
          addressLine2: c.addressLine2 ?? "",
          city: c.city,
          stateOrRegion: c.stateOrRegion,
          postalCode: c.postalCode,
          country: c.country,
          baseLat: c.baseLocation?.lat != null ? String(c.baseLocation.lat) : "",
          baseLng: c.baseLocation?.lng != null ? String(c.baseLocation.lng) : "",
          notes: c.notes ?? "",
          isActive: c.isActive,
          password: "",
        });
      } catch {
        if (!cancelled) setLoadErr("Failed to load carrier");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isEdit, carrierId, updateForm]);

  async function onCreate(data: CreateForm) {
    setSubmitErr(null);
    try {
      const body: Record<string, unknown> = {
        ...data,
        addressLine2: data.addressLine2 || undefined,
        dotNumber: data.dotNumber || undefined,
        mcNumber: data.mcNumber || undefined,
        insuranceProvider: data.insuranceProvider || undefined,
        insurancePolicyNumber: data.insurancePolicyNumber || undefined,
        notes: data.notes || undefined,
      };
      const baseLocation = parseBaseLocation(data.baseLat, data.baseLng);
      if (baseLocation) body.baseLocation = baseLocation;
      const iso = toIsoDate(data.insuranceExpiryDate ?? "");
      if (iso) body.insuranceExpiryDate = iso;
      else delete body.insuranceExpiryDate;
      const created = await adminApi.createCarrier(body);
      toast.success("Carrier profile created successfully.");
      navigate(`/carriers/${created.id}`, { replace: true });
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "response" in e
          ? String((e as { response?: { data?: { message?: string } } }).response?.data?.message)
          : "Save failed";
      setSubmitErr(msg);
    }
  }

  async function onUpdate(data: UpdateForm) {
    if (!carrierId) return;
    setSubmitErr(null);
    try {
      const body: Record<string, unknown> = {};
      (Object.keys(data) as (keyof UpdateForm)[]).forEach((k) => {
        const v = data[k];
        if (v === undefined || v === "") return;
        if (k === "password" && typeof v === "string" && v.length === 0) return;
        body[k] = v;
      });
      if (typeof data.password === "string" && data.password.length === 0) {
        delete body.password;
      }
      if (data.baseLat !== undefined || data.baseLng !== undefined) {
        body.baseLocation = parseBaseLocation(data.baseLat, data.baseLng) ?? null;
      }
      const iso = toIsoDate((data.insuranceExpiryDate as string) ?? "");
      if (data.insuranceExpiryDate !== undefined) {
        body.insuranceExpiryDate = iso ?? null;
      }
      await adminApi.updateCarrier(carrierId, body);
      toast.success("Carrier profile updated successfully.");
      navigate(`/carriers/${carrierId}`, { replace: true });
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "response" in e
          ? String((e as { response?: { data?: { message?: string } } }).response?.data?.message)
          : "Save failed";
      setSubmitErr(msg);
    }
  }

  async function geocodeFromAddress(form: "create" | "update") {
    const f = form === "create" ? createForm : updateForm;
    const v = f.getValues();
    setGeoBusy(true);
    setGeoNote(null);
    try {
      const res = await adminApi.geocodeCarrierAddress({
        addressLine1: String(v.addressLine1 ?? "").trim(),
        addressLine2: String(v.addressLine2 ?? "").trim() || undefined,
        city: String(v.city ?? "").trim(),
        stateOrRegion: String(v.stateOrRegion ?? "").trim(),
        postalCode: String(v.postalCode ?? "").trim(),
        country: String(v.country ?? "").trim(),
      });
      if (!res.location) {
        setGeoNote("Could not find this address on map. Please refine address or set coordinates manually.");
        return;
      }
      f.setValue("baseLat", String(res.location.lat), { shouldValidate: true, shouldDirty: true });
      f.setValue("baseLng", String(res.location.lng), { shouldValidate: true, shouldDirty: true });
      setGeoNote("Location captured from address.");
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "response" in e
          ? String((e as { response?: { data?: { message?: string } } }).response?.data?.message)
          : "Failed to geocode address.";
      setGeoNote(msg);
    } finally {
      setGeoBusy(false);
    }
  }

  if (isEdit && loadErr) {
    return (
      <div>
        <p className="text-red-600">{loadErr}</p>
        <Link to="/carriers" className="text-indigo-600">
          Back
        </Link>
      </div>
    );
  }

  if (!isEdit) {
    const createMapPoint = parseBaseLocation(createForm.watch("baseLat"), createForm.watch("baseLng")) ?? null;
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <Link to="/carriers" className="text-sm text-indigo-600 hover:underline">
            ← Carriers
          </Link>
          <h1 className="mt-2 text-xl font-semibold text-slate-900">Create carrier</h1>
        </div>
        {submitErr && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{submitErr}</div>}
        <form onSubmit={createForm.handleSubmit(onCreate)} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <Field label="Email" err={createForm.formState.errors.email?.message}>
              <input type="email" className="input" {...createForm.register("email")} />
            </Field>
            <Field label="Password" err={createForm.formState.errors.password?.message}>
              <input type="password" className="input" {...createForm.register("password")} />
            </Field>
            <Field label="Company" err={createForm.formState.errors.companyName?.message}>
              <input className="input" {...createForm.register("companyName")} />
            </Field>
            <Field label="Contact name" err={createForm.formState.errors.contactName?.message}>
              <input className="input" {...createForm.register("contactName")} />
            </Field>
            <Field label="Phone" err={createForm.formState.errors.phone?.message}>
              <input className="input" {...createForm.register("phone")} />
            </Field>
            <Field label="DOT #" err={createForm.formState.errors.dotNumber?.message}>
              <input className="input" {...createForm.register("dotNumber")} />
            </Field>
            <Field label="MC #" err={createForm.formState.errors.mcNumber?.message}>
              <input className="input" {...createForm.register("mcNumber")} />
            </Field>
            <Field label="Insurance provider" err={createForm.formState.errors.insuranceProvider?.message}>
              <input className="input" {...createForm.register("insuranceProvider")} />
            </Field>
            <Field label="Policy #" err={createForm.formState.errors.insurancePolicyNumber?.message}>
              <input className="input" {...createForm.register("insurancePolicyNumber")} />
            </Field>
            <Field label="Insurance expiry" err={createForm.formState.errors.insuranceExpiryDate?.message}>
              <input type="date" className="input" {...createForm.register("insuranceExpiryDate")} />
            </Field>
            <Field label="Address line 1" err={createForm.formState.errors.addressLine1?.message} className="sm:col-span-2">
              <input className="input" {...createForm.register("addressLine1")} />
            </Field>
            <Field label="Address line 2" err={createForm.formState.errors.addressLine2?.message} className="sm:col-span-2">
              <input className="input" {...createForm.register("addressLine2")} />
            </Field>
            <Field label="City" err={createForm.formState.errors.city?.message}>
              <input className="input" {...createForm.register("city")} />
            </Field>
            <Field label="State / region" err={createForm.formState.errors.stateOrRegion?.message}>
              <input className="input" {...createForm.register("stateOrRegion")} />
            </Field>
            <Field label="Postal code" err={createForm.formState.errors.postalCode?.message}>
              <input className="input" {...createForm.register("postalCode")} />
            </Field>
            <Field label="Country" err={createForm.formState.errors.country?.message}>
              <input className="input" {...createForm.register("country")} />
            </Field>
            <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-slate-800">Carrier base location</p>
                <button
                  type="button"
                  onClick={() => void geocodeFromAddress("create")}
                  disabled={geoBusy}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  {geoBusy ? "Locating..." : "Capture from address"}
                </button>
              </div>
              {geoNote ? <p className="mt-2 text-xs text-slate-600">{geoNote}</p> : null}
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <Field label="Base latitude (optional)" err={createForm.formState.errors.baseLat?.message}>
                  <input type="number" step="any" className="input" placeholder="e.g. 43.6532" {...createForm.register("baseLat")} />
                </Field>
                <Field label="Base longitude (optional)" err={createForm.formState.errors.baseLng?.message}>
                  <input type="number" step="any" className="input" placeholder="e.g. -79.3832" {...createForm.register("baseLng")} />
                </Field>
              </div>
              <div className="mt-2">
                <QuoteRouteMapPicker
                  pickup={createMapPoint}
                  delivery={null}
                  interactive
                  singlePoint
                  heightClass="h-[220px]"
                  markerStyle="pin"
                  onPlace={(_pin, pt) => {
                    createForm.setValue("baseLat", pt.lat.toFixed(6), { shouldDirty: true, shouldValidate: true });
                    createForm.setValue("baseLng", pt.lng.toFixed(6), { shouldDirty: true, shouldValidate: true });
                  }}
                />
              </div>
            </div>
            <Field label="Notes" err={createForm.formState.errors.notes?.message} className="sm:col-span-2">
              <textarea className="input min-h-[80px]" {...createForm.register("notes")} />
            </Field>
          </fieldset>
          <div className="flex justify-end gap-2">
            <Link to="/carriers" className="rounded-lg border border-slate-300 px-4 py-2 text-sm">
              Cancel
            </Link>
            <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white">
              Create
            </button>
          </div>
        </form>
      </div>
    );
  }
  const updateMapPoint = parseBaseLocation(updateForm.watch("baseLat"), updateForm.watch("baseLng")) ?? null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link to={`/carriers/${carrierId}`} className="text-sm text-indigo-600 hover:underline">
          ← Back to carrier
        </Link>
        <h1 className="mt-2 text-xl font-semibold text-slate-900">Edit carrier</h1>
      </div>
      {submitErr && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{submitErr}</div>}
      <form
        onSubmit={updateForm.handleSubmit(onUpdate)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" err={updateForm.formState.errors.email?.message}>
            <input type="email" className="input" {...updateForm.register("email")} />
          </Field>
          <Field label="New password (optional)" err={updateForm.formState.errors.password?.message}>
            <input type="password" className="input" placeholder="Leave blank to keep" {...updateForm.register("password")} />
          </Field>
          <Field label="Active" err={updateForm.formState.errors.isActive?.message}>
            <label className="flex items-center gap-2">
              <Controller
                name="isActive"
                control={updateForm.control}
                render={({ field }) => (
                  <input
                    type="checkbox"
                    checked={Boolean(field.value)}
                    onChange={(e) => field.onChange(e.target.checked)}
                  />
                )}
              />
              <span className="text-sm text-slate-700">Account active</span>
            </label>
          </Field>
          <div />
          <Field label="Company" err={updateForm.formState.errors.companyName?.message}>
            <input className="input" {...updateForm.register("companyName")} />
          </Field>
          <Field label="Contact name" err={updateForm.formState.errors.contactName?.message}>
            <input className="input" {...updateForm.register("contactName")} />
          </Field>
          <Field label="Phone" err={updateForm.formState.errors.phone?.message}>
            <input className="input" {...updateForm.register("phone")} />
          </Field>
          <Field label="DOT #" err={updateForm.formState.errors.dotNumber?.message}>
            <input className="input" {...updateForm.register("dotNumber")} />
          </Field>
          <Field label="MC #" err={updateForm.formState.errors.mcNumber?.message}>
            <input className="input" {...updateForm.register("mcNumber")} />
          </Field>
          <Field label="Insurance provider" err={updateForm.formState.errors.insuranceProvider?.message}>
            <input className="input" {...updateForm.register("insuranceProvider")} />
          </Field>
          <Field label="Policy #" err={updateForm.formState.errors.insurancePolicyNumber?.message}>
            <input className="input" {...updateForm.register("insurancePolicyNumber")} />
          </Field>
          <Field label="Insurance expiry" err={updateForm.formState.errors.insuranceExpiryDate?.message}>
            <input type="date" className="input" {...updateForm.register("insuranceExpiryDate")} />
          </Field>
          <Field label="Address line 1" err={updateForm.formState.errors.addressLine1?.message} className="sm:col-span-2">
            <input className="input" {...updateForm.register("addressLine1")} />
          </Field>
          <Field label="Address line 2" err={updateForm.formState.errors.addressLine2?.message} className="sm:col-span-2">
            <input className="input" {...updateForm.register("addressLine2")} />
          </Field>
          <Field label="City" err={updateForm.formState.errors.city?.message}>
            <input className="input" {...updateForm.register("city")} />
          </Field>
          <Field label="State / region" err={updateForm.formState.errors.stateOrRegion?.message}>
            <input className="input" {...updateForm.register("stateOrRegion")} />
          </Field>
          <Field label="Postal code" err={updateForm.formState.errors.postalCode?.message}>
            <input className="input" {...updateForm.register("postalCode")} />
          </Field>
          <Field label="Country" err={updateForm.formState.errors.country?.message}>
            <input className="input" {...updateForm.register("country")} />
          </Field>
          <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-800">Carrier base location</p>
              <button
                type="button"
                onClick={() => void geocodeFromAddress("update")}
                disabled={geoBusy}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {geoBusy ? "Locating..." : "Capture from address"}
              </button>
            </div>
            {geoNote ? <p className="mt-2 text-xs text-slate-600">{geoNote}</p> : null}
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <Field label="Base latitude (optional)" err={updateForm.formState.errors.baseLat?.message}>
                <input type="number" step="any" className="input" placeholder="e.g. 43.6532" {...updateForm.register("baseLat")} />
              </Field>
              <Field label="Base longitude (optional)" err={updateForm.formState.errors.baseLng?.message}>
                <input type="number" step="any" className="input" placeholder="e.g. -79.3832" {...updateForm.register("baseLng")} />
              </Field>
            </div>
            <div className="mt-2">
              <QuoteRouteMapPicker
                pickup={updateMapPoint}
                delivery={null}
                interactive
                singlePoint
                heightClass="h-[220px]"
                markerStyle="pin"
                onPlace={(_pin, pt) => {
                  updateForm.setValue("baseLat", pt.lat.toFixed(6), { shouldDirty: true, shouldValidate: true });
                  updateForm.setValue("baseLng", pt.lng.toFixed(6), { shouldDirty: true, shouldValidate: true });
                }}
              />
            </div>
          </div>
          <Field label="Notes" err={updateForm.formState.errors.notes?.message} className="sm:col-span-2">
            <textarea className="input min-h-[80px]" {...updateForm.register("notes")} />
          </Field>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Link to={`/carriers/${carrierId}`} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">
            Cancel
          </Link>
          <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({
  label,
  err,
  children,
  className = "",
}: {
  label: string;
  err?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-slate-700">{label}</label>
      {children}
      {err && <p className="mt-1 text-xs text-red-600">{err}</p>}
    </div>
  );
}
