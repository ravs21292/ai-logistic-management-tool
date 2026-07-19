/** Shared tokens for Carrier & Shipper portals — aligned with Admin density (smaller type, sharper corners). */

export const cardSurface = "rounded-lg border border-slate-200 bg-white shadow-sm";

/** Slightly tighter than default Tailwind forms to match admin list/detail screens */
export const fieldLabel = "block text-xs font-medium text-slate-600";

export const fieldInput =
  "mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400";

export const btnPrimaryOrange =
  "inline-flex items-center justify-center rounded-md bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700";

export const btnPrimaryTeal =
  "inline-flex items-center justify-center rounded-md bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700";

export const btnSecondary =
  "inline-flex items-center justify-center rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50";

export const linkAccentOrange = "text-sm font-medium text-orange-700 hover:underline";

export const linkAccentTeal = "text-sm font-medium text-teal-700 hover:underline";

const aiGlowBase =
  "relative transition-all duration-300 before:pointer-events-none before:absolute before:-inset-1 before:-z-10 before:rounded-lg before:blur-md";

/** Attention glow for AI actions (teal accent). */
export const aiGlowTeal =
  `${aiGlowBase} shadow-[0_0_0_1px_rgba(13,148,136,0.22),0_0_20px_rgba(13,148,136,0.38)] before:bg-teal-400/35`;

/** Attention glow for AI actions (orange accent). */
export const aiGlowOrange =
  `${aiGlowBase} shadow-[0_0_0_1px_rgba(234,88,12,0.22),0_0_20px_rgba(234,88,12,0.38)] before:bg-orange-400/35`;

/** Horizontal scroll on small viewports; avoids clipping wide tables/status chips (use with min-w on `<table>`). */
export const responsiveDataTableShell =
  "overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm sm:rounded-xl";

/** Minimum table width so columns (e.g. status badges) are not crushed before scroll appears */
export const responsiveDataTableMin = "min-w-[42rem] w-full text-left text-sm";

/** Narrower tables (fewer columns) */
export const responsiveDataTableMinCompact = "min-w-[32rem] w-full text-left text-sm";
