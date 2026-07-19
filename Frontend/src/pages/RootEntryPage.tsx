import { Navigate } from "react-router-dom";
import { useAppSelector } from "@/app/hooks";
import { MarketingHomePage } from "@/pages/marketing/MarketingHomePage";

/**
 * `/` is the public marketing home when signed out; signed-in users jump to their portal.
 */
export function RootEntryPage() {
  const { accessToken, user, meLoading } = useAppSelector((s) => s.auth);

  if (meLoading || (accessToken && !user)) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50">
        <p className="text-slate-600">Loading session…</p>
      </div>
    );
  }

  if (accessToken && user?.role === "admin") {
    return <Navigate to="/dashboard" replace />;
  }
  if (accessToken && user?.role === "customer") {
    return <Navigate to="/shipper" replace />;
  }
  if (accessToken && user?.role === "carrier") {
    return <Navigate to="/carrier" replace />;
  }

  return <MarketingHomePage />;
}
