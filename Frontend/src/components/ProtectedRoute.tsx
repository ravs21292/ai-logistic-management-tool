import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAppSelector } from "@/app/hooks";

const ADMIN_ROLES = ["admin"] as const;

export function ProtectedRoute({ roles = ADMIN_ROLES }: { roles?: readonly string[] }) {
  const { accessToken, user, meLoading } = useAppSelector((s) => s.auth);
  const location = useLocation();

  if (!accessToken) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (meLoading || (accessToken && !user)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-slate-600">Loading session…</p>
      </div>
    );
  }

  if (user && !roles.includes(user.role)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6">
        <h1 className="text-xl font-semibold text-slate-900">Access denied</h1>
        <p className="max-w-md text-center text-slate-600">
          Your role ({user.role}) cannot open this section.
        </p>
      </div>
    );
  }

  return <Outlet />;
}
