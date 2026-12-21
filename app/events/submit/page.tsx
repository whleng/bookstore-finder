import type { Metadata } from "next";
import { publicDb } from "@/lib/supabase";
import EventSubmissionForm, { type SubmissionStore } from "./event-submission-form";

export const metadata: Metadata = { title: "Submit an event" };

export const dynamic = "force-dynamic";

export default async function SubmitEventPage() {
  let stores: SubmissionStore[] = [];
  let previewOnly = false;

  try {
    const db = publicDb();
    const { data, error } = await db
      .from("bookstores")
      .select("id,name,city:cities(name,default_timezone)")
      .eq("publication_status", "published")
      .order("name");

    if (!error) {
      stores = (data ?? []).flatMap(row => {
        const city = Array.isArray(row.city) ? row.city[0] : row.city;
        if (!city || typeof row.id !== "string" || typeof row.name !== "string") return [];
        return [{
          id: row.id,
          name: row.name,
          cityName: typeof city.name === "string" ? city.name : "Unknown city",
          timeZone: typeof city.default_timezone === "string" ? city.default_timezone : "UTC",
        }];
      });
    }
  } catch {
    previewOnly = true;
  }

  if (!stores.length) {
    previewOnly = true;
    stores = [
      { id: "preview-paper-garden", name: "The Paper Garden", cityName: "Singapore", timeZone: "Asia/Singapore" },
      { id: "preview-paper-moon", name: "Paper Moon Books", cityName: "New York City", timeZone: "America/New_York" },
      { id: "preview-softcover", name: "Softcover Social", cityName: "Chicago", timeZone: "America/Chicago" },
    ];
  }

  return <>
    <section className="bl-hero">
      <p className="bl-eyebrow">Bookstore submissions</p>
      <h1>Submit an event</h1>
      <p>Share an upcoming reading, author event, book club, workshop or community event at a published bookstore.</p>
    </section>
    {previewOnly && <p className="bl-status">Preview only — submissions are disabled until Supabase is configured.</p>}
    <EventSubmissionForm stores={stores} previewOnly={previewOnly} />
  </>;
}
