import type { Metadata, Viewport } from "next";
import EventFinder from "./event-finder";

export const metadata: Metadata = {
  title: { absolute: "Upcoming Book Events — bookloop" },
};
export const viewport: Viewport = { themeColor: "#fff9ee" };

export default function EventsPage() {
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

      <EventFinder />

      <section className="about event-about">
        <div>
          <p className="eyebrow">Have a favorite bookstore event?</p>
          <p className="about-copy">The prototype shows how city and date discovery could work. Event details should eventually link to the bookstore or original event source.</p>
        </div>
      </section>
    </div>
  );
}
