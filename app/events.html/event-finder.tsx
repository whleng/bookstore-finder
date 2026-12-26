"use client";

import { useEffect, useState } from "react";
import { cities, eventTypeLabels, sampleEvents, type City, type EventType, type SampleEvent } from "./sample-events";

export type PublicEvent = {
  id: string;
  city: City;
  store: string;
  neighborhood: string;
  title: string;
  type: EventType;
  startsAt: string;
  sourceUrl: string | null;
  rsvpUrl: string | null;
};

const datePresets = [
  ["all", "Any date"],
  ["7", "Next 7 days"],
  ["30", "This month"],
] as const;

type DateRange = (typeof datePresets)[number][0];

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateAfter(today: Date, days: number) {
  const date = new Date(today);
  date.setDate(date.getDate() + days);
  return date;
}

function rangeEndDate(today: Date, range: DateRange) {
  if (range === "all") return null;
  if (range === "30") return new Date(today.getFullYear(), today.getMonth() + 1, 0);
  return dateAfter(today, 7);
}

function eventDateLabel(date: Date) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

function PublicEventCard({ event, date }: { event: PublicEvent; date: Date }) {
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
  return <article className="event-card">
    <div className="event-date-tile"><span>{eventDateLabel(date)}</span><strong>{time}</strong></div>
    <div className="event-card-copy">
      <div className="event-card-meta">
        <div className="event-kind-tags">
          <span className="event-kind" data-event-type={event.type}>{eventTypeLabels[event.type]}</span>
        </div>
      </div>
      <h3>{event.title}</h3>
      <p className="event-venue">{event.store} <span>·</span> {event.neighborhood}, {cities[event.city]}</p>
      {(event.sourceUrl || event.rsvpUrl) && <p className="event-venue">
        {event.sourceUrl && <a href={event.sourceUrl} target="_blank" rel="noreferrer">Event page</a>}
        {event.sourceUrl && event.rsvpUrl && " · "}
        {event.rsvpUrl && <a href={event.rsvpUrl} target="_blank" rel="noreferrer">RSVP</a>}
      </p>}
    </div>
    <span className="event-card-arrow" aria-hidden="true">↗</span>
  </article>;
}

function EventCard({ event, date }: { event: SampleEvent; date: Date }) {
  return (
    <article className="event-card">
      <div className="event-date-tile"><span>{eventDateLabel(date)}</span><strong>{event.time}</strong></div>
      <div className="event-card-copy">
        <div className="event-card-meta">
          <div className="event-kind-tags">
            {event.types.map((type, index) => (
              <span key={type} className="event-kind" data-event-type={type}>
                {index === 0 ? `${event.emoji} ` : ""}{eventTypeLabels[type]}
              </span>
            ))}
          </div>
          <span className="sample-stamp">SAMPLE</span>
        </div>
        <h3>{event.title}</h3>
        <p className="event-venue">{event.store} <span>·</span> {event.neighborhood}, {cities[event.city]}</p>
      </div>
      <span className="event-card-arrow" aria-hidden="true">↗</span>
    </article>
  );
}

export default function EventFinder({ publicEvents = [] }: { publicEvents?: PublicEvent[] }) {
  const [today, setToday] = useState<Date | null>(null);
  const [city, setCity] = useState<City | "all">("all");
  const [activeRange, setActiveRange] = useState<DateRange>("all");
  const [specificDate, setSpecificDate] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<EventType[]>([]);

  // Start with the visitor's local calendar day, just as the static page does.
  useEffect(() => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    setToday(date);
  }, []);

  const end = today ? rangeEndDate(today, activeRange) : null;
  const publicEventRows = today ? publicEvents
    .filter((event) => city === "all" || event.city === city)
    .filter((event) => selectedTypes.length === 0 || selectedTypes.includes(event.type))
    .map((event) => ({ event, date: new Date(event.startsAt) }))
    .filter(({ date }) => specificDate ? dateKey(date) === specificDate : !end || date <= end)
    .sort((a, b) => a.date.getTime() - b.date.getTime()) : [];
  const sampleEventRows = today && !publicEvents.length ? sampleEvents
    .filter((event) => city === "all" || event.city === city)
    .filter((event) => selectedTypes.length === 0 || event.types.some((type) => selectedTypes.includes(type)))
    .map((event) => ({ event, date: dateAfter(today, event.daysFromNow) }))
    .filter(({ date }) => specificDate ? dateKey(date) === specificDate : !end || date <= end)
    .sort((a, b) => a.date.getTime() - b.date.getTime()) : [];
  const events = publicEvents.length ? publicEventRows : sampleEventRows;

  return (
    <section className="event-finder" id="event-list" aria-labelledby="event-finder-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Make a little plan</p>
          <h2 id="event-finder-title">Upcoming events.</h2>
        </div>
        <p className="city-hint" id="event-count" aria-live="polite">
          {events && `${events.length} ${publicEvents.length ? "event" : "sample event"}${events.length === 1 ? "" : "s"}`}
        </p>
      </div>

      <div className="event-filters">
        <label className="event-city-filter" htmlFor="event-city">
          <span>City</span>
          <select id="event-city" value={city} onChange={(event) => setCity(event.currentTarget.value as City | "all")}>
            <option value="all">All three cities</option>
            {Object.entries(cities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>

        <div className="date-filter">
          <span className="filter-label">When</span>
          <div className="date-presets" role="group" aria-label="Filter events by date">
            {datePresets.map(([range, label]) => (
              <button key={range} className="date-chip" type="button" data-range={range}
                aria-pressed={!specificDate && activeRange === range}
                onClick={() => {
                  setActiveRange(range);
                  setSpecificDate("");
                }}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="event-date-filter" htmlFor="specific-date">
          <span>Or pick a day</span>
          <input id="specific-date" type="date" min={today ? dateKey(today) : undefined}
            value={specificDate} onChange={(event) => {
              setSpecificDate(event.currentTarget.value);
              setActiveRange("all");
            }} />
        </label>

        <div className="event-type-filter">
          <span className="filter-label" id="event-type-label">Event type</span>
          <div className="event-type-options" role="group" aria-labelledby="event-type-label">
            <button className="event-type-chip" type="button" data-event-type="all"
              aria-pressed={selectedTypes.length === 0} onClick={() => setSelectedTypes([])}>Any type</button>
            {Object.entries(eventTypeLabels).map(([key, label]) => {
              const type = key as EventType;
              return (
                <button key={type} className="event-type-chip" type="button" data-event-type={type}
                  aria-pressed={selectedTypes.includes(type)}
                  onClick={() => setSelectedTypes((types) => types.includes(type)
                    ? types.filter((selected) => selected !== type)
                    : [...types, type])}>
                  {label}
                </button>
              );
            })}
          </div>
          <p className="event-type-hint">Match any selected type; combine with city and date.</p>
        </div>
      </div>

      <div id="event-listings" className="event-listings" aria-live="polite">
        {events && (events.length ? (publicEvents.length
          ? publicEventRows.map(row => <PublicEventCard key={row.event.id} event={row.event} date={row.date} />)
          : sampleEventRows.map(row => <EventCard key={row.event.id} event={row.event} date={row.date} />)
        ) : (
          <div className="event-empty">
            <span aria-hidden="true">📚</span><h3>No {publicEvents.length ? "" : "sample "}events match those filters</h3><p>Try another event type, date, or city.</p>
          </div>
        ))}
      </div>
      <p className="event-data-note">Sample content only. Real events, venue details, and RSVP links will be added after sources are verified.</p>
    </section>
  );
}
