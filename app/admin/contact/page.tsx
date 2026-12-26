import Link from "next/link";
import { BookloopButton } from "@/app/components/bookloop-action";
import { contactStatuses, contactTopics, isContactStatus, type ContactStatus, type ContactTopic } from "@/lib/contact";
import { requireAdmin } from "@/lib/supabase";
import { deliverContactNotification, updateContactStatus } from "./actions";
import { canRetryDelivery, deliveryConfig } from "./delivery";

type Submission = {
  id: string;
  topic: ContactTopic;
  status: ContactStatus;
  name: string;
  email: string;
  message: string;
  bookstore_name: string | null;
  created_at: string;
  first_attempt_at: string | null;
  delivered_at: string | null;
  delivery_error: boolean;
};

export const dynamic = "force-dynamic";

const pageSize = 25;

export default async function ContactInbox({ searchParams }: PageProps<"/admin/contact">) {
  const db = await requireAdmin();
  const params = await searchParams;
  const filter = typeof params.status === "string" && isContactStatus(params.status) ? params.status : null;
  const page = typeof params.page === "string" && /^\d{1,5}$/.test(params.page) ? Math.max(1, Number(params.page)) : 1;
  const start = (page - 1) * pageSize;
  let query = db.from("contact_submissions")
    .select("id,topic,status,name,email,message,bookstore_name,created_at,first_attempt_at,delivered_at,delivery_error")
    .order("created_at", { ascending: false }).order("id", { ascending: false }).range(start, start + pageSize);
  if (filter) query = query.eq("status", filter);
  const { data, error } = await query.returns<Submission[]>();
  if (error) throw new Error("Could not load the contact inbox.");

  const live = !!deliveryConfig();
  const inboxPath = (status: ContactStatus | null, page = 1) =>
    `/admin/contact?${new URLSearchParams({ ...(status ? { status } : {}), page: String(page) })}`;

  return <>
    <section className="bl-hero">
      <Link href="/admin">Back to bookstore admin</Link>
      <h1>Contact inbox</h1>
      <p>{live ? "Editors can send or retry queued email notifications below." : "Email is preview-only. Submissions are saved here and no email is sent."}</p>
      <nav className="bl-actions" aria-label="Filter contact submissions">
        <Link href="/admin/contact" aria-current={!filter ? "page" : undefined}>All</Link>
        {(Object.entries(contactStatuses) as [ContactStatus, string][]).map(([status, label]) =>
          <Link key={status} href={inboxPath(status)} aria-current={filter === status ? "page" : undefined}>{label}</Link>)}
      </nav>
    </section>
    {!data.length && <p>No submissions on this page.</p>}
    <ul className="bl-list">{data.slice(0, pageSize).map(submission => {
      const retry = canRetryDelivery(submission.first_attempt_at);
      return <li className="bl-card bl-contact-entry" key={submission.id}>
        <h2>{contactTopics[submission.topic]}</h2>
        <p><time dateTime={submission.created_at}>{new Date(submission.created_at).toISOString().slice(0, 16).replace("T", " ")} UTC</time></p>
        <p>{submission.name} · <a href={`mailto:${encodeURIComponent(submission.email)}`}>{submission.email}</a></p>
        {submission.bookstore_name && <p>Listing: {submission.bookstore_name}</p>}
        <p className="bl-preserve">{submission.message}</p>
        <p>Reference: {submission.id}</p>
        <form action={updateContactStatus.bind(null, submission.id)} className="bl-actions">
          <label>Status{" "}
            <select name="status" defaultValue={submission.status}>
              {Object.entries(contactStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <BookloopButton type="submit" variant="secondary">Save status</BookloopButton>
        </form>
        <p>Email: {submission.delivered_at ? "Accepted by provider" : submission.status === "spam" ? "Suppressed" :
          !live ? "Queued in preview mode" : !retry ? "Retry window expired" : submission.delivery_error ? "Attempt failed" : "Queued"}</p>
        {live && !submission.delivered_at && submission.status !== "spam" && retry &&
          <form action={deliverContactNotification.bind(null, submission.id)}>
            <BookloopButton type="submit" variant="secondary">{submission.first_attempt_at ? "Retry notification" : "Send notification"}</BookloopButton>
          </form>}
      </li>;
    })}</ul>
    {(page > 1 || data.length > pageSize) && <nav className="bl-actions" aria-label="Contact inbox pages">
      {page > 1 && <Link href={inboxPath(filter, page - 1)}>Previous page</Link>}
      {data.length > pageSize && <Link href={inboxPath(filter, page + 1)}>Next page</Link>}
    </nav>}
  </>;
}
