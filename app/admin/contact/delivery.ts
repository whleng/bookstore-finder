import { contactEmail } from "@/lib/contact";

export function deliveryConfig() {
  const key = process.env.BOOKLOOP_CONTACT_RESEND_API_KEY?.trim();
  const from = process.env.BOOKLOOP_CONTACT_FROM?.trim();
  return process.env.BOOKLOOP_CONTACT_DELIVERY === "live" && key && from ? { key, from } : null;
}

// Leave a margin within Resend's 24-hour idempotency window for ambiguous failures.
export function canRetryDelivery(firstAttempt: string | null) {
  return !firstAttempt || Date.now() - Date.parse(firstAttempt) < 23 * 60 * 60 * 1000;
}

export async function sendContactNotification(
  config: NonNullable<ReturnType<typeof deliveryConfig>>,
  submission: { id: string; name: string; email: string; message: string; bookstore_name: string | null },
  topic: string,
) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `bookloop-contact/${submission.id}`,
    },
    body: JSON.stringify({
      from: config.from,
      to: [contactEmail],
      subject: `Bookloop contact · ${topic}`,
      text: [
        `Reference: ${submission.id}`,
        `From: ${submission.name} <${submission.email}>`,
        ...(submission.bookstore_name ? [`Listing: ${submission.bookstore_name}`] : []),
        "",
        submission.message,
      ].join("\n"),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  return response.ok;
}
