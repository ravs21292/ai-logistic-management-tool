import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { useAppSelector } from "@/app/hooks";
import { NotificationBellDropdown } from "@/components/NotificationBellDropdown";
import { NotificationBellLink } from "@/components/NotificationBellLink";
import { UserMenuDropdown } from "@/components/UserMenuDropdown";

function HamburgerIcon({ open }: { open: boolean }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-6 w-6"
      aria-hidden
    >
      {open ? (
        <>
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </>
      ) : (
        <>
          <path d="M4 6h16" />
          <path d="M4 12h16" />
          <path d="M4 18h16" />
        </>
      )}
    </svg>
  );
}

function SidebarNavBlock({
  upperBrand,
  upperBrandClassName,
  showDropdownHeader,
  nav,
  onLogout,
  onNavigate,
}: {
  upperBrand: string;
  upperBrandClassName: string;
  showDropdownHeader: boolean;
  nav: ReactNode;
  onLogout: () => void | Promise<void>;
  onNavigate?: () => void;
}) {
  const user = useAppSelector((s) => s.auth.user);
  return (
    <>
      {!showDropdownHeader ? (
        <div className="border-b border-slate-200 px-4 py-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className={clsx("text-xs font-semibold uppercase tracking-wide", upperBrandClassName)}>{upperBrand}</div>
              <div className="mt-1 truncate text-sm text-slate-600">{user?.email}</div>
              <div className="text-xs text-slate-400">{user?.role}</div>
            </div>
          </div>
        </div>
      ) : null}
      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2" onClick={onNavigate}>
        {nav}
      </nav>
      {!showDropdownHeader ? (
        <div className="border-t border-slate-100 p-2">
          <button
            type="button"
            onClick={() => void onLogout()}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            Log out
          </button>
        </div>
      ) : null}
    </>
  );
}

function PortalLogoMark({ kind }: { kind: "carrier" | "customer" | "admin" }) {
  const stroke =
    kind === "carrier" ? "text-orange-700" : kind === "customer" ? "text-teal-700" : "text-indigo-700";
  return (
    <span
      className={clsx(
        "inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white shadow-sm",
        stroke
      )}
      aria-hidden
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 7h11v10H3z" />
        <path d="M14 10h4l3 3v4h-7z" />
        <path d="M7 17a1 1 0 1 0 2 0a1 1 0 0 0-2 0" />
        <path d="M16 17a1 1 0 1 0 2 0a1 1 0 0 0-2 0" />
      </svg>
    </span>
  );
}

/**
 * Desktop: fixed left sidebar. Mobile: top bar + hamburger drawer (nav + bell duplicated in drawer).
 */
export function ResponsiveSidebarLayout({
  upperBrand,
  upperBrandClassName,
  notificationsPath,
  notificationCount,
  bellAccentClassName,
  notificationRole,
  profilePath,
  showDropdownHeader = false,
  nav,
  onLogout,
  children,
  mainClassName,
}: {
  upperBrand: string;
  upperBrandClassName: string;
  notificationsPath: string;
  notificationCount: number;
  bellAccentClassName: string;
  notificationRole: "admin" | "customer" | "carrier";
  profilePath?: string;
  /**
   * When enabled (carrier/customer), show bell dropdown + user menu in header.
   * Admin layout remains unchanged unless explicitly enabled.
   */
  showDropdownHeader?: boolean;
  nav: ReactNode;
  onLogout: () => void | Promise<void>;
  children: ReactNode;
  /** Extra classes on `<main>` (e.g. admin uses slightly larger base text). */
  mainClassName?: string;
}) {
  const user = useAppSelector((s) => s.auth.user);
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobile = useCallback(() => setMobileOpen(false), []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMobile();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, closeMobile]);

  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  const desktopSidebar = (
    <SidebarNavBlock
      key="desktop-nav"
      upperBrand={upperBrand}
      upperBrandClassName={upperBrandClassName}
      showDropdownHeader={showDropdownHeader}
      nav={nav}
      onLogout={onLogout}
    />
  );

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900 antialiased">
      {/* Full-width header (spans sidebar + content) */}
      <header className="sticky top-0 z-40 flex w-full items-center gap-2 border-b border-slate-200 bg-white px-2 py-1.5 shadow-sm sm:px-3 sm:py-2">
          <button
            type="button"
            className="inline-flex min-h-[2.75rem] min-w-[2.75rem] items-center justify-center rounded-lg p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
          >
            <HamburgerIcon open={false} />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <PortalLogoMark kind={notificationRole} />
            <div className="min-w-0">
              <div className={clsx("truncate text-sm font-semibold tracking-tight", upperBrandClassName)}>{upperBrand}</div>
              <div className="truncate text-xs text-slate-500">{user?.email}</div>
            </div>
          </div>
          {showDropdownHeader && (notificationRole === "carrier" || notificationRole === "customer") ? (
            <>
              <NotificationBellDropdown
                kind={notificationRole}
                count={notificationCount}
                accentClass={bellAccentClassName}
                viewAllPath={notificationsPath}
              />
              {profilePath ? (
                <UserMenuDropdown
                  profilePath={profilePath}
                  onLogout={onLogout}
                  accentRingClass={notificationRole === "carrier" ? "ring-orange-200" : "ring-teal-200"}
                />
              ) : null}
            </>
          ) : (
            <>
              <NotificationBellLink to={notificationsPath} count={notificationCount} accentClass={bellAccentClassName} />
              {showDropdownHeader && profilePath ? (
                <UserMenuDropdown
                  profilePath={profilePath}
                  onLogout={onLogout}
                  accentRingClass={notificationRole === "carrier" ? "ring-orange-200" : "ring-teal-200"}
                />
              ) : null}
            </>
          )}
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop sidebar */}
        <aside className="hidden min-h-0 w-56 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
          {desktopSidebar}
        </aside>

        {/* Main content */}
        <main
          className={clsx(
            "min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pb-6 sm:pt-6 md:px-8 md:pb-8 md:pt-8",
            mainClassName ?? "text-sm leading-relaxed sm:leading-snug"
          )}
        >
          <div className="mx-auto w-full max-w-[min(100%,var(--app-content-max))]">{children}</div>
        </main>
      </div>

      {/* Mobile drawer (now under full-width header) */}
      <div
        className={clsx("fixed inset-0 z-50 lg:hidden", mobileOpen ? "pointer-events-auto" : "pointer-events-none")}
        aria-hidden={!mobileOpen}
      >
        <button
          type="button"
          className={clsx(
            "absolute inset-0 bg-slate-900/40 transition-opacity duration-200",
            mobileOpen ? "opacity-100" : "opacity-0"
          )}
          aria-label="Close menu"
          onClick={closeMobile}
        />
        <aside
          className={clsx(
            "absolute left-0 top-0 flex h-full w-[min(20rem,88vw)] max-w-full flex-col border-r border-slate-200 bg-white shadow-xl transition-transform duration-200 ease-out",
            mobileOpen ? "translate-x-0" : "-translate-x-full"
          )}
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
            <span className="text-sm font-semibold text-slate-800">Menu</span>
            <button
              type="button"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Close menu"
              onClick={closeMobile}
            >
              <HamburgerIcon open />
            </button>
          </div>
          <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2" onClick={closeMobile}>
            {nav}
          </nav>
          <div className="border-t border-slate-100 p-2">
            <button
              type="button"
              onClick={() => {
                closeMobile();
                void onLogout();
              }}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
            >
              Log out
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
