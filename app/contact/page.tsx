import type { Metadata } from "next";
import { contactEmail, isUuid } from "@/lib/contact";
import { publicDb } from "@/lib/supabase";
import ContactForm from "./contact-form";

export const metadata: Metadata = { title: "Contact Us" };

export default async function ContactPage({ searchParams }: PageProps<"/contact">) {
  const params = await searchParams;
  const listing = isUuid(params.listing)
    ? (await publicDb().from("bookstores").select("id,name")
      .eq("publication_status", "published").eq("id", params.listing).maybeSingle()).data
    : null;

  return <>
    <section className="bl-hero">
      <p className="bl-eyebrow">Get in touch</p>
      <h1>Contact Us</h1>
      <p>Ask a question, suggest a bookstore, report a listing change or closure, or request a spotlight.</p>
      {listing && <p>About the listing for <strong>{listing.name}</strong></p>}
      {params.listing && !listing && <p>This listing couldn’t be loaded. You can still send us a message.</p>}
    </section>
    <ContactForm key={listing?.id ?? "general"} bookstoreId={listing?.id ?? null} topic={listing ? "correction" : "enquiry"} />
    <p>Prefer email? Write to <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p>
  </>;
}
