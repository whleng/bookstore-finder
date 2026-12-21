import type { Metadata, Viewport } from "next";
import { publicDb } from "@/lib/supabase";
import EventFinder, { type PublicEvent } from "./event-finder";

export const metadata: Metadata = {
  title: { absolute: "Upcoming Book Events — bookloop" },
};
export const viewport: Viewport = { themeColor: "#fff9ee" };

export default async function EventsPage() {
  let publicEvents: PublicEvent[] = [];

  try {
    const db = publicDb();
    const { data, error } = await db
      .from("events")
      .select("id,title,venue_name,starts_at,source_url,rsvp_url,event_type,city:cities(slug,name),bookstore:bookstores(name,neighborhood)")
      .eq("publication_status", "published")
      .eq("event_status", "scheduled")
      .gte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true });

    if (!error) {
      publicEvents = (data ?? []).flatMap(row => {
        const city = Array.isArray(row.city) ? row.city[0] : row.city;
        const store = Array.isArray(row.bookstore) ? row.bookstore[0] : row.bookstore;
        const citySlug = typeof city?.slug === "string" ? city.slug : "";
        const validCities = ["singapore", "new-york", "chicago"] as const;
        if (!validCities.includes(citySlug as typeof validCities[number])) return [];
        if (!row.starts_at || typeof row.event_type !== "string") return [];
        const validTypes = ["author-events", "book-clubs", "readings", "poetry-open-mic", "kids-storytime", "workshops", "community-fundraisers", "other"] as const;
        if (!validTypes.includes(row.event_type as typeof validTypes[number])) return [];
        return [{
          id: row.id,
          city: citySlug as "singapore" | "new-york" | "chicago",
          store: typeof store?.name === "string" ? store.name : row.venue_name || "Bookstore event",
          neighborhood: typeof store?.neighborhood === "string" ? store.neighborhood : "",
          title: row.title,
          type: row.event_type as "author-events" | "book-clubs" | "readings" | "poetry-open-mic" | "kids-storytime" | "workshops" | "community-fundraisers" | "other",
          startsAt: row.starts_at,
          sourceUrl: row.source_url,
          rsvpUrl: row.rsvp_url,
        }];
      });
    }
  } catch {
    publicEvents = [];
  }
  return (
    <div className="events-page" style={{ display: "contents" }}>
      <aside className="prototype-banner" aria-label="Prototype data notice">
        <span className="prototype-badge">Prototype</span>
        <span>These are fictional sample events for exploring the date filters—not real listings.</span>
      </aside>

      <section className="events-hero" aria-labelledby="events-title">
        <div className="events-hero-copy">
          <p className="eyebrow"><span className="eyebrow-dot"></span> On the calendar</p>
          <h1 id="events-title">Find a <span>bookish event.</span></h1>
          <p className="intro-copy">Readings, book clubs, signings, and other reasons to leave the house with a tote bag.</p>
          <a className="primary-link" href="#event-list">Find an event <span aria-hidden="true">↓</span></a>
        </div>
        <div className="events-hero-doodle" aria-hidden="true">
          <svg viewBox="0 0 240 210" role="presentation">
            <path className="doodle-spark doodle-spark-one" d="M37 39v18m-9-9h18" />
            <path className="doodle-spark doodle-spark-two" d="M204 49v14m-7-7h14" />
            <path className="doodle-calendar-shadow" d="M48 54h133a12 12 0 0 1 12 12v105a12 12 0 0 1-12 12H48a12 12 0 0 1-12-12V66a12 12 0 0 1 12-12Z" />
            <path className="doodle-calendar-paper" d="M52 48h125a12 12 0 0 1 12 12v105a12 12 0 0 1-12 12H52a12 12 0 0 1-12-12V60a12 12 0 0 1 12-12Z" />
            <path className="doodle-calendar-top" d="M40 70V60a12 12 0 0 1 12-12h125a12 12 0 0 1 12 12v10Z" />
            <path className="doodle-ring" d="M75 41v18m67-18v18" />
            <path className="doodle-grid" d="M62 91h16m12 0h16m12 0h16m12 0h16M62 113h16m12 0h16m12 0h16m12 0h16M62 135h16m12 0h16m12 0h16" />
            <path className="doodle-mark" d="m148 129 7 7 14-17" />
            <path className="doodle-book" d="m152 151 20-6 15 9v35l-15-9-20 6-16-9v-35Z" />
            <path className="doodle-book-line" d="m152 151 1 35m20-41v35m-34-21 13 7 20-6" />
            <path className="doodle-spark doodle-spark-three" d="m31 149 5 5m0-5-5 5" />
          </svg>
        </div>
      </section>

      <EventFinder publicEvents={publicEvents} />

      <section className="about event-about">
        <div>
          <p className="eyebrow">Have an upcoming bookstore event?</p>
          <a className="primary-link" href="/events/submit">Submit an event <span aria-hidden="true">↗</span></a>
        </div>
      </section>
    </div>
  );
}
