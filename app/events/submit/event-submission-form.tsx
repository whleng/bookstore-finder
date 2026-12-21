"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { BookloopButton } from "@/app/components/bookloop-action";
import { eventSubmissionTypes } from "@/lib/event-submissions";
import { submitEventSubmission } from "./actions";

export type SubmissionStore = {
  id: string;
  name: string;
  cityName: string;
  timeZone: string;
};

export default function EventSubmissionForm({ stores, previewOnly = false }: { stores: SubmissionStore[]; previewOnly?: boolean }) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const store = stores.find(item => item.id === storeId);
  const action = submitEventSubmission.bind(null, store?.timeZone ?? "UTC");
  const [result, submitAction, pending] = useActionState(action, {});

  if (result.receipt) return <section className="bl-panel" role="status">
    <h2>Event submitted</h2>
    <p>Thanks. Your event is now in the review queue. Reference: <strong>{result.receipt}</strong></p>
    <Link href="/events.html">Back to events</Link>
  </section>;

  return <form className="bl-form bl-panel" action={submitAction}>
    {result.error && <p role="alert">{result.error}</p>}

    <label className="bl-field">Bookstore
      <select name="bookstore_id" value={storeId} onChange={event => setStoreId(event.target.value)} required>
        <option value="" disabled>Select a published bookstore</option>
        {stores.map(item => <option key={item.id} value={item.id}>{item.name} · {item.cityName}</option>)}
      </select>
    </label>

    <div className="bl-form-row">
      <label className="bl-field">Event title
        <input name="title" maxLength={180} required />
      </label>
      <label className="bl-field">Event type
        <select name="event_type" required>
          <option value="" disabled>Select a type</option>
          {Object.entries(eventSubmissionTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>

    <label className="bl-field">Description
      <textarea name="description" maxLength={5000} rows={5} />
    </label>

    <div className="bl-form-row">
      <label className="bl-field">Starts
        <input name="starts_at" type="datetime-local" required />
      </label>
      <label className="bl-field">Ends (optional)
        <input name="ends_at" type="datetime-local" />
      </label>
    </div>

    <div className="bl-form-row">
      <label className="bl-field">Venue name (optional)
        <input name="venue_name" maxLength={180} />
      </label>
      <label className="bl-field">Venue address (optional)
        <input name="venue_address" maxLength={400} />
      </label>
    </div>

    <div className="bl-form-row">
      <label className="bl-field">Event page (optional)
        <input name="source_url" type="url" maxLength={500} placeholder="https://" />
      </label>
      <label className="bl-field">RSVP link (optional)
        <input name="rsvp_url" type="url" maxLength={500} placeholder="https://" />
      </label>
    </div>

    <div className="bl-form-row">
      <label className="bl-field">Your name
        <input name="submitted_by_name" maxLength={100} autoComplete="name" required />
      </label>
      <label className="bl-field">Your email
        <input name="submitted_by_email" type="email" maxLength={254} autoComplete="email" required />
      </label>
    </div>

    <label className="bl-field"><input name="consent" type="checkbox" required /> I confirm that I am authorized to submit this event.</label>

    <div hidden><label>Website<input name="company_website" tabIndex={-1} autoComplete="off" /></label></div>

    <p>Only the Epilog team can see your submission. We may use your email to verify event details.</p>
    <BookloopButton type="submit" disabled={pending || previewOnly}>{pending ? "Submitting…" : previewOnly ? "Preview only" : "Submit event"}</BookloopButton>
  </form>;
}
