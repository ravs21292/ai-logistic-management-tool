/**
 * Stock photos from Unsplash (https://unsplash.com/license) — free to use; attribution appreciated.
 * For production you can download these and serve from `/public` if you want zero third-party requests.
 */
export const MARKETING_IMAGES = {
  /** Port / containers — global freight movement */
  hero: "https://images.unsplash.com/photo-1494412574643-ff11b0a5c1c3?auto=format&fit=crop&w=1400&q=80",
  /**
   * Shippers (customers): warehouse / outbound ops — goods staged to move (distinct from road-truck shot).
   * Unsplash — forklift & pallets (free license).
   */
  shipper: "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=900&q=80",
  /**
   * Carriers: truck on the road — capacity, linehaul, trip execution (distinct from warehouse shot).
   * Unsplash: Mark Slomkowski — “a truck on the road” (Belfast Harbour; free license).
   */
  carrier: "https://images.unsplash.com/photo-1669416399531-0960b43ff7e0?auto=format&fit=crop&w=900&q=80",
} as const;

export const MARKETING_PHOTO_CREDIT = "Photos: Unsplash";
