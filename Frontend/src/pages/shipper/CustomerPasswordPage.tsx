import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { shipperChangePasswordSchema } from "@/lib/validations";
import * as customerApi from "@/api/customerApi";
import { ShipperBackLink } from "@/components/ShipperBackLink";
import { btnPrimaryTeal, cardSurface, fieldInput, fieldLabel } from "@/lib/uiClasses";
import clsx from "clsx";

type Form = import("zod").infer<typeof shipperChangePasswordSchema>;

export function CustomerPasswordPage() {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<Form>({ resolver: zodResolver(shipperChangePasswordSchema) });

  async function onSubmit(values: Form) {
    try {
      await customerApi.changeCustomerPassword(values);
      reset();
    } catch {
      setError("root", { message: "Password change failed. Check your current password." });
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <ShipperBackLink to="/shipper">Dashboard</ShipperBackLink>
        <h1 className="mt-1.5 text-lg font-semibold tracking-tight text-slate-900">Change password</h1>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className={clsx(cardSurface, "space-y-3 p-4")}>
        {errors.root && (
          <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{errors.root.message}</div>
        )}
        <div>
          <label className={fieldLabel}>Current password</label>
          <input
            type="password"
            autoComplete="current-password"
            className={fieldInput}
            {...register("currentPassword")}
          />
          {errors.currentPassword && (
            <p className="mt-1 text-xs text-red-600">{errors.currentPassword.message}</p>
          )}
        </div>
        <div>
          <label className={fieldLabel}>New password</label>
          <input
            type="password"
            autoComplete="new-password"
            className={fieldInput}
            {...register("newPassword")}
          />
          {errors.newPassword && <p className="mt-1 text-xs text-red-600">{errors.newPassword.message}</p>}
          <p className="mt-1 text-xs text-slate-500">At least 12 characters with upper, lower, digit, and special character.</p>
        </div>
        <button
          type="submit"
          disabled={isSubmitting}
          className={clsx(btnPrimaryTeal, "disabled:opacity-60")}
        >
          {isSubmitting ? "Updating…" : "Update password"}
        </button>
      </form>
    </div>
  );
}
