import { Link } from "react-router-dom";
import clsx from "clsx";
import { MarketingShell } from "@/pages/marketing/MarketingShell";
import { MARKETING_IMAGES } from "@/pages/marketing/marketingAssets";
import { btnPrimaryOrange, btnSecondary, cardSurface } from "@/lib/uiClasses";

const features = [
  {
    title: "Quote to contract",
    body: "Shippers request quotes; carriers respond with pricing and terms. Compare offers and lock in the load you want.",
  },
  {
    title: "In-thread chat",
    body: "Keep negotiation and clarifications on the quote so nothing gets lost between email threads.",
  },
  {
    title: "Shipment lifecycle",
    body: "From approval through pickup, in transit, and delivery — both sides stay aligned on status.",
  },
  {
    title: "Role-based portals",
    body: "Administrators, shippers, and carriers each get a focused workspace with the actions that matter to them.",
  },
];

export function MarketingHomePage() {
  return (
    <MarketingShell>
      <main>
        <section className="border-b border-slate-200 bg-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:items-center lg:py-20">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-orange-600">Freight &amp; shipping</p>
              <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-[2.5rem] lg:leading-tight">
                Run quotes, carriers, and trips from one platform
              </h1>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
                Freight portal helps logistics teams coordinate between shippers who need capacity and carriers who want
                steady loads — with structured quotes, messaging, and tracking instead of scattered spreadsheets.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/login" className={btnPrimaryOrange + " px-5 py-2.5 text-base"}>
                  Log in to your portal
                </Link>
                <a href="/#features" className={btnSecondary + " px-5 py-2.5 text-base"}>
                  See how it works
                </a>
              </div>
            </div>
            <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-slate-200 shadow-lg shadow-slate-900/10 sm:aspect-[5/3] lg:min-h-[280px]">
              <img
                src={MARKETING_IMAGES.hero}
                alt="Shipping containers at a port representing freight movement"
                width={1400}
                height={933}
                className="absolute inset-0 h-full w-full object-cover"
                decoding="async"
                fetchPriority="high"
              />
            </div>
          </div>
        </section>

        <section id="features" className="scroll-mt-20 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-center text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">What you can do</h2>
            <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">
              Built for small and mid-sized freight operations that outgrow phone tags but do not need a full TMS overhaul
              on day one.
            </p>
            <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {features.map((f) => (
                <li key={f.title} className={clsx(cardSurface, "p-5")}>
                  <h3 className="text-base font-semibold text-slate-900">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          id="participants"
          className="scroll-mt-20 border-y border-slate-200 bg-gradient-to-b from-slate-50 to-white py-16 sm:py-20"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-center text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Shippers &amp; carriers — one workflow
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">
              Same product, two perspectives: customers publish loads and pick a partner; carriers bid capacity and run the
              trip. You each sign in once; your role opens the right menus. Below is a single overview — not two separate
              marketing pages.
            </p>

            <div className="mt-12 grid gap-8 lg:grid-cols-2">
              <article className={clsx(cardSurface, "overflow-hidden p-0")}>
                <div className="relative aspect-[16/10] border-b border-slate-100">
                  <img
                    src={MARKETING_IMAGES.shipper}
                    alt="Warehouse and outbound freight — shipper perspective"
                    width={900}
                    height={560}
                    className="absolute inset-0 h-full w-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/80 to-transparent px-4 py-3">
                    <p className="text-sm font-semibold text-white">Shippers (customers)</p>
                  </div>
                </div>
                <div className="space-y-3 p-5 text-sm text-slate-600">
                  <p>
                    Create quote requests, compare carrier deal requests, approve one carrier, then track pickup through
                    delivery — with quote-scoped chat so your team stays aligned.
                  </p>
                </div>
              </article>

              <article className={clsx(cardSurface, "overflow-hidden p-0")}>
                <div className="relative aspect-[16/10] border-b border-slate-100">
                  <img
                    src={MARKETING_IMAGES.carrier}
                    alt="Truck on the road — carrier perspective"
                    width={900}
                    height={560}
                    className="absolute inset-0 h-full w-full object-cover"
                    loading="lazy"
                    decoding="async"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/80 to-transparent px-4 py-3">
                    <p className="text-sm font-semibold text-white">Carriers (trucking partners)</p>
                  </div>
                </div>
                <div className="space-y-3 p-5 text-sm text-slate-600">
                  <p>
                    Browse open quotes, submit deal requests with price and truck details, then execute awarded loads —
                    start trip, mark delivered — so shippers see live status without chasing calls.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="border-t border-slate-200 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 py-16 text-white sm:py-20">
          <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Ready to open the app?</h2>
            <p className="mt-4 text-slate-300 leading-relaxed">
              Use the account your organization created. Administrators manage customers and carriers; shippers and carriers
              sign in to their own dashboards.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                to="/login"
                className="inline-flex items-center justify-center rounded-md bg-orange-500 px-6 py-2.5 text-sm font-semibold text-white hover:bg-orange-400"
              >
                Go to login
              </Link>
              <Link
                to="/contact"
                className="inline-flex items-center justify-center rounded-md border border-white/30 px-6 py-2.5 text-sm font-medium text-white hover:bg-white/10"
              >
                Contact us
              </Link>
            </div>
          </div>
        </section>
      </main>
    </MarketingShell>
  );
}
