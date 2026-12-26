"use server";

import { revalidatePath } from "next/cache";
import { contactTopics, isContactStatus, isContactTopic, isUuid } from "@/lib/contact";
import { requireAdmin } from "@/lib/supabase";
import { canRetryDelivery, deliveryConfig, sendContactNotification } from "./delivery";

export async function updateContactStatus(id: string, formData: FormData) {
  const db = await requireAdmin();
  const status = formData.get("status");
  if (!isUuid(id) || typeof status !== "string" || !isContactStatus(status)) return;
  const { error } = await db.from("contact_submissions").update({ status }).eq("id", id);
  if (error) throw new Error("Could not update the contact submission.");
  revalidatePath("/admin/contact");
}

export async function deliverContactNotification(id: string) {
  const db = await requireAdmin();
  const config = deliveryConfig();
  if (!isUuid(id) || !config) return;

  // Persist the first attempt before calling the provider. Concurrent clicks use the same provider key.
  const initialized = await db.from("contact_submissions")
    .update({ first_attempt_at: new Date().toISOString() })
    .eq("id", id).neq("status", "spam").is("first_attempt_at", null).is("delivered_at", null);
  if (initialized.error) throw new Error("Could not start delivery.");

  const { data: submission, error } = await db.from("contact_submissions")
    .select("id,topic,name,email,message,bookstore_name,status,first_attempt_at,delivered_at")
    .eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load the queued notification.");
  if (!submission || submission.status === "spam" || submission.delivered_at || !submission.first_attempt_at ||
      !canRetryDelivery(submission.first_attempt_at) || !isContactTopic(submission.topic)) return;

  const sent = await sendContactNotification(config, submission, contactTopics[submission.topic]).catch(() => false);
  const update = await db.from("contact_submissions")
    .update(sent ? { delivered_at: new Date().toISOString(), delivery_error: false } : { delivery_error: true })
    .eq("id", id).is("delivered_at", null);
  if (update.error) throw new Error("Could not record the delivery result.");
  revalidatePath("/admin/contact");
}
