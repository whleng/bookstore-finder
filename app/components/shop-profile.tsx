import Link from "next/link";
import { profilePath, webUrl, type Shop, type ShopEvent, type Spotlight } from "@/lib/models";
import BookMap from "./leaflet-map";

export type ProfilePhoto = { url: string; alt: string; credit: string | null };
function displayEventTime(event: ShopEvent) {
  if (!event.starts_at) return "Time to be announced";
  try {
    return `${new Intl.DateTimeFormat("en", {
      dateStyle: "medium", timeStyle: "short", timeZone: event.venue_timezone,
    }).format(new Date(event.starts_at))} (${event.venue_timezone})`;
  } catch {
    return "Time to be announced";
  }
}
export default function ShopProfile({ shop, photos = [], spotlight, events = [], preview = false }: {
  shop: Shop;
  photos?: ProfilePhoto[];
  spotlight?: Spotlight | null;
  events?: ShopEvent[];
  preview?: boolean;
}) {
  const website = webUrl(shop.website_url);
  const map = shop.latitude !== null && shop.longitude !== null ? [{
    id: shop.id, name: shop.name, lat: shop.latitude, lng: shop.longitude,
    href: preview ? undefined : profilePath(shop.city.slug, shop.slug),
  }] : [];
  const directions = map[0]
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${map[0].lat},${map[0].lng}`)}`
    : undefined;
  const hours = Object.entries(shop.opening_hours ?? {}).filter(([, value]) => typeof value === "string");
  const social = Object.entries(shop.social_links ?? {}).flatMap(([label, value]) => {
    const url = typeof value === "string" ? webUrl(value) : undefined;
    return url ? [{ label, url }] : [];
  });
  return <article className="bl-profile">
    <header className="bl-hero">
      <p className="bl-eyebrow">{shop.city.name}{shop.neighborhood ? ` · ${shop.neighborhood}` : ""}</p>
      <h1>{shop.name}</h1>
      {shop.operating_status !== "open" && <p>{shop.operating_status.replaceAll("_", " ")}</p>}
      <div className="store-tags">{shop.bookstore_tags.flatMap(({ tag }) => tag ? [
        <span key={tag.id} className="store-tag">{tag.emoji} {tag.label}</span>,
      ] : [])}</div>
    </header>
    {photos.length > 0 && <div className="bl-photos">{photos.map(photo =>
      <figure key={photo.url}>
        <img src={photo.url} alt={photo.alt} loading="lazy" />
        {photo.credit && <figcaption>{photo.credit}</figcaption>}
      </figure>
    )}</div>}
    {shop.description && <p className="bl-preserve">{shop.description}</p>}
    {!preview && <p><Link href={`/contact?listing=${encodeURIComponent(shop.id)}`}>Suggest a listing correction</Link></p>}
    <section>
      <h2>Plan a visit</h2>
      <p>{shop.address || "Address not listed"}</p>
      {hours.length > 0 && <dl>{hours.map(([day, times]) => <div key={day}><dt>{day}</dt><dd>{times}</dd></div>)}</dl>}
      <p className="bl-actions">
        {directions && <a href={directions}>Directions</a>}
        {website && <a href={website}>Website</a>}
        {social.map(({ label, url }) => <a key={label} href={url}>{label}</a>)}
      </p>
      <BookMap points={map} />
    </section>
    {spotlight && <section className="bl-panel">
      <p className="bl-eyebrow">Meet the owner</p>
      <h2>{spotlight.headline}</h2>
      {spotlight.summary && <p>{spotlight.summary}</p>}
      {spotlight.story && <p className="bl-preserve">{spotlight.story}</p>}
      {spotlight.byline && <p>By {spotlight.byline}</p>}
    </section>}
    {events.length > 0 && <section>
      <h2>Upcoming events</h2>
      <ul className="bl-list">{events.map(event => {
        const link = webUrl(event.rsvp_url) || webUrl(event.source_url);
        return <li className="bl-card" key={event.id}>
          <h3>{event.title}</h3>
          <p>{displayEventTime(event)}{event.venue_name ? ` · ${event.venue_name}` : ""}</p>
          {event.event_status !== "scheduled" && <p>{event.event_status.replaceAll("_", " ")}</p>}
          {link && <a href={link}>Event details</a>}
        </li>;
      })}</ul>
    </section>}
  </article>;
}
