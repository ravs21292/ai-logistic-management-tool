import { Navigate } from "react-router-dom";
import { useAppSelector } from "@/app/hooks";

export function NavigateRoleHome() {
  const { accessToken, user, meLoading } = useAppSelector((s) => s.auth);

  if (meLoading || (accessToken && !user)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-slate-600">Loading session…</p>
      </div>
    );
  }

  if (!accessToken) {
    return <Navigate to="/" replace />;
  }

  if (user?.role === "customer") {
    return <Navigate to="/shipper" replace />;
  }

  if (user?.role === "admin") {
    return <Navigate to="/dashboard" replace />;
  }
  if (user?.role === "carrier") {
    return <Navigate to="/carrier" replace />;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6">
      <h1 className="text-xl font-semibold text-slate-900">No portal for this role</h1>
      <p className="max-w-md text-center text-slate-600">
        This application currently supports administrator, shipper (customer), and carrier accounts.
      </p>
    </div>
  );
}
