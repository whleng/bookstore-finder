import { parseMapsUrl } from "./google-maps";

export const operatingStatuses = ["unknown", "open", "temporarily_closed", "permanently_closed"] as const;

function field(form: FormData, key: string, limit: number) {
  const input = form.get(key);
  return typeof input === "string" ? input.trim().slice(0, limit) : "";
}
function coordinate(form: FormData, key: string, max: number) {
  const input = field(form, key, 20);
  if (!input) return null;
  const number = Number(input);
  if (!Number.isFinite(number) || Math.abs(number) > max) throw new Error("Invalid coordinates.");
  return number;
}
function labeledLines(input: string, links: boolean) {
  const result = Object.create(null) as Record<string, string>;
  for (const line of input.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const split = line.indexOf("=");
    const label = line.slice(0, split).trim();
    const value = line.slice(split + 1).trim();
    if (split <= 0 || !label || !value || (links && !isWebUrl(value))) {
      throw new Error(links ? "Use Label = https://… on each social link line." : "Use Day = Hours on each opening hours line.");
    }
    result[label] = value;
  }
  return result;
}
function isWebUrl(input: string) {
  try {
    return ["http:", "https:"].includes(new URL(input).protocol);
  } catch {
    return false;
  }
}
export function isId(input: string) {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input);
}
export function shopFields(form: FormData, existingSlug = "") {
  const name = field(form, "name", 150);
  const slug = existingSlug || (field(form, "slug", 120) || name)
    .toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120);
  const city_id = field(form, "city_id", 40);
  if (!name || !slug || !isId(city_id)) throw new Error("Enter a name, slug, and city.");
  const latitude = coordinate(form, "latitude", 90);
  const longitude = coordinate(form, "longitude", 180);
  if ((latitude === null) !== (longitude === null)) throw new Error("Enter both latitude and longitude or leave both blank.");
  const rawMapsUrl = form.get("google_maps_url");
  const mapsInput = typeof rawMapsUrl === "string" ? rawMapsUrl.trim() : "";
  const mapsUrl = mapsInput ? parseMapsUrl(mapsInput) : null;
  if (mapsInput && !mapsUrl) throw new Error("Enter a valid HTTPS Google Maps link.");
  if (mapsUrl && latitude === null) throw new Error("A Google Maps link requires coordinates.");
  const website_url = field(form, "website_url", 500) || null;
  const public_source_url = field(form, "public_source_url", 500) || null;
  if ((website_url && !isWebUrl(website_url)) || (public_source_url && !isWebUrl(public_source_url))) {
    throw new Error("Website and verification source must be HTTP or HTTPS links.");
  }
  const operating_status = operatingStatuses.find(status => status === field(form, "operating_status", 40)) ?? "unknown";
  const verified = field(form, "last_verified_at", 10);
  if (verified && (!/^\d{4}-\d{2}-\d{2}$/.test(verified) || !Number.isFinite(Date.parse(verified)))) {
    throw new Error("Enter a valid verification date.");
  }
  return {
    city_id, name, slug, latitude, longitude, google_maps_url: mapsUrl?.href ?? null, website_url, public_source_url, operating_status,
    address: field(form, "address", 400) || null,
    neighborhood: field(form, "neighborhood", 150) || null,
    description: field(form, "description", 12000) || null,
    social_links: labeledLines(field(form, "social_links", 3000), true),
    opening_hours: labeledLines(field(form, "opening_hours", 3000), false),
    last_verified_at: verified ? `${verified}T00:00:00Z` : null,
  };
}
