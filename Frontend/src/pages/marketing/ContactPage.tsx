import { FormEvent, useState } from "react";
import { MarketingShell } from "@/pages/marketing/MarketingShell";
import { cardSurface, fieldInput, fieldLabel } from "@/lib/uiClasses";

/** Replace with your real support address before launch. */
const CONTACT_EMAIL = "support@yourcompany.com";

export function ContactPage() {
  const [sentHint, setSentHint] = useState(false);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const org = String(data.get("org") ?? "").trim();
    const topic = String(data.get("topic") ?? "").trim();
    const message = String(data.get("message") ?? "").trim();
    const subject = encodeURIComponent(`[Freight portal] ${topic || "Contact"}`);
    const body = encodeURIComponent(
      [`Name: ${name || "—"}`, `Organization: ${org || "—"}`, "", message || "(no message)"].join("\n")
    );
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
    setSentHint(true);
  }

  return (
    <MarketingShell>
      <main className="flex-1">
        <div className="border-b border-slate-200 bg-gradient-to-b from-white to-slate-50 py-12 sm:py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Contact us</h1>
            <p className="mt-3 max-w-2xl text-slate-600 leading-relaxed">
              Questions about onboarding, pricing, or a pilot? Send a note using the form below. It opens your email
              client with a pre-filled message — no data is stored on this static page until you send mail yourself.
            </p>
          </div>
        </div>

        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="grid gap-10 lg:grid-cols-5">
            <div className={cardSurface + " p-6 lg:col-span-3"}>
              <h2 className="text-lg font-semibold text-slate-900">Write to us</h2>
              <p className="mt-1 text-sm text-slate-500">Messages go to {CONTACT_EMAIL} (update in code when you deploy).</p>
              <form onSubmit={onSubmit} className="mt-6 space-y-4">
                <div>
                  <label className={fieldLabel} htmlFor="contact-name">
                    Name
                  </label>
                  <input id="contact-name" name="name" type="text" autoComplete="name" className={fieldInput} />
                </div>
                <div>
                  <label className={fieldLabel} htmlFor="contact-org">
                    Organization
                  </label>
                  <input id="contact-org" name="org" type="text" autoComplete="organization" className={fieldInput} />
                </div>
                <div>
                  <label className={fieldLabel} htmlFor="contact-topic">
                    Topic
                  </label>
                  <input
                    id="contact-topic"
                    name="topic"
                    type="text"
                    placeholder="e.g. Demo, carrier onboarding, API"
                    className={fieldInput}
                  />
                </div>
                <div>
                  <label className={fieldLabel} htmlFor="contact-message">
                    Message
                  </label>
                  <textarea
                    id="contact-message"
                    name="message"
                    rows={5}
                    required
                    className={fieldInput + " resize-y"}
                    placeholder="How can we help?"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-md bg-orange-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-orange-700 sm:w-auto"
                >
                  Open email draft
                </button>
              </form>
              {sentHint && (
                <p className="mt-4 text-sm text-slate-600">
                  If your mail app did not open, copy {CONTACT_EMAIL} and paste your message manually.
                </p>
              )}
            </div>

            <aside className="space-y-6 lg:col-span-2">
              <div className={cardSurface + " p-6"}>
                <h2 className="text-lg font-semibold text-slate-900">Direct</h2>
                <dl className="mt-4 space-y-3 text-sm">
                  <div>
                    <dt className="font-medium text-slate-500">Email</dt>
                    <dd>
                      <a href={`mailto:${CONTACT_EMAIL}`} className="text-orange-700 hover:underline">
                        {CONTACT_EMAIL}
                      </a>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Hours</dt>
                    <dd className="text-slate-700">Monday–Friday, 9:00–17:00 (your timezone)</dd>
                  </div>
                </dl>
              </div>
              <div className="rounded-lg border border-indigo-100 bg-indigo-50/80 p-6 text-sm text-indigo-950">
                <p className="font-medium">Already a user?</p>
                <p className="mt-2 leading-relaxed text-indigo-900/90">
                  For account lockouts or in-app issues, contact your organization&apos;s administrator first — they manage
                  users and carrier profiles in the admin portal.
                </p>
              </div>
            </aside>
          </div>
        </div>
      </main>
    </MarketingShell>
  );
}
