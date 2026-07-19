import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "@/app/hooks";
import { clearAuth, loginThunk } from "@/app/authSlice";

const schema = z.object({
  email: z.string().email("Valid email required"),
  password: z.string().min(1, "Password required"),
});

type Form = z.infer<typeof schema>;

export function LoginPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { status, error, user, accessToken } = useAppSelector((s) => s.auth);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Form>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!accessToken || !user) return;
    if (user.role === "admin") {
      const dest = from && !from.startsWith("/shipper") && !from.startsWith("/carrier") ? from : "/dashboard";
      navigate(dest, { replace: true });
      return;
    }
    if (user.role === "customer") {
      const dest = from && from.startsWith("/shipper") ? from : "/shipper";
      navigate(dest, { replace: true });
      return;
    }
    if (user.role === "carrier") {
      const dest = from && from.startsWith("/carrier") ? from : "/carrier";
      navigate(dest, { replace: true });
    }
  }, [accessToken, user, navigate, from]);

  async function onSubmit(data: Form) {
    setRoleError(null);
    try {
      const result = await dispatch(loginThunk(data)).unwrap();
      if (result.user.role === "admin") {
        const dest = from && !from.startsWith("/shipper") && !from.startsWith("/carrier") ? from : "/dashboard";
        navigate(dest, { replace: true });
        return;
      }
      if (result.user.role === "customer") {
        const dest = from && from.startsWith("/shipper") ? from : "/shipper";
        navigate(dest, { replace: true });
        return;
      }
      if (result.user.role === "carrier") {
        const dest = from && from.startsWith("/carrier") ? from : "/carrier";
        navigate(dest, { replace: true });
        return;
      }
      dispatch(clearAuth());
      setRoleError("This portal supports administrators, shippers, and carriers only.");
    } catch {
      /* invalid credentials — error from slice */
    }
  }

  return (
    <div className="flex min-h-dvh min-h-svh items-center justify-center bg-gradient-to-br from-slate-100 to-indigo-50 px-[max(1rem,env(safe-area-inset-left))] py-6 pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-lg sm:p-8">
        <h1 className="text-center text-lg font-semibold text-slate-900 sm:text-xl">Freight portal</h1>
        <p className="mt-1 text-center text-xs text-slate-500 sm:text-sm">
          Administrator, shipper (customer), or carrier sign-in
        </p>

        <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-4">
          {(error || roleError) && (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {roleError ?? error}
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-slate-700">Email</label>
            <input
              type="email"
              autoComplete="email"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 outline-none ring-indigo-500 focus:border-indigo-500 focus:ring-2"
              {...register("email")}
            />
            {errors.email && (
              <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Password</label>
            <div className="relative mt-1">
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-11 text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
                {...register("password")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                {showPassword ? (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={1.5}
                    stroke="currentColor"
                    className="h-5 w-5"
                    aria-hidden
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88"
                    />
                  </svg>
                ) : (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={1.5}
                    stroke="currentColor"
                    className="h-5 w-5"
                    aria-hidden
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                )}
              </button>
            </div>
            {errors.password && (
              <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
            )}
          </div>
          <button
            type="submit"
            disabled={status === "loading"}
            className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {status === "loading" ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-slate-500">
          <Link to="/" className="font-medium text-indigo-600 hover:text-indigo-500">
            ← Back to home
          </Link>
        </p>
      </div>
    </div>
  );
}
