import { Link, NavLink } from "react-router-dom";
import clsx from "clsx";
import { MARKETING_PHOTO_CREDIT } from "@/pages/marketing/marketingAssets";
import { btnPrimaryOrange, btnSecondary } from "@/lib/uiClasses";

const navLink = "text-sm font-medium text-slate-600 transition hover:text-slate-900";

export function MarketingShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight text-slate-900">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-orange-500 text-sm font-bold text-white">
              F
            </span>
            <span className="hidden sm:inline">Freight portal</span>
          </Link>
          <nav className="hidden items-center gap-8 md:flex" aria-label="Primary">
            <a href="/#features" className={navLink}>
              Features
            </a>
            <a href="/#participants" className={navLink}>
              Shippers &amp; carriers
            </a>
            <NavLink to="/contact" className={({ isActive }) => clsx(navLink, isActive && "text-orange-700")}>
              Contact
            </NavLink>
          </nav>
          <div className="flex shrink-0 items-center gap-2">
            <NavLink to="/contact" className={clsx(btnSecondary, "text-xs sm:text-sm")}>
              Contact
            </NavLink>
            <Link to="/login" className={clsx(btnPrimaryOrange, "text-xs sm:text-sm")}>
              Log in
            </Link>
          </div>
        </div>
      </header>

      {children}

      <footer className="mt-auto border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="font-semibold text-slate-900">Freight portal</p>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-600">
                Connect shippers and carriers with quotes, approvals, chat, and shipment tracking in one place.
              </p>
            </div>
            <div className="flex flex-wrap gap-8 text-sm">
              <div className="space-y-2">
                <p className="font-medium text-slate-900">Product</p>
                <ul className="space-y-1.5 text-slate-600">
                  <li>
                    <a href="/#features" className="hover:text-orange-700">
                      Features
                    </a>
                  </li>
                  <li>
                    <Link to="/login" className="hover:text-orange-700">
                      Log in
                    </Link>
                  </li>
                </ul>
              </div>
              <div className="space-y-2">
                <p className="font-medium text-slate-900">Company</p>
                <ul className="space-y-1.5 text-slate-600">
                  <li>
                    <Link to="/contact" className="hover:text-orange-700">
                      Contact us
                    </Link>
                  </li>
                </ul>
              </div>
            </div>
          </div>
          <p className="mt-8 border-t border-slate-100 pt-6 text-center text-xs text-slate-500">
            © {new Date().getFullYear()} Freight portal. {MARKETING_PHOTO_CREDIT}. Replace contact details with your own
            before launch.
          </p>
        </div>
      </footer>
    </div>
  );
}
