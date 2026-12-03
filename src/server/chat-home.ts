import type { DB } from "@/lib/domain";
import { CANNED_QUESTIONS } from "@/server/answerer";
import { CANNED_THREAD_IDS } from "@/server/canned";

export type ChatHome = {
  /** The school's canned questions, up to four. Asking one goes through the normal answer path. */
  starters: string[];
  /** The three newest approved pages of the school's own library. Never a pending page and never a personal one. */
  newest: { id: string; title: string; approvedAt: string }[];
};

/** What the chat home offers a teacher of `school`. Pure: give it the store. */
export function buildChatHome(db: DB, school: string): ChatHome {
  const starters = CANNED_THREAD_IDS.filter((id) => db.threads.some((thread) => thread.id === id && thread.institutionId === school))
    .flatMap((id) => CANNED_QUESTIONS[id] ?? [])
    .slice(0, 4);
  const newest = db.documents
    .filter((doc) => doc.scope === "institution" && doc.institutionId === school && doc.status === "approved")
    .map((doc) => ({ id: doc.id, title: doc.title, approvedAt: doc.approvedAt ?? doc.updatedAt }))
    .sort((a, b) => Date.parse(b.approvedAt) - Date.parse(a.approvedAt))
    .slice(0, 3);
  return { starters, newest };
}
