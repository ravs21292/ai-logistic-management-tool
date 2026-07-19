import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { useAppSelector } from "@/app/hooks";

function GearIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.15.1a2 2 0 0 1-2 0l-.15-.1a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.73V12a2 2 0 0 1-1 1.73l-.15.1a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.1a2 2 0 0 1 2 0l.15.1a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.15-.1a2 2 0 0 1 2 0l.15.1a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.1a2 2 0 0 1-1-1.73v-.36a2 2 0 0 1 1-1.73l.15-.1a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.1a2 2 0 0 1-2 0l-.15-.1a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function initialsFromEmail(email?: string): string {
  const e = (email ?? "").trim();
  if (!e) return "?";
  const head = e.split("@")[0] ?? e;
  const parts = head.split(/[._-]+/).filter(Boolean);
  const first = parts[0]?.[0] ?? head[0] ?? "?";
  const second = parts.length > 1 ? parts[1]?.[0] : head.length > 1 ? head[1] : "";
  return (first + (second ?? "")).toUpperCase();
}

export function UserMenuDropdown({
  profilePath,
  onLogout,
  accentRingClass = "ring-indigo-200",
}: {
  profilePath: string;
  onLogout: () => void | Promise<void>;
  accentRingClass?: string;
}) {
  const user = useAppSelector((s) => s.auth.user);
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const initials = useMemo(() => initialsFromEmail(user?.email), [user?.email]);
  const displayName = useMemo(() => {
    if (!user?.email) return "Account";
    const head = user.email.split("@")[0] || user.email;
    return head.length > 0 ? head : user.email;
  }, [user?.email]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (panelRef.current?.contains(t)) return;
      if (btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        className="inline-flex items-center gap-2 rounded-lg p-2 text-slate-700 hover:bg-slate-100"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => setOpen((v) => !v)}
      >
        <span
          className={clsx(
            "inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white ring-4",
            accentRingClass
          )}
          aria-hidden
        >
          {initials}
        </span>
        <span className="hidden max-w-[10rem] truncate text-sm font-medium text-slate-900 sm:inline">{displayName}</span>
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500">
          <GearIcon className="h-[18px] w-[18px]" />
        </span>
      </button>

      {open ? (
        <div
          ref={panelRef}
          role="menu"
          aria-label="Account"
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          <div className="border-b border-slate-100 px-3 py-2">
            <div className="text-sm font-semibold text-slate-900">{displayName}</div>
            <div className="truncate text-xs text-slate-500">{user?.email}</div>
          </div>
          <div className="p-1">
            <Link
              to={profilePath}
              className="block rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
              onClick={() => setOpen(false)}
            >
              Profile
            </Link>
            <button
              type="button"
              className="w-full rounded-lg px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50"
              onClick={() => {
                setOpen(false);
                void onLogout();
              }}
            >
              Log out
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

