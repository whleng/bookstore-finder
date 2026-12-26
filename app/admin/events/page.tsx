import Link from "next/link";
import { BookloopButton } from "@/app/components/bookloop-action";
import { eventSubmissionStatuses, type EventSubmissionStatus } from "@/lib/event-submissions";
import { requireAdmin } from "@/lib/supabase";
import { approveEventSubmission, rejectEventSubmission } from "./actions";

export const dynamic = "force-dynamic";

type Submission = {
  id: string;
  store_name: string;
  title: string;
  event_type: string;
  description: string | null;
  venue_name: string | null;
  venue_address: string | null;
  starts_at: string;
  ends_at: string | null;
  venue_timezone: string;
  source_url: string | null;
  rsvp_url: string | null;
  submitted_by_name: string;
  submitted_by_email: string;
  status: EventSubmissionStatus;
  review_note: string | null;
  created_at: string;
};

export default async function EventSubmissions({ searchParams }: {
  searchParams: Promise<{ status?: string }>;
}) {
  const db = await requireAdmin();
  const params = await searchParams;
  const filter = params.status && Object.hasOwn(eventSubmissionStatuses, params.status)
    ? params.status as EventSubmissionStatus
    : null;

  let query = db.from("event_submissions")
    .select("id,store_name,title,event_type,description,venue_name,venue_address,starts_at,ends_at,venue_timezone,source_url,rsvp_url,submitted_by_name,submitted_by_email,status,review_note,created_at")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (filter) query = query.eq("status", filter);

  const { data, error } = await query.returns<Submission[]>();
  if (error) throw new Error("Could not load event submissions.");

  const inboxPath = (status: EventSubmissionStatus | null) =>
    status ? `/admin/events?status=${status}` : "/admin/events";

  return <>
    <section className="bl-hero">
      <Link href="/admin">Back to bookstore admin</Link>
      <h1>Event submissions</h1>
      <nav className="bl-actions" aria-label="Filter event submissions">
        <Link href="/admin/events" aria-current={!filter ? "page" : undefined}>All</Link>
        {(Object.entries(eventSubmissionStatuses) as [EventSubmissionStatus, string][]).map(([status, label]) =>
          <Link key={status} href={inboxPath(status)} aria-current={filter === status ? "page" : undefined}>{label}</Link>
        )}
      </nav>
    </section>

    {!data.length && <p>No event submissions on this page.</p>}
    <ul className="bl-list">{data.map(submission => <li className="bl-card" key={submission.id}>
      <h2>{submission.title}</h2>
      <p>{submission.store_name} · {eventSubmissionStatuses[submission.status]}</p>
      <p><strong>{submission.event_type}</strong> · {new Date(submission.starts_at).toLocaleString()}</p>
      {submission.ends_at && <p>Ends {new Date(submission.ends_at).toLocaleString()}</p>}
      {submission.description && <p className="bl-preserve">{submission.description}</p>}
      {submission.venue_name && <p>Venue: {submission.venue_name}</p>}
      {submission.venue_address && <p>Address: {submission.venue_address}</p>}
      {submission.source_url && <p><a href={submission.source_url} target="_blank" rel="noreferrer">Event page</a></p>}
      {submission.rsvp_url && <p><a href={submission.rsvp_url} target="_blank" rel="noreferrer">RSVP link</a></p>}
      <p>Submitted by {submission.submitted_by_name} · <a href={`mailto:${submission.submitted_by_email}`}>{submission.submitted_by_email}</a></p>
      <p>Reference: {submission.id}</p>
      {submission.status === "pending" && <>
        <form action={approveEventSubmission.bind(null, submission.id)} className="bl-form">
          <label className="bl-field">Review note (optional)
            <input name="review_note" maxLength={500} />
          </label>
          <BookloopButton type="submit">Approve and publish</BookloopButton>
        </form>
        <form action={rejectEventSubmission.bind(null, submission.id)} className="bl-form">
          <label className="bl-field">Review note (optional)
            <input name="review_note" maxLength={500} />
          </label>
          <BookloopButton type="submit" variant="secondary">Reject</BookloopButton>
        </form>
      </>}
      {submission.status !== "pending" && submission.review_note && <p>Review note: {submission.review_note}</p>}
    </li>)}</ul>
  </>;
}
