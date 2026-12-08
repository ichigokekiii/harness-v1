const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/** "Dec 3, 2026": one stable short date for stored ISO times. Never reads the clock. */
export const shortDate = (iso: string) => day.format(new Date(iso));

/** "just now", "5 minutes ago", "3 days ago". The caller says when "now" is, so it never reads the clock. */
export function relativeTime(at: string | null, now: string) {
  if (!at) return "never";
  const minutes = Math.max(0, Math.floor((Date.parse(now) - Date.parse(at)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}
