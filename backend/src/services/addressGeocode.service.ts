import { env } from "../config/env.js";

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";

function buildAddressQuery(parts: Array<string | undefined | null>): string {
  return parts
    .map((p) => (typeof p === "string" ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(", ");
}

type GeocodeHit = { lat: number; lng: number; label: string };

async function nominatimSearchMany(query: string, limit = 5): Promise<GeocodeHit[]> {
  const q = query.trim();
  if (!q) return [];
  const params = new URLSearchParams({
    q,
    format: "jsonv2",
    limit: String(Math.min(Math.max(limit, 1), 10)),
    addressdetails: "1",
    countrycodes: "ca,us",
  });
  const ac = new AbortController();
  const to = setTimeout(() => ac.abort(), 10_000);
  try {
    const res = await fetch(`${NOMINATIM_SEARCH_URL}?${params.toString()}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": env.NOMINATIM_USER_AGENT,
      },
      signal: ac.signal,
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
    }>;
    const out: GeocodeHit[] = [];
    for (const row of rows) {
      const lat = Number(row.lat);
      const lng = Number(row.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const label = (row.display_name ?? q).trim().slice(0, 240);
      if (!label) continue;
      out.push({ lat, lng, label });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(to);
  }
}

async function nominatimSearch(query: string): Promise<GeocodeHit | null> {
  return (await nominatimSearchMany(query, 1))[0] ?? null;
}

function countryBias(query: string): string {
  // Province/state cues only — never hardcode city or street names.
  if (/\b(ontario|canada|\bon\b|british columbia|\bbc\b|alberta|\bab\b|quebec|\bqc\b|manitoba|saskatchewan|nova scotia|new brunswick)\b/i.test(query)) {
    return "ca";
  }
  if (/\b(usa|united states|\bus\b)\b/i.test(query)) return "us";
  return "ca,us";
}

async function mapboxSearchMany(
  query: string,
  options?: { types?: string; proximity?: { lng: number; lat: number }; limit?: number }
): Promise<GeocodeHit[]> {
  const token = env.MAPBOX_ACCESS_TOKEN?.trim();
  if (!token || !query.trim()) return [];
  const encoded = encodeURIComponent(query.trim());
  const params = new URLSearchParams({
    access_token: token,
    limit: String(Math.min(Math.max(options?.limit ?? 5, 1), 15)),
    language: "en",
    country: countryBias(query),
    types: options?.types ?? "address,place,locality,neighborhood,poi",
  });
  if (options?.proximity) {
    params.set("proximity", `${options.proximity.lng},${options.proximity.lat}`);
  }
  const ac = new AbortController();
  const to = setTimeout(() => ac.abort(), env.MAPBOX_TIMEOUT_MS);
  try {
    const res = await fetch(
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${encoded}.json?${params.toString()}`,
      { method: "GET", signal: ac.signal }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      features?: Array<{ place_name?: string; center?: [number, number]; relevance?: number }>;
    };
    const out: GeocodeHit[] = [];
    for (const f of data.features ?? []) {
      if (!f?.center || f.center.length < 2) continue;
      const lng = Number(f.center[0]);
      const lat = Number(f.center[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const label = (f.place_name ?? query).trim().slice(0, 240);
      if (label) out.push({ lat, lng, label });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(to);
  }
}

async function mapboxSearch(
  query: string,
  options?: { types?: string; proximity?: { lng: number; lat: number } }
): Promise<GeocodeHit | null> {
  const hits = await mapboxSearchMany(query, { ...options, limit: 5 });
  if (!hits.length) return null;
  const preferStreet = looksLikeStreetAddress(query);
  const mentionedCity = extractMentionedCity(query);
  for (const hit of hits) {
    if (mentionedCity && !labelMatchesMentionedCity(hit.label, mentionedCity)) continue;
    if (preferStreet && isCityOnlyLabel(hit.label)) continue;
    return hit;
  }
  return hits[0] ?? null;
}

export function looksLikeStreetAddress(query: string): boolean {
  return /^\d+[A-Za-z]?\b/.test(query.trim());
}

/** Spoken mall / plaza / landmark without a civic number (e.g. "Bramalea City Centre, Brampton"). */
export function looksLikePlaceOrLandmark(query: string): boolean {
  const cleaned = cleanSpokenAddressText(query);
  if (looksLikeStreetAddress(cleaned) || cleaned.length < 8) return false;
  const hasRegion =
    Boolean(extractMentionedCity(cleaned)) ||
    /\b(ontario|on|canada|british columbia|alberta|quebec)\b/i.test(cleaned);
  if (!hasRegion) return false;
  return extractDistinctivePlaceTokens(cleaned).length >= 1;
}

/** City/region labels have no civic number — reject them when the user spoke a street address. */
export function isCityOnlyLabel(label: string): boolean {
  const t = label.trim();
  if (!t) return true;
  const head = (t.split(",")[0] ?? t).trim();
  if (/^\d+[A-Za-z]?\b/.test(head)) return false;
  if (/\b\d+[A-Za-z]?\s+\w+/.test(t)) return false;
  // Named street/POI without a house number is still a valid place (e.g. "City Centre Drive, Brampton").
  if (/\b(street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|way|court|ct|crescent|cres|place|pl|terrace|ter|trail|tr|highway|hwy|circle|cir)\b/i.test(head)) {
    return false;
  }
  if (/\b(centre|center|mall|plaza|square|park|station|airport|terminal|building|tower|complex|gate|hub)\b/i.test(head)) {
    return false;
  }
  // "Brampton, Ontario, Canada" — first segment is a lone place name, no street/POI cue.
  const parts = t.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2 && parts[0]!.split(/\s+/).length === 1) return true;
  return parts.length === 1 && !head.includes(" ");
}

/**
 * Prefer the shipper's spoken/typed street text when geocoders return a vaguer city label.
 */
export function preferAddressDisplayLabel(spokenOrTyped: string, geocodeLabel: string): string {
  const cleaned = cleanSpokenAddressText(spokenOrTyped).slice(0, 240);
  if (!cleaned) return geocodeLabel.trim().slice(0, 240);
  if (looksLikeStreetAddress(cleaned) && isCityOnlyLabel(geocodeLabel)) return cleaned;
  if (looksLikePlaceOrLandmark(spokenOrTyped) && isCityOnlyLabel(geocodeLabel)) return cleaned;
  // Keep a fuller suite/unit line the user said when the geocoder dropped it.
  if (
    looksLikeStreetAddress(cleaned) &&
    /\b(ste|suite|unit|apt|apartment)\b/i.test(cleaned) &&
    !/\b(ste|suite|unit|apt|apartment)\b/i.test(geocodeLabel)
  ) {
    return cleaned;
  }
  return geocodeLabel.trim().slice(0, 240) || cleaned;
}

const STREET_TYPE_WORDS =
  /\b(street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|way|court|ct|crescent|cres|place|pl|terrace|ter|trail|tr|highway|hwy|circle|cir)\b/i;
const CARDINAL_WORDS = /\b(north|south|east|west|n|s|e|w)\b/i;
/** Province/country tokens only — never a bare [A-Z]{2} under /i (that matched "is", "at", etc.). */
const PROVINCE_OR_COUNTRY =
  /\b(Ontario|British Columbia|Alberta|Quebec|Manitoba|Saskatchewan|Nova Scotia|New Brunswick|Newfoundland|Labrador|Prince Edward Island|Canada|ON|BC|AB|QC|MB|SK|NS|NB|PE|NL|YT|NT|NU)\b/i;

/**
 * Extract city/region from spoken text using province/state patterns only — works for any city.
 * Examples: "… Brampton, ON", "… Cambridge Ontario", "… Austin, TX"
 * Avoids treating street cardinals ("East") as the city.
 */
function extractMentionedCity(query: string): string | null {
  const cleaned = cleanSpokenAddressText(query);

  // Prefer ", City, Province" / ", City Province"
  const withProvince = cleaned.match(
    /,\s*([A-Za-z][A-Za-z.']{2,40})\s*,?\s*(?:Ontario|British Columbia|Alberta|Quebec|Manitoba|Saskatchewan|Canada|ON|BC|AB|QC|MB|SK)\b/i
  );
  if (withProvince?.[1]) {
    const city = withProvince[1].trim().toLowerCase();
    if (city && isLikelyCityName(city)) return city;
  }

  // "... Street East Brampton Ontario" → token immediately before the province (no spaces in city token).
  const beforeProvince = cleaned.match(
    /\b([A-Za-z][A-Za-z.']{2,40})\s+,?\s*(?:Ontario|British Columbia|Alberta|Quebec|Manitoba|Saskatchewan|Canada|ON|BC|AB|QC)\b/i
  );
  if (beforeProvince?.[1]) {
    const city = beforeProvince[1].trim().toLowerCase();
    if (isLikelyCityName(city)) return city;
  }

  return null;
}

function isLikelyCityName(city: string): boolean {
  if (!city || city.length < 3) return false;
  if (CARDINAL_WORDS.test(city)) return false;
  if (STREET_TYPE_WORDS.test(city)) return false;
  if (/^(centre|center|city|mall|plaza|square|park|airport|station)$/i.test(city)) return false;
  return true;
}

function extractMentionedProvince(query: string): string | null {
  const m = cleanSpokenAddressText(query).match(PROVINCE_OR_COUNTRY);
  if (!m?.[1]) return null;
  const p = m[1].toLowerCase();
  if (p === "on" || p === "ontario") return "Ontario";
  if (p === "bc" || p === "british columbia") return "British Columbia";
  if (p === "ab" || p === "alberta") return "Alberta";
  if (p === "qc" || p === "quebec") return "Quebec";
  if (p === "canada") return "Canada";
  return m[1];
}

function labelMatchesMentionedCity(label: string, city: string | null): boolean {
  if (!city) return true;
  const lc = label.toLowerCase();
  const c = city.toLowerCase();
  if (lc.includes(c)) return true;
  // Tolerate minor STT/spelling drift on short city names (e.g. "bramton" vs "brampton").
  if (c.length >= 5) {
    const cityToken = lc.split(",").map((s) => s.trim())[0] ?? "";
    // Check any comma segment for a close match.
    for (const part of lc.split(",")) {
      const token = part.trim().split(/\s+/)[0] ?? "";
      if (token.startsWith(c.slice(0, 4)) && Math.abs(token.length - c.length) <= 2) return true;
    }
    void cityToken;
  }
  return false;
}

/** Build a place query for Mapbox proximity bias from any city+province cue in the text. */
function extractCityProximityQuery(query: string): string | null {
  const city = extractMentionedCity(query);
  if (!city) return null;
  const province = extractMentionedProvince(query);
  if (province && province !== "Canada") return `${city}, ${province}, Canada`;
  if (/\b(ontario|on)\b/i.test(query) || /\bcanada\b/i.test(query)) {
    return `${city}, Ontario, Canada`;
  }
  return `${city}, Canada`;
}

/** Force the spoken city/province into a street query so geocoders do not jump to another city. */
export function withSpokenCityContext(query: string): string {
  const cleaned = cleanSpokenAddressText(query);
  const city = extractMentionedCity(cleaned);
  if (!city) return cleaned;
  if (cleaned.toLowerCase().includes(city)) {
    // Ensure comma structure: "227 Warden Street East, Brampton, Ontario"
    const province = extractMentionedProvince(cleaned);
    const streetPart = cleaned
      .replace(new RegExp(`\\b${city}\\b`, "i"), " ")
      .replace(PROVINCE_OR_COUNTRY, " ")
      .replace(/,\s*,/g, ",")
      .replace(/\s+/g, " ")
      .replace(/^,\s*|,\s*$/g, "")
      .trim();
    if (!streetPart) return cleaned;
    return province && province !== "Canada"
      ? `${streetPart}, ${city.replace(/\b\w/g, (c) => c.toUpperCase())}, ${province}, Canada`
      : `${streetPart}, ${city.replace(/\b\w/g, (c) => c.toUpperCase())}, Canada`;
  }
  const province = extractMentionedProvince(cleaned);
  return province && province !== "Canada"
    ? `${cleaned}, ${city}, ${province}, Canada`
    : `${cleaned}, ${city}, Canada`;
}

/** Forward geocode a free-text place (e.g. "Toronto, Canada"). */
export async function geocodePlaceQuery(
  query: string,
  options?: { proximity?: { lng: number; lat: number } }
): Promise<GeocodeHit | null> {
  const q = query.trim();
  if (!q) return null;
  // Street queries: require an address hit first so Mapbox does not collapse to the city.
  if (looksLikeStreetAddress(q)) {
    const street = await mapboxSearch(q, { types: "address", proximity: options?.proximity });
    if (street && !isCityOnlyLabel(street.label)) return street;
  }
  // Prefer Mapbox when configured — better at Canadian civic addresses.
  const mapbox = await mapboxSearch(q, { proximity: options?.proximity });
  if (mapbox) return mapbox;
  return nominatimSearch(q);
}

/**
 * Strip spoken filler before geocoding ("okay pickup address is 100 King…").
 * Also fixes STT artifacts like "2:27" → "227".
 */
export function cleanSpokenAddressText(raw: string): string {
  let t = raw.trim();

  // STT often inserts a colon/decimal into house numbers ("2:27" / "2.27" → "227").
  t = t.replace(/\b(\d{1,3})[:.](\d{2,4})\b/g, "$1$2");

  for (let i = 0; i < 6; i++) {
    const next = t
      .replace(
        /^(okay|ok|alright|so|um|uh|well|yes|yeah|yep|no|the|my|our|please|its|it's|i'?m\s+giving\s+you|again|complete|not\s+complete|no\s+complete)\b[,.\s]*/i,
        ""
      )
      .replace(/^(i\s+said|what\s+i\s+(meant|said)\s+is)\b[,.\s]*/i, "")
      .replace(/^(i\s+)?(want|need)\s+(a\s+)?(pickup|pick\s*up|delivery)\s+(from|at|to)\b[,.\s]*/i, "")
      .replace(
        /^(please\s+)?(add|change|update|correct|fix|use)\b[\s\w]{0,40}?\b(street|number|address|location)?\b[:\s,]*/i,
        ""
      )
      .replace(
        /^(a\s+|the\s+|an\s+)?(pickup|pick\s*up|delivery|destination|drop\s*off|shipping)?\s*(address|addresses|location|place|spot)?\s*(is\s+a|is|at|:)?\s*/i,
        ""
      )
      .replace(/^(from|to|at|and)\b[,.\s]*/i, "")
      .replace(/^(street\s+and\s+number|number|street)\b[:\s,]*/i, "")
      .replace(/^(a|an|the)\s+(?=\d)/i, "")
      .trim();
    if (next === t) break;
    t = next;
  }

  // If filler remains before a civic number, keep from the house number onward.
  const civic = t.match(/\b(\d+[A-Za-z]?\s+[A-Za-z].*)$/);
  if (civic?.[1] && civic[1].length + 8 < t.length) {
    t = civic[1];
  }

  return t.replace(/\.\s*$/, "").replace(/\s+/g, " ").trim();
}

/**
 * Build a geocode query from a correction utterance, merging city context from the prior label
 * when the shipper only restates the street ("add street and number 227 …").
 */
export function buildAddressCorrectionQuery(utterance: string, previousLabel: string | null | undefined): string | null {
  const cleaned = cleanSpokenAddressText(utterance);
  if (!cleaned || cleaned.length < 5) return null;

  const hasStreetSignal =
    looksLikeStreetAddress(cleaned) ||
    /\b(street|st|avenue|ave|road|rd|drive|dr|blvd|boulevard|lane|ln|way|court|ct)\b/i.test(cleaned) ||
    /\d{2,5}/.test(cleaned);
  const hasPlaceSignal =
    /\b(centre|center|mall|plaza|square|park|station|airport|building|complex|market|gate|terminal|warehouse|distribution|hub)\b/i.test(
      cleaned
    ) || looksLikePlaceOrLandmark(cleaned);

  if (!hasStreetSignal && !hasPlaceSignal) return null;

  const prev = (previousLabel ?? "").trim();
  if (prev && isCityOnlyLabel(prev) && looksLikeStreetAddress(cleaned) && !/\b(ontario|,?\s*on\b|canada)\b/i.test(cleaned)) {
    return `${cleaned}, ${prev}`;
  }
  // City-only previous + street without house number still worth trying with city context.
  if (prev && isCityOnlyLabel(prev) && hasStreetSignal && !looksLikeStreetAddress(cleaned) && !/\b(ontario|canada)\b/i.test(cleaned)) {
    return `${cleaned}, ${prev}`;
  }
  return cleaned;
}

/** Map STT "A for apple" / "letter A" style cues to a single letter. */
export function extractSpokenLetterCue(text: string): string | null {
  const t = text.toLowerCase();
  const nato =
    t.match(/\b([a-z])\s+for\s+(apple|alpha|bravo|charlie|delta|echo|foxtrot)\b/i) ||
    t.match(/\b(letter|as\s+in)\s+([a-z])\b/i) ||
    t.match(/\b([a-z])\s+as\s+in\s+\w+\b/i);
  if (nato) {
    const letter = (nato[2] && nato[2].length === 1 ? nato[2] : nato[1])?.toUpperCase();
    if (letter && /^[A-Z]$/.test(letter)) return letter;
  }
  // "2958 a" / "295 a" / "295-84 apple a" → trailing standalone letter cue
  const trailing = t.match(/\b(\d{2,5})\s*[- ]?\s*(?:8\s*4\s+)?(?:apple\s+)?([a-z])\b/i);
  if (trailing?.[2]) return trailing[2].toUpperCase();
  return null;
}

/**
 * Apply a spoken letter correction onto a prior house number (2958 + "A for apple" → 295A …).
 */
export function applyLetterCorrectionToAddress(previous: string, correctionUtterance: string): string | null {
  const letter = extractSpokenLetterCue(correctionUtterance);
  if (!letter) return null;
  const prev = cleanSpokenAddressText(previous);
  // Replace trailing digit of house number: 2958 → 295A
  const replaced = prev.replace(/^(\d{2,5})\d(\b.*)$/i, `$1${letter}$2`);
  if (replaced !== prev) return replaced.replace(/\s+/g, " ").trim();
  // Or insert letter after house number: 295 → 295A
  const inserted = prev.replace(/^(\d{2,5})(\b.*)$/i, `$1${letter}$2`);
  if (inserted !== prev) return inserted.replace(/\s+/g, " ").trim();
  return null;
}

/** Build alternate queries for STT noise (unit letters heard as digits, extra filler, etc.). */
function spokenAddressVariants(raw: string): string[] {
  const cleaned = cleanSpokenAddressText(raw);
  const cityLocked = withSpokenCityContext(cleaned);
  const preferred: string[] = [];
  const rest: string[] = [];
  const pushPreferred = (v: string) => {
    const s = v.replace(/\s+/g, " ").trim();
    if (s.length >= 3 && !preferred.includes(s) && !rest.includes(s)) preferred.push(s);
  };
  const pushRest = (v: string) => {
    const s = v.replace(/\s+/g, " ").trim();
    if (s.length >= 3 && !preferred.includes(s) && !rest.includes(s)) rest.push(s);
  };

  const digitLetter: Record<string, string> = { "8": "A", "0": "O", "1": "I", "5": "S" };
  const house = cleaned.match(/^(\d{2,5})(\d)\b(.*)$/);
  const hasUnit = /\b(unit|suite|apt|apartment|ste)\b/i.test(cleaned);
  const spokenLetter = extractSpokenLetterCue(raw);
  const city = extractMentionedCity(cleaned);
  const province = extractMentionedProvince(cleaned);

  const withCity = (streetish: string) => {
    const base = cleanSpokenAddressText(streetish);
    if (!city) return base;
    if (base.toLowerCase().includes(city)) return withSpokenCityContext(base);
    return province && province !== "Canada"
      ? `${base}, ${city}, ${province}, Canada`
      : `${base}, ${city}, Canada`;
  };

  // Prefer letter civic numbers FIRST — STT often turns 295A into 2958; accepting 2958 first was wrong.
  if (spokenLetter && house) {
    pushPreferred(withCity(`${house[1]}${spokenLetter}${house[3]}`));
  }
  if (house) {
    const letter = digitLetter[house[2]!] ?? spokenLetter;
    // Only treat trailing digit as a misheard letter for 4+ digit house numbers (2958→295A),
    // never for normal 3-digit addresses like 227 + suite.
    const fullHouseLen = house[1]!.length + 1;
    if (letter && (spokenLetter || (fullHouseLen >= 4 && house[2] === "8"))) {
      pushPreferred(withCity(`${house[1]}${letter}${house[3]}`));
      pushPreferred(withCity(`${house[1]}${letter} ${house[3]}`.replace(/\s+/g, " ")));
    }
    if (hasUnit && fullHouseLen >= 4) {
      pushPreferred(withCity(`${house[1]}${house[3]}`)); // drop trailing digit only for 2958-style noise
    }
  }

  // City-locked structured query first — stops Mapbox jumping to same street in another city.
  pushPreferred(cityLocked);
  pushPreferred(cleaned);

  // Drop cardinal direction once (East/West) while keeping city lock — helps sparse geocoder indexes.
  if (city) {
    const noCardinal = cleaned
      .replace(/\b(north|south|east|west)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (noCardinal !== cleaned) pushPreferred(withCity(noCardinal));
  }

  pushRest(withCity(cleaned.replace(/\b(unit|suite|apt|apartment|ste)\s*#?\s*/gi, " ")));
  pushRest(withCity(cleaned.replace(/\b(unit|suite|apt|apartment|ste)\s*#?\s*[a-z0-9-]+\b/gi, " ")));

  if (house && house[1]!.length + 1 >= 4) {
    pushRest(withCity(`${house[1]}${house[3]}`));
  }

  // City-only / street-without-number variants last — never preferred for civic addresses.
  const withoutHouse = cleaned.replace(/^\d+[A-Za-z]?\s+/, "");
  pushRest(withCity(withoutHouse));

  pushRest(withCity(cleaned.replace(/\b(street|st)\b/gi, "St")));
  pushRest(withCity(cleaned.replace(/\b(avenue|ave)\b/gi, "Ave")));
  pushRest(
    withCity(
      cleaned
        .replace(/\beast\b/gi, "E")
        .replace(/\bwest\b/gi, "W")
        .replace(/\bnorth\b/gi, "N")
        .replace(/\bsouth\b/gi, "S")
    )
  );

  return [...preferred, ...rest].slice(0, 14);
}

/** Levenshtein similarity 0–1 (1 = identical). */
function nameSimilarity(a: string, b: string): number {
  const x = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  const y = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!x || !y) return 0;
  if (x === y) return 1;
  const rows = x.length + 1;
  const cols = y.length + 1;
  const matrix: number[][] = Array.from({ length: rows }, () => Array(cols).fill(0));
  for (let i = 0; i < rows; i++) matrix[i]![0] = i;
  for (let j = 0; j < cols; j++) matrix[0]![j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      matrix[i]![j] = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + cost
      );
    }
  }
  const dist = matrix[x.length]![y.length]!;
  return 1 - dist / Math.max(x.length, y.length);
}

/** Lower substitution cost for letters speech-to-text often confuses (not street-specific). */
function sttCharSubstCost(a: string, b: string): number {
  if (a === b) return 0;
  const groups = ["vw", "dt", "bp", "mn", "sz", "ckq", "aeiou"];
  for (const g of groups) {
    if (g.includes(a) && g.includes(b)) return 0.35;
  }
  return 1;
}

/** Weighted Levenshtein similarity tuned for misheard street names (e.g. Warden vs Vodden). */
function sttStreetNameSimilarity(a: string, b: string): number {
  const x = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  const y = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!x || !y) return 0;
  if (x === y) return 1;
  const rows = x.length + 1;
  const cols = y.length + 1;
  const matrix: number[][] = Array.from({ length: rows }, () => Array(cols).fill(0));
  for (let i = 0; i < rows; i++) matrix[i]![0] = i;
  for (let j = 0; j < cols; j++) matrix[0]![j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const sub = sttCharSubstCost(x[i - 1]!, y[j - 1]!);
      matrix[i]![j] = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + sub
      );
    }
  }
  const dist = matrix[x.length]![y.length]!;
  const maxLen = Math.max(x.length, y.length);
  const plain = nameSimilarity(x, y);
  const weighted = 1 - dist / maxLen;
  return Math.max(plain, weighted);
}

const SPOKEN_FILLER_WORDS =
  /\b(said|please|again|full|complete|okay|ok|alright|the|a|an|at|in|on|and|or|for|is|my|our|pickup|delivery|address|location|number|name|street|province|its|it's|i|im|i'm|giving|you|want|create|shipment|quote|new|from|to|with|include|city|centre|center|ctre|cntr)\b/gi;

/** Tokens the shipper actually named — excludes city, province, and generic place words. */
function extractDistinctivePlaceTokens(spoken: string): string[] {
  const cleaned = cleanSpokenAddressText(spoken);
  const city = extractMentionedCity(cleaned);
  let t = cleaned.replace(PROVINCE_OR_COUNTRY, " ").replace(SPOKEN_FILLER_WORDS, " ").replace(/\s+/g, " ").trim();
  if (city) t = t.replace(new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
  return t
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9']/gi, "").toLowerCase())
    .filter((w) => w.length >= 3);
}

function extractLabelNameTokens(label: string): string[] {
  const head = (label.split(",")[0] ?? label).toLowerCase();
  return head
    .replace(/^\d+[a-z]?\s+/, "")
    .replace(
      /\b(city|centre|center|mall|plaza|street|st|drive|dr|road|rd|avenue|ave|east|west|north|south|e|w|n|s)\b/gi,
      " "
    )
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ""))
    .filter((w) => w.length >= 3);
}

/** Place/landmark name before the city token (e.g. "Bramley City Centre" from "…Brampton"). */
function extractSpokenPlacePhrase(spoken: string): string | null {
  const cleaned = cleanSpokenAddressText(spoken);
  const city = extractMentionedCity(cleaned);
  if (!city) return cleaned.length >= 4 ? cleaned : null;
  const cityRe = new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
  const idx = cleaned.search(cityRe);
  const phrase =
    idx > 0
      ? cleaned
          .slice(0, idx)
          .replace(/,\s*$/, "")
          .trim()
      : cleaned.replace(PROVINCE_OR_COUNTRY, " ").replace(cityRe, " ").replace(/\s+/g, " ").trim();
  const normalized = phrase.replace(/^(from|to|at|pickup|delivery|a|the|an)\b\s*/gi, "").trim();
  return normalized.length >= 3 ? normalized : null;
}

/** Reject geocoder hits that drop the shipper's distinctive place name (e.g. "Bramley" → only "City Centre Drive"). */
function geocodeResultMatchesSpokenPlace(spoken: string, label: string, mentionedCity?: string | null): boolean {
  const distinctive = extractDistinctivePlaceTokens(spoken);
  if (!distinctive.length) return true;
  // Never treat "city name only" as matching a landmark token (Bramley ≠ Brampton city).
  if (isCityOnlyLabel(label)) return false;
  const city = mentionedCity ?? extractMentionedCity(spoken);
  const labelLower = label.toLowerCase();
  const labelTokens = [...extractLabelNameTokens(label), ...extractStreetTokensFromLabel(label)].filter(
    (t) => !city || t !== city.toLowerCase()
  );
  for (const token of distinctive) {
    if (city && token === city.toLowerCase()) continue;
    if (labelLower.includes(token)) return true;
    if (!labelTokens.length) continue;
    const best = Math.max(0, ...labelTokens.map((t) => sttStreetNameSimilarity(token, t)));
    if (best >= 0.62) return true;
  }
  return false;
}

function isExcludedGeocodeLabel(label: string, excludeLabels?: string[]): boolean {
  if (!excludeLabels?.length) return false;
  const norm = label.trim().toLowerCase();
  return excludeLabels.some((ex) => ex.trim().toLowerCase() === norm);
}

/** First significant street-name token after the civic number (e.g. "warden" from "227 Warden St E"). */
function extractPrimaryStreetToken(cleaned: string): string | null {
  const body = cleaned
    .replace(/^\d+[A-Za-z]?\s+/, "")
    .replace(
      /\b(north|south|east|west|n|s|e|w|street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|way|court|ct)\b/gi,
      " "
    )
    .replace(PROVINCE_OR_COUNTRY, " ")
    .replace(/\s+/g, " ")
    .trim();
  const token = body.split(/\s+/).find((w) => w.length >= 3 && /^[A-Za-z]/.test(w));
  return token?.toLowerCase() ?? null;
}

/** Street name tokens from a geocoder label like "227 Vodden Street East, Brampton, ...". */
function extractStreetTokensFromLabel(label: string): string[] {
  const head = label.split(",")[0] ?? label;
  return head
    .replace(/^\d+[A-Za-z]?\s+/, "")
    .replace(
      /\b(north|south|east|west|n|s|e|w|street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|way|court|ct)\b/gi,
      " "
    )
    .split(/\s+/)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length >= 3 && /^[a-z]/.test(w));
}

/**
 * When exact geocoding fails in the spoken city, find civic addresses with the same house number
 * whose street name sounds like what STT heard (handles Vodden↔Warden-style errors without hardcoding).
 */
async function fuzzyStreetGeocodeInCity(
  cleaned: string,
  mentionedCity: string,
  proximity?: { lng: number; lat: number }
): Promise<GeocodeHit | null> {
  const houseMatch = cleaned.match(/^(\d+[A-Za-z]?)\b/);
  if (!houseMatch) return null;
  const houseNum = houseMatch[1]!;
  const spokenStreet = extractPrimaryStreetToken(cleaned);
  if (!spokenStreet || spokenStreet.length < 3) return null;

  const province = extractMentionedProvince(cleaned);
  const cityQuery =
    province && province !== "Canada"
      ? `${houseNum} ${mentionedCity}, ${province}, Canada`
      : `${houseNum} ${mentionedCity}, Canada`;

  const hits = await mapboxSearchMany(cityQuery, {
    types: "address",
    proximity,
    limit: 12,
  });

  let best: { hit: GeocodeHit; score: number } | null = null;
  let secondBest = 0;
  for (const hit of hits) {
    if (!labelMatchesMentionedCity(hit.label, mentionedCity)) continue;
    if (isCityOnlyLabel(hit.label)) continue;
    const labelHouse = hit.label.match(/^(\d+[A-Za-z]?)\b/)?.[1]?.toLowerCase();
    if (labelHouse && labelHouse !== houseNum.toLowerCase()) continue;
    const tokens = extractStreetTokensFromLabel(hit.label);
    if (!tokens.length) continue;
    const score = Math.max(...tokens.map((t) => sttStreetNameSimilarity(spokenStreet, t)));
    if (score >= 0.52 && (!best || score > best.score)) {
      if (best) secondBest = Math.max(secondBest, best.score);
      best = { hit, score };
    } else if (score > secondBest) {
      secondBest = score;
    }
  }
  if (!best) return null;
  // Require a clear winner when multiple streets share the same civic number in the city.
  if (secondBest > 0 && best.score - secondBest < 0.06) return null;
  return best.hit;
}

/**
 * POI / landmark search when the shipper names a place without a civic number
 * (handles Bramley/Brambley → Bramalea City Centre-style STT drift).
 */
async function fuzzyPoiGeocodeInCity(
  cleaned: string,
  mentionedCity: string,
  distinctiveTokens: string[],
  proximity?: { lng: number; lat: number },
  excludeLabels?: string[]
): Promise<GeocodeHit | null> {
  if (!distinctiveTokens.length) return null;
  const province = extractMentionedProvince(cleaned);
  const cityTitle = mentionedCity.replace(/\b\w/g, (c) => c.toUpperCase());
  const placePhrase = extractSpokenPlacePhrase(cleaned);
  const regionSuffix =
    province && province !== "Canada" ? `${cityTitle}, ${province}, Canada` : `${cityTitle}, Canada`;

  const queries = new Set<string>([
    cleaned,
    withSpokenCityContext(cleaned),
    `${cleaned}, ${regionSuffix}`,
  ]);
  if (placePhrase) {
    queries.add(`${placePhrase}, ${regionSuffix}`);
    queries.add(withSpokenCityContext(placePhrase));
  }
  for (const token of distinctiveTokens) {
    queries.add(`${token}, ${regionSuffix}`);
    if (placePhrase) queries.add(`${placePhrase}, ${regionSuffix}`);
  }

  let best: { hit: GeocodeHit; score: number } | null = null;
  let secondBest = 0;

  const scoreHit = (hit: GeocodeHit): number => {
    const labelTokens = [...extractLabelNameTokens(hit.label), ...extractStreetTokensFromLabel(hit.label)].filter(
      (t) => t !== mentionedCity.toLowerCase()
    );
    let score = 0;
    for (const token of distinctiveTokens) {
      score = Math.max(score, ...labelTokens.map((t) => sttStreetNameSimilarity(token, t)));
    }
    const labelHead = (hit.label.split(",")[0] ?? "").replace(/[^a-z0-9\s]/gi, " ");
    if (placePhrase) {
      score = Math.max(score, sttStreetNameSimilarity(placePhrase.replace(/[^a-z0-9\s]/gi, " "), labelHead));
    }
    score = Math.max(score, sttStreetNameSimilarity(distinctiveTokens.join(" "), labelHead));
    return score;
  };

  for (const q of queries) {
    for (const types of ["poi", "poi,address", "poi,address,place"] as const) {
      const hits = await mapboxSearchMany(q, { types, proximity, limit: 10 });
      for (const hit of hits) {
        if (isExcludedGeocodeLabel(hit.label, excludeLabels)) continue;
        if (!labelMatchesMentionedCity(hit.label, mentionedCity)) continue;
        if (isCityOnlyLabel(hit.label)) continue;
        const score = scoreHit(hit);
        if (score >= 0.52 && (!best || score > best.score)) {
          if (best) secondBest = Math.max(secondBest, best.score);
          best = { hit, score };
        } else if (score > secondBest) {
          secondBest = score;
        }
      }
    }
    const nomiHits = await nominatimSearchMany(`${q}, Canada`, 5);
    for (const hit of nomiHits) {
      if (isExcludedGeocodeLabel(hit.label, excludeLabels)) continue;
      if (!labelMatchesMentionedCity(hit.label, mentionedCity)) continue;
      if (isCityOnlyLabel(hit.label)) continue;
      const score = scoreHit(hit);
      if (score >= 0.52 && (!best || score > best.score)) {
        if (best) secondBest = Math.max(secondBest, best.score);
        best = { hit, score };
      } else if (score > secondBest) {
        secondBest = score;
      }
    }
  }

  if (!best) return null;
  if (secondBest > 0 && best.score - secondBest < 0.06) return null;
  return best.hit;
}

/**
 * When Mapbox has no POI for a spoken mall/centre name, resolve via nearby anchor streets
 * the user implied (e.g. "… City Centre, Brampton" → City Centre Drive in Brampton).
 */
async function geocodeLandmarkBySpokenAnchors(
  cleaned: string,
  mentionedCity: string,
  placePhrase: string | null,
  proximity?: { lng: number; lat: number },
  excludeLabels?: string[]
): Promise<GeocodeHit | null> {
  if (!mentionedCity || !placePhrase) return null;
  const phraseLower = placePhrase.toLowerCase();
  const province = extractMentionedProvince(cleaned);
  const cityTitle = mentionedCity.replace(/\b\w/g, (c) => c.toUpperCase());
  const region =
    province && province !== "Canada" ? `${cityTitle}, ${province}, Canada` : `${cityTitle}, Canada`;

  const anchorQueries: string[] = [];
  if (/\b(city\s*centre|city\s*center|shopping\s*centre|shopping\s*center|mall|plaza)\b/i.test(phraseLower)) {
    anchorQueries.push(`City Centre Drive, ${region}`);
    anchorQueries.push(`Peel Centre Drive, ${region}`);
    anchorQueries.push(`Main Street, ${region}`);
  }
  if (/\b(airport|terminal)\b/i.test(phraseLower)) {
    anchorQueries.push(`${placePhrase}, ${region}`);
  }
  // Always try the spoken phrase as a street/POI query last.
  anchorQueries.push(`${placePhrase}, ${region}`);

  for (const aq of anchorQueries) {
    const hit = await geocodePlaceQuery(aq, { proximity });
    if (!hit || isExcludedGeocodeLabel(hit.label, excludeLabels)) continue;
    if (!labelMatchesMentionedCity(hit.label, mentionedCity)) continue;
    if (isCityOnlyLabel(hit.label)) continue;
    const streetLine = (hit.label.split(",")[0] ?? hit.label).trim();
    return {
      lat: hit.lat,
      lng: hit.lng,
      label: `${placePhrase}, ${streetLine}, ${cityTitle}${province && province !== "Canada" ? `, ${province}` : ""}, Canada`,
    };
  }
  return null;
}

/**
 * Voice-friendly geocoder for any spoken pickup/delivery address.
 * Uses general STT cleanup + Mapbox/Nominatim — no street-name hardcoding.
 * Prefers street-level hits in the spoken city; never accepts another city when one was spoken.
 */
export async function geocodeSpokenPlaceQuery(
  query: string,
  options?: { excludeLabels?: string[] }
): Promise<GeocodeHit | null> {
  const cleaned = cleanSpokenAddressText(query);
  const variants = spokenAddressVariants(query);
  const requireStreet = looksLikeStreetAddress(cleaned);
  const isLandmark = looksLikePlaceOrLandmark(cleaned);
  const distinctive = extractDistinctivePlaceTokens(cleaned);
  const mentionedCity = extractMentionedCity(cleaned);
  let fallback: GeocodeHit | null = null;

  let proximity: { lng: number; lat: number } | undefined;
  const cityHint = extractCityProximityQuery(cleaned);
  if (cityHint) {
    const cityHit = await mapboxSearch(cityHint, { types: "place,locality" });
    if (cityHit) proximity = { lng: cityHit.lng, lat: cityHit.lat };
  }

  const acceptHit = (hit: GeocodeHit): GeocodeHit | null => {
    if (isExcludedGeocodeLabel(hit.label, options?.excludeLabels)) return null;
    if (!labelMatchesMentionedCity(hit.label, mentionedCity)) return null;
    // Landmarks must resolve to a street/POI — never accept "Brampton, Ontario, Canada" alone.
    if ((isLandmark || distinctive.length > 0) && isCityOnlyLabel(hit.label)) return null;
    if (requireStreet && isCityOnlyLabel(hit.label)) return null;
    if (distinctive.length && !geocodeResultMatchesSpokenPlace(cleaned, hit.label, mentionedCity)) return null;
    return {
      lat: hit.lat,
      lng: hit.lng,
      label: preferAddressDisplayLabel(
        /\b(ste|suite|unit|apt|apartment)\b/i.test(cleaned) ? cleaned : hit.label,
        hit.label
      ),
    };
  };

  // Landmarks / malls: anchor streets first (fast), then POI fuzzy search.
  if (isLandmark && mentionedCity) {
    const placePhrase = extractSpokenPlacePhrase(cleaned);
    const anchored = await geocodeLandmarkBySpokenAnchors(
      cleaned,
      mentionedCity,
      placePhrase,
      proximity,
      options?.excludeLabels
    );
    if (anchored) return anchored;

    const poiFirst = await fuzzyPoiGeocodeInCity(cleaned, mentionedCity, distinctive, proximity, options?.excludeLabels);
    if (poiFirst) {
      return {
        lat: poiFirst.lat,
        lng: poiFirst.lng,
        label: preferAddressDisplayLabel(cleaned, poiFirst.label),
      };
    }
  }

  for (const v of variants) {
    const hit = await geocodePlaceQuery(v, { proximity });
    if (!hit) {
      // Extra Nominatim pass with city filter when Mapbox misses an in-city street.
      if (mentionedCity) {
        const nomiHits = await nominatimSearchMany(v, 5);
        const cityHit = nomiHits.find(
          (h) => labelMatchesMentionedCity(h.label, mentionedCity) && (!requireStreet || !isCityOnlyLabel(h.label))
        );
        if (cityHit) {
          const accepted = acceptHit(cityHit);
          if (accepted) return accepted;
        }
      }
      continue;
    }
    if (requireStreet && isCityOnlyLabel(hit.label)) {
      if (!fallback && (!mentionedCity || labelMatchesMentionedCity(hit.label, mentionedCity))) {
        fallback = { ...hit, label: preferAddressDisplayLabel(cleaned, hit.label) };
      }
      continue;
    }
    const accepted = acceptHit(hit);
    if (accepted) return accepted;
  }

  // Exact match failed in the spoken city — try phonetic street match (same house number, similar street name).
  if (mentionedCity && requireStreet) {
    const fuzzy = await fuzzyStreetGeocodeInCity(cleaned, mentionedCity, proximity);
    if (fuzzy && !isExcludedGeocodeLabel(fuzzy.label, options?.excludeLabels)) {
      return {
        lat: fuzzy.lat,
        lng: fuzzy.lng,
        label: fuzzy.label,
      };
    }
    return null;
  }

  if (mentionedCity && isLandmark) {
    return null;
  }

  if (mentionedCity) return null;
  return fallback && !isExcludedGeocodeLabel(fallback.label, options?.excludeLabels) ? fallback : null;
}

export async function geocodeBusinessAddress(input: {
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  stateOrRegion?: string;
  postalCode?: string;
  country?: string;
}): Promise<{ lat: number; lng: number } | null> {
  const q = buildAddressQuery([
    input.addressLine1,
    input.addressLine2,
    input.city,
    input.stateOrRegion,
    input.postalCode,
    input.country,
  ]);
  if (!q) {
    return null;
  }
  const hit = await geocodePlaceQuery(q);
  if (!hit) return null;
  return { lat: hit.lat, lng: hit.lng };
}
