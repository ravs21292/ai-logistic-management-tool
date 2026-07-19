import { useEffect, useState, type ReactNode } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import * as adminApi from "@/api/adminApi";
import { customerCreateSchema, customerUpdateSchema } from "@/lib/validations";

type CreateForm = import("zod").infer<typeof customerCreateSchema>;
type UpdateForm = import("zod").infer<typeof customerUpdateSchema>;

export function CustomerFormPage() {
  const { customerId } = useParams<{ customerId: string }>();
  const navigate = useNavigate();
  const isEdit = Boolean(customerId);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [submitErr, setSubmitErr] = useState<string | null>(null);

  const createForm = useForm<CreateForm>({
    resolver: zodResolver(customerCreateSchema),
    defaultValues: {
      addressLine2: "",
      taxId: "",
      notes: "",
    },
  });

  const updateForm = useForm<UpdateForm>({
    resolver: zodResolver(customerUpdateSchema),
  });

  useEffect(() => {
    if (!isEdit || !customerId) return;
    let cancelled = false;
    (async () => {
      try {
        const c = await adminApi.getCustomer(customerId);
        if (cancelled) return;
        updateForm.reset({
          email: c.email,
          companyName: c.companyName,
          contactName: c.contactName,
          phone: c.phone,
          addressLine1: c.addressLine1,
          addressLine2: c.addressLine2 ?? "",
          city: c.city,
          stateOrRegion: c.stateOrRegion,
          postalCode: c.postalCode,
          country: c.country,
          taxId: c.taxId ?? "",
          notes: c.notes ?? "",
          isActive: c.isActive,
          password: "",
        });
      } catch {
        if (!cancelled) setLoadErr("Failed to load customer");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isEdit, customerId, updateForm]);

  async function onCreate(data: CreateForm) {
    setSubmitErr(null);
    try {
      const body = {
        ...data,
        addressLine2: data.addressLine2 || undefined,
        taxId: data.taxId || undefined,
        notes: data.notes || undefined,
      };
      const created = await adminApi.createCustomer(body as Record<string, unknown>);
      toast.success("Shipper created successfully.");
      navigate(`/customers/${created.id}`, { replace: true });
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "response" in e
          ? String((e as { response?: { data?: { message?: string } } }).response?.data?.message)
          : "Save failed";
      setSubmitErr(msg);
    }
  }

  async function onUpdate(data: UpdateForm) {
    if (!customerId) return;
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
      await adminApi.updateCustomer(customerId, body);
      toast.success("Shipper profile updated successfully.");
      navigate(`/customers/${customerId}`, { replace: true });
    } catch (e: unknown) {
      const msg =
        typeof e === "object" && e !== null && "response" in e
          ? String((e as { response?: { data?: { message?: string } } }).response?.data?.message)
          : "Save failed";
      setSubmitErr(msg);
    }
  }

  if (isEdit && loadErr) {
    return (
      <div>
        <p className="text-red-600">{loadErr}</p>
        <Link to="/customers" className="text-indigo-600">
          Back
        </Link>
      </div>
    );
  }

  if (!isEdit) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <Link to="/customers" className="text-sm text-indigo-600 hover:underline">
            ← Customers
          </Link>
          <h1 className="mt-2 text-xl font-semibold text-slate-900">Create customer</h1>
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
            <Field label="Tax ID" err={createForm.formState.errors.taxId?.message}>
              <input className="input" {...createForm.register("taxId")} />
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
            <Field label="Notes" err={createForm.formState.errors.notes?.message} className="sm:col-span-2">
              <textarea className="input min-h-[80px]" {...createForm.register("notes")} />
            </Field>
          </fieldset>
          <div className="flex justify-end gap-2">
            <Link to="/customers" className="rounded-lg border border-slate-300 px-4 py-2 text-sm">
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

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link to={`/customers/${customerId}`} className="text-sm text-indigo-600 hover:underline">
          ← Back to customer
        </Link>
        <h1 className="mt-2 text-xl font-semibold text-slate-900">Edit customer</h1>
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
          <Field label="Tax ID" err={updateForm.formState.errors.taxId?.message}>
            <input className="input" {...updateForm.register("taxId")} />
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
          <Field label="Notes" err={updateForm.formState.errors.notes?.message} className="sm:col-span-2">
            <textarea className="input min-h-[80px]" {...updateForm.register("notes")} />
          </Field>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Link to={`/customers/${customerId}`} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">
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
