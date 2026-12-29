"use server";

import { isEventSubmissionType, isUuid, zonedDateTimeToIso } from "@/lib/event-submissions";
import { publicDb } from "@/lib/supabase";

export type EventSubmissionResult = { error?: string; receipt?: string };

export async function submitEventSubmission(
  storeTimeZone: string,
  _previous: EventSubmissionResult,
  input: FormData,
): Promise<EventSubmissionResult> {
  const value = (key: string) => {
    const entry = input.get(key);
    return typeof entry === "string" ? entry.trim() : "";
  };

  const storeId = value("bookstore_id");
  const title = value("title");
  const eventType = value("event_type");
  const description = value("description");
  const startsLocal = value("starts_at");
  const endsLocal = value("ends_at");
  const venueName = value("venue_name");
  const venueAddress = value("venue_address");
  const sourceUrl = value("source_url");
  const rsvpUrl = value("rsvp_url");
  const submitterName = value("submitted_by_name");
  const submitterEmail = value("submitted_by_email");
  const consent = input.get("consent") === "on";

  if (value("company_website")) return { receipt: crypto.randomUUID() };
  if (!isUuid(storeId)) return { error: "Choose a published bookstore." };
  if (!title || title.length > 180) return { error: "Enter an event title of up to 180 characters." };
  if (!isEventSubmissionType(eventType)) return { error: "Choose an event type." };
  if (description.length > 5000) return { error: "Keep the description under 5,000 characters." };
  if (!startsLocal) return { error: "Choose a start date and time." };

  const startsAt = zonedDateTimeToIso(startsLocal, storeTimeZone);
  if (!startsAt) return { error: "Enter a valid start date and time." };
  if (new Date(startsAt).getTime() <= Date.now()) return { error: "Choose a future event date." };

  const endsAt = endsLocal ? zonedDateTimeToIso(endsLocal, storeTimeZone) : null;
  if (endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
    return { error: "The end time must be after the start time." };
  }

  if (!submitterName || submitterName.length > 100) return { error: "Enter your name of up to 100 characters." };
  if (submitterEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail)) {
    return { error: "Enter a valid email address." };
  }
  if (!consent) return { error: "Please confirm that you are submitting an event for this bookstore." };

  if (sourceUrl && !/^https?:\/\/[^\s]+$/.test(sourceUrl)) return { error: "Use a full URL beginning with http:// or https:// for the event page." };
  if (rsvpUrl && !/^https?:\/\/[^\s]+$/.test(rsvpUrl)) return { error: "Use a full URL beginning with http:// or https:// for the RSVP link." };

  try {
    const { data, error } = await publicDb().rpc("submit_event_submission", {
      p_bookstore_id: storeId,
      p_title: title,
      p_event_type: eventType,
      p_description: description,
      p_starts_at: startsAt,
      p_ends_at: endsAt,
      p_venue_name: venueName,
      p_venue_address: venueAddress,
      p_source_url: sourceUrl || null,
      p_rsvp_url: rsvpUrl || null,
      p_submitter_name: submitterName,
      p_submitter_email: submitterEmail,
      p_consent: consent,
    });
    if (!error && typeof data === "string") return { receipt: data };
  } catch {
    // Keep database details out of public error messages.
  }

  return { error: "We could not save this event. Please try again." };
}
