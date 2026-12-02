import type { Thread } from "./domain";
import { stripMarkers } from "./markdown-citations";

export type HistoryGroup = "Pinned" | "Today" | "Yesterday" | "Previous 7 days" | "Previous 30 days" | "Older";

const ORDER: HistoryGroup[] = ["Pinned", "Today", "Yesterday", "Previous 7 days", "Previous 30 days", "Older"];
const MATCH_MAX = 120;

/** Whole calendar days between two instants in the local time zone. Counting calendar days keeps DST nights at one day. */
function daysBetween(now: number, then: number): number {
  const a = new Date(now);
  const b = new Date(then);
  const today = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const day = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((today - day) / 86_400_000);
}

function groupOf(updatedAt: string, pinned: boolean | undefined, now: number): HistoryGroup {
  if (pinned) return "Pinned";
  const time = Date.parse(updatedAt);
  if (Number.isNaN(time)) return "Older";
  const days = daysBetween(now, time);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= 7) return "Previous 7 days";
  if (days <= 30) return "Previous 30 days";
  return "Older";
}

/**
 * Chat history under date labels, in the browser's time zone. Pinned chats come first whatever their date, newest first inside
 * a label, and a label with no chats is left out. `now` comes from the caller (a query's `dataUpdatedAt`), never read here.
 */
export function groupThreads<T extends { updatedAt: string; pinned?: boolean }>(threads: T[], now: number): { group: HistoryGroup; threads: T[] }[] {
  const buckets = new Map<HistoryGroup, T[]>();
  for (const thread of threads) {
    const group = groupOf(thread.updatedAt, thread.pinned, now);
    buckets.set(group, [...(buckets.get(group) ?? []), thread]);
  }
  const time = (thread: T) => {
    const value = Date.parse(thread.updatedAt);
    return Number.isNaN(value) ? 0 : value;
  };
  return ORDER.flatMap((group) => {
    const list = buckets.get(group);
    return list ? [{ group, threads: [...list].sort((a, b) => time(b) - time(a)) }] : [];
  });
}

/** The first line of any message that holds the text (markers removed), cut to 120 characters around the match. Null when none does. */
export function matchLine(thread: Pick<Thread, "messages">, query: string): string | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  for (const message of thread.messages) {
    for (const raw of stripMarkers(message.content).split("\n")) {
      const line = raw.trim();
      const at = line.toLowerCase().indexOf(needle);
      if (at < 0) continue;
      if (line.length <= MATCH_MAX) return line;
      // Keep the match in view: start a little before it, and mark the cut ends.
      let start = Math.max(0, Math.min(at - 30, line.length - (MATCH_MAX - 1)));
      // Begin at a word, not in the middle of one, as long as the match stays in view.
      const space = start > 0 ? line.indexOf(" ", start) : -1;
      if (space >= 0 && space < at) start = space + 1;
      const end = Math.min(line.length, start + MATCH_MAX - (start > 0 ? 1 : 0) - 1);
      return `${start > 0 ? "…" : ""}${line.slice(start, end).trim()}${end < line.length ? "…" : ""}`;
    }
  }
  return null;
}
