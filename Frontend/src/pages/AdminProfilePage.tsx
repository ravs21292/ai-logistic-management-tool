import { useAppSelector } from "@/app/hooks";

export function AdminProfilePage() {
  const user = useAppSelector((s) => s.auth.user);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Profile</h1>
        <p className="text-sm text-slate-600">Your administrator account details.</p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Email</div>
        <div className="mt-1 text-sm font-medium text-slate-900">{user?.email ?? "—"}</div>

        <div className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-500">Role</div>
        <div className="mt-1 text-sm font-medium text-slate-900">{user?.role ?? "—"}</div>
      </div>
    </div>
  );
}

