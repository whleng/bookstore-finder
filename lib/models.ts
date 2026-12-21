export type City = { id: string; slug: string; name: string; default_timezone: string };
export type Tag = { id: string; slug: string; category: string; label: string; emoji: string | null };
export type PublicationStatus = "draft" | "published" | "archived";
export type Shop = {
  id: string;
  city_id: string;
  slug: string;
  name: string;
  address: string | null;
  neighborhood: string | null;
  latitude: number | null;
  longitude: number | null;
  google_maps_url: string | null;
  description: string | null;
  website_url: string | null;
  social_links: Record<string, string> | null;
  opening_hours: Record<string, string> | null;
  operating_status: string;
  publication_status: PublicationStatus;
  public_source_url: string | null;
  last_verified_at: string | null;
  updated_at: string;
  city: City;
  bookstore_tags: { tag: Tag | null }[];
};
export type ShopPhoto = {
  id: string;
  alt_text: string;
  credit: string | null;
  public_path: string | null;
  sort_order: number;
  publication_status: PublicationStatus;
};
export type Spotlight = {
  headline: string; summary: string | null; story: string | null; byline: string | null;
};
export type ShopEvent = {
  id: string; title: string; venue_name: string | null; starts_at: string | null;
  venue_timezone: string; source_url: string | null; rsvp_url: string | null; event_status: string;
};
export const citySelect = "id,slug,name,default_timezone";
export const tagSelect = "id,slug,category,label,emoji";
export const shopSelect =
  "id,city_id,slug,name,address,neighborhood,latitude,longitude,google_maps_url,description,website_url,social_links,opening_hours,operating_status,publication_status,public_source_url,last_verified_at,updated_at," +
  `city:cities(${citySelect}),bookstore_tags(tag:tags(${tagSelect}))`;
export const draftBucket = "bookloop-drafts";
export const photoBucket = "bookloop-public";
export function profilePath(city: string, slug: string) {
  return `/bookstores/${encodeURIComponent(city)}/${encodeURIComponent(slug)}`;
}
export function webUrl(value: string | null | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
