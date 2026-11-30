import type { QueueItem, RejectReason } from "@/lib/domain";

/** Pages at or above this confidence are indexed on upload and never wait (paper threshold). */
export const AUTO_INDEX = 95;
/** Below this a person has to read the page (Azure Document Intelligence guidance). */
export const QUICK_CHECK = 80;

export type Band = "person" | "quick" | "indexed";

export const bandLabels: Record<Band, string> = {
  person: "Needs a person",
  quick: "Quick check",
  indexed: "Auto-indexed",
};

export function isWaiting(item: Pick<QueueItem, "status">) {
  return item.status === "needs_review" || item.status === "needs_transcription";
}

export function bandOf(item: Pick<QueueItem, "confidence" | "status">): Band {
  if (item.status === "needs_transcription" || item.confidence < QUICK_CHECK) return "person";
  if (item.confidence < AUTO_INDEX) return "quick";
  return "indexed";
}

export type AgeBucket = "d0" | "d1" | "d3" | "d7";

export const ageLabels: Record<AgeBucket, string> = {
  d0: "Under 1 day",
  d1: "1 to 3 days",
  d3: "3 to 7 days",
  d7: "Over 7 days",
};

export const ageBuckets = Object.keys(ageLabels) as AgeBucket[];

export function ageBucket(createdAt: string, now: number): AgeBucket {
  const hours = (now - Date.parse(createdAt)) / 3_600_000;
  if (hours < 24) return "d0";
  if (hours < 72) return "d1";
  if (hours < 168) return "d3";
  return "d7";
}

/** Lowest confidence first, then the page that has waited longest. */
export function reviewOrder<T extends Pick<QueueItem, "confidence" | "createdAt">>(items: T[]): T[] {
  return [...items].sort((a, b) => a.confidence - b.confidence || Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

/** The page to open after deciding `currentId`: the next one still waiting in review order, wrapping, never the current one. */
export function nextToReview(items: QueueItem[], currentId: string): QueueItem | null {
  const order = reviewOrder(items);
  const start = order.findIndex((item) => item.id === currentId);
  for (let step = 1; step <= order.length; step += 1) {
    const item = order[(Math.max(start, 0) + step - (start < 0 ? 1 : 0)) % order.length];
    if (item.id !== currentId && item.status === "needs_review") return item;
  }
  return null;
}

/** Bulk approve is for quick-check pages only. Flagged and low-confidence pages need the review screen. */
export function canBulkApprove(item: QueueItem) {
  return item.status === "needs_review" && bandOf(item) === "quick" && item.flags.length === 0;
}

export const rejectReasons: Record<RejectReason, string> = {
  unreadable: "Can't be read",
  wrong_document: "Wrong document",
  duplicate: "Duplicate",
  personal_data: "Contains personal data",
  other: "Other",
};
