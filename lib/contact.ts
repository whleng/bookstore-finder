export const contactEmail = "bookloop.outreach@gmail.com";

export const contactTopics = {
  enquiry: "General enquiry",
  suggestion: "Suggestion",
  correction: "Listing correction",
  closure: "Report a closure",
  spotlight: "Spotlight request",
} as const;

export const contactStatuses = {
  new: "New",
  in_progress: "In progress",
  resolved: "Resolved",
  spam: "Spam",
} as const;

export type ContactTopic = keyof typeof contactTopics;
export type ContactStatus = keyof typeof contactStatuses;

export function isContactTopic(value: string): value is ContactTopic {
  return Object.hasOwn(contactTopics, value);
}

export function isContactStatus(value: string): value is ContactStatus {
  return Object.hasOwn(contactStatuses, value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
