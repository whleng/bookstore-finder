"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/event-submissions";
import { requireAdmin } from "@/lib/supabase";

export async function approveEventSubmission(id: string, formData: FormData) {
  const db = await requireAdmin();
  if (!isUuid(id)) return;

  const note = formData.get("review_note");
  const reviewNote = typeof note === "string" ? note.trim() || null : null;
  const submission = await db
    .from("event_submissions")
    .select("id,bookstore_id,city_id,title,event_type,venue_name,venue_address,starts_at,ends_at,venue_timezone,source_url,rsvp_url,status")
    .eq("id", id)
    .maybeSingle();

  if (submission.error || !submission.data) throw new Error("Could not load the event submission.");
  if (submission.data.status !== "pending") return;

  const created = await db.from("events").insert({
    bookstore_id: submission.data.bookstore_id,
    city_id: submission.data.city_id,
    title: submission.data.title,
    event_type: submission.data.event_type,
    venue_name: submission.data.venue_name,
    venue_address: submission.data.venue_address,
    starts_at: submission.data.starts_at,
    ends_at: submission.data.ends_at,
    venue_timezone: submission.data.venue_timezone,
    source_url: submission.data.source_url,
    rsvp_url: submission.data.rsvp_url,
    event_status: "scheduled",
    publication_status: "published",
  }).select("id").single();

  if (created.error || !created.data) throw new Error("Could not publish the approved event.");

  const approved = await db
    .from("event_submissions")
    .update({ status: "approved", review_note: reviewNote, reviewed_at: new Date().toISOString() })
    .eq("id", id);

  if (approved.error) throw new Error("The event was published, but the submission status could not be updated.");

  revalidatePath("/admin/events");
  revalidatePath("/events.html");
}

export async function rejectEventSubmission(id: string, formData: FormData) {
  const db = await requireAdmin();
  if (!isUuid(id)) return;

  const note = formData.get("review_note");
  const reviewNote = typeof note === "string" ? note.trim() || null : null;
  const rejected = await db
    .from("event_submissions")
    .update({ status: "rejected", review_note: reviewNote, reviewed_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "pending");

  if (rejected.error) throw new Error("Could not reject the event submission.");
  revalidatePath("/admin/events");
}
