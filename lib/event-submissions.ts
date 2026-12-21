export const eventSubmissionTypes = {
  "author-events": "Author event",
  "book-clubs": "Book club",
  readings: "Reading",
  "poetry-open-mic": "Poetry & open mic",
  "kids-storytime": "Kids & storytime",
  workshops: "Workshop",
  "community-fundraisers": "Community & fundraiser",
  other: "Other",
} as const;

export const eventSubmissionStatuses = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
} as const;

export type EventSubmissionStatus = keyof typeof eventSubmissionStatuses;

export function isEventSubmissionType(value: string): value is keyof typeof eventSubmissionTypes {
  return Object.hasOwn(eventSubmissionTypes, value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function zonedDateTimeToIso(value: string, timeZone: string): string | null {
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})/.exec(value);
  if (!match) return null;

  const [, year, month, day, hour, minute] = match;
  const desired = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });

  let guess = desired;
  for (let index = 0; index < 3; index += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map(part => [part.type, part.value])) as Record<string, string>;
    const zonedAsUtc = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute)
    );
    const difference = zonedAsUtc - guess;
    guess -= difference;
  }

  return new Date(guess).toISOString();
}
