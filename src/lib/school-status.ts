import { ageBucket } from "@/lib/queue";

/* The rules that put a school in "needs attention" (plan §6.2). One module, so the table, the footer and the tests cannot drift. */

export const ANSWER_RATE_LOW = 85;
export const ADMIN_INACTIVE_DAYS = 5;

export type SchoolFlag = { kind: "oldest_page"; days: number } | { kind: "answer_rate_low"; percent: number } | { kind: "admin_inactive"; days: number | null };

const DAY = 86_400_000;

export function schoolFlags(
  input: { oldestCreatedAt: string | null; answered: { percent: number | null }; adminLastSeen: string | null },
  now: number,
): SchoolFlag[] {
  const flags: SchoolFlag[] = [];
  // The oldest page is flagged at the same edge as Home's "Over 7 days" bucket: 168 hours.
  if (input.oldestCreatedAt && ageBucket(input.oldestCreatedAt, now) === "d7") {
    flags.push({ kind: "oldest_page", days: Math.floor((now - Date.parse(input.oldestCreatedAt)) / DAY) });
  }
  if (input.answered.percent !== null && input.answered.percent < ANSWER_RATE_LOW) {
    flags.push({ kind: "answer_rate_low", percent: input.answered.percent });
  }
  if (input.adminLastSeen === null) flags.push({ kind: "admin_inactive", days: null });
  else if (now - Date.parse(input.adminLastSeen) > ADMIN_INACTIVE_DAYS * DAY) {
    flags.push({ kind: "admin_inactive", days: Math.floor((now - Date.parse(input.adminLastSeen)) / DAY) });
  }
  return flags;
}

export function flagLabel(flag: SchoolFlag): string {
  if (flag.kind === "oldest_page") return `Oldest page ${flag.days} ${flag.days === 1 ? "day" : "days"}`;
  if (flag.kind === "answer_rate_low") return "Answer rate low";
  return flag.days === null ? "Admin never signed in" : `Admin inactive ${flag.days} ${flag.days === 1 ? "day" : "days"}`;
}

/** The three rules, in words, for the table footer. */
export const flagRules = `A school is flagged when its oldest waiting page is over 7 days old, fewer than ${ANSWER_RATE_LOW}% of its questions were answered with a source, or its admin has not signed in for more than ${ADMIN_INACTIVE_DAYS} days.`;
