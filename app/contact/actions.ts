"use server";

import { randomUUID } from "node:crypto";
import { isContactTopic, isUuid } from "@/lib/contact";
import { publicDb } from "@/lib/supabase";

export type ContactResult = { error?: string; receipt?: string };

export async function submitContact(bookstoreId: string | null, _previous: ContactResult, input: FormData): Promise<ContactResult> {
  const value = (key: string) => {
    const entry = input.get(key);
    return typeof entry === "string" ? entry.trim() : "";
  };

  const topic = value("topic");
  const name = value("name");
  const email = value("email");
  const message = value("message");
  if (!isContactTopic(topic)) return { error: "Choose a topic." };
  if (!name || name.length > 100) return { error: "Enter a name of up to 100 characters." };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Enter a valid email address." };
  }
  if (message.length < 10 || message.length > 5000) return { error: "Enter a message between 10 and 5,000 characters." };
  if (bookstoreId !== null && !isUuid(bookstoreId)) return { error: "This listing link is invalid." };
  if (value("company_website")) return { receipt: randomUUID() };

  try {
    const { data, error } = await publicDb().rpc("submit_contact", {
      p_topic: topic, p_name: name, p_email: email, p_message: message, p_bookstore_id: bookstoreId,
    });
    if (error?.code === "22023") return { error: "This listing is no longer available. Open Contact Us from the footer to send a general message." };
    if (!error && typeof data === "string") return { receipt: data };
  } catch {
    // Keep configuration and database details out of public errors.
  }
  return { error: "We couldn’t save your message. Try again or use the email link below." };
}
