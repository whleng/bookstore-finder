"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { BookloopButton } from "@/app/components/bookloop-action";
import { contactTopics, type ContactTopic } from "@/lib/contact";
import { submitContact } from "./actions";

export default function ContactForm({ bookstoreId, topic }: { bookstoreId: string | null; topic: ContactTopic }) {
  const [result, action, pending] = useActionState(submitContact.bind(null, bookstoreId), {});
  const [fields, setFields] = useState({ topic: String(topic), name: "", email: "", message: "" });
  const field = (key: keyof typeof fields) => ({
    name: key,
    value: fields[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setFields(current => ({ ...current, [key]: event.target.value })),
  });

  if (result.receipt) return <section className="bl-panel" role="status">
    <h2>Message received</h2>
    <p>Thanks for getting in touch with Bookloop. Your reference is <strong>{result.receipt}</strong>.</p>
    <Link href="/bookstores">Back to the bookstore directory</Link>
  </section>;

  return <form className="bl-form bl-panel" action={action}>
    {result.error && <p role="alert">{result.error}</p>}
    <label className="bl-field">Topic
      <select {...field("topic")} required>
        {Object.entries(contactTopics).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <div className="bl-form-row">
      <label className="bl-field">Name
        <input {...field("name")} required maxLength={100} autoComplete="name" />
      </label>
      <label className="bl-field">Email
        <input {...field("email")} required type="email" maxLength={254} autoComplete="email" />
      </label>
    </div>
    <label className="bl-field">Message
      <textarea {...field("message")} required minLength={10} maxLength={5000} rows={6} />
    </label>
    <div hidden><label>Website <input name="company_website" tabIndex={-1} autoComplete="off" /></label></div>
    <p>Only the Bookloop team can see your submission. We’ll use your email to reply if needed.</p>
    <BookloopButton type="submit" disabled={pending}>{pending ? "Sending…" : "Send message"}</BookloopButton>
  </form>;
}
