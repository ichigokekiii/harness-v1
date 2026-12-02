import type { AnswerKind, ChatMessage, Citation, DB, Session } from "@/lib/domain";
import { renumberMarkers } from "@/lib/markdown-citations";
import { nid, visibleDocs } from "@/server/db";
import { healthNow } from "@/server/health";

/*
 * The Answerer is the one seam between a question and an answer. Adapters only produce events; nothing here writes
 * to the store. `finishTurn` (turns.ts) persists a turn when the stream ends, so the mock and the live backend
 * can be swapped without touching the transports or the screens.
 *
 * Contract for B1: `delta.text` is markdown. A citation is `⟦n⟧` (1-based into `citations`) placed at the end of the
 * sentence it supports, and a marker is never split across two deltas.
 */

export type AnswerContext = {
  db: DB;
  session: Session;
  school: string;
  /** The thread this question continues, or null when the Answerer should pick or create one. */
  threadId: string | null;
  signal: AbortSignal;
  /** Milliseconds between words for the mock. 0 means no waiting (the JSON transport). Unset reads HARNESS_MOCK_STREAM_MS. */
  paceMs?: number;
  /**
   * Default true: asking a known question again shows the user's own saved answer (the JSON ask). The stream sets it to
   * false, so a repeat ask is a follow-up in that thread with a fresh answer that can be stopped, saved and regenerated.
   */
  reuseOwnAnswer?: boolean;
};

export type AnswerEvent =
  | {
      type: "start";
      threadId: string;
      messageId: string;
      /** Set when this turn creates the thread. */
      title?: string;
      /** Set with `title` when the new thread is a person's copy of a canned chat. */
      cannedId?: string;
      /** Best guess at how the answer will end, so a stopped or failed partial still has a state. `done` carries the real one. */
      kind?: AnswerKind;
      source?: "sample" | "live";
    }
  | { type: "delta"; text: string }
  | { type: "citations"; citations: Citation[] }
  | { type: "done"; message: ChatMessage }
  | { type: "error"; message: string };

export type StartEvent = Extract<AnswerEvent, { type: "start" }>;

export interface Answerer {
  answer(question: string, ctx: AnswerContext): AsyncIterable<AnswerEvent>;
}

const DECLINE = "No approved page answers this yet.";
const OUT_OF_SCOPE = "This is outside school documents.";
const OFFLINE = "Search only. The model is offline, and no approved page matched.";

/** Questions that are not about school documents at all. A fixed list, matched whole (case and outer spaces aside), never fuzzy. */
export const OUT_OF_SCOPE_QUESTIONS: readonly string[] = ["What is the weather tomorrow?", "Who won the game last night?", "Write me a poem about the sea."];

const isOutOfScope = (text: string) => OUT_OF_SCOPE_QUESTIONS.some((seed) => seed.toLowerCase() === text.trim().toLowerCase());

/**
 * Three words to try instead, from the approved pages the asker can see: subjects first (most pages, then A to Z), then titles
 * (A to Z). The same library always gives the same three.
 */
export function suggestKeywords(db: DB, session: Session): string[] {
  const docs = visibleDocs(db, session).filter((doc) => doc.scope === "institution" && doc.status === "approved" && doc.retrieval !== false);
  const pages = new Map<string, number>();
  for (const doc of docs) if (doc.subject && doc.subject !== "General") pages.set(doc.subject, (pages.get(doc.subject) ?? 0) + 1);
  const subjects = [...pages].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([subject]) => subject);
  const titles = [...new Set(docs.map((doc) => doc.title.replace(/\s*\(sample\)\s*$/i, "")))].sort((a, b) => a.localeCompare(b));
  return [...new Set([...subjects, ...titles])].slice(0, 3);
}

/** The decline answer: the sentence, then the keywords. */
function declined(db: DB, session: Session): ChatMessage {
  const keywords = suggestKeywords(db, session);
  return declineMessage(keywords.length > 0 ? `${DECLINE}\n\nSuggested keywords: ${keywords.join(", ")}` : DECLINE, "decline");
}

/** The topic a question is filed under, also used as the new chat's title. */
export function questionTopic(text: string) {
  return text.trim().slice(0, 64);
}

/** Known threads belong to a school: a question only reaches the sample thread of the asker's own school. */
/** The seeded sample chats that canned questions are answered from. They are never purged, only hidden. */
export const CANNED_THREAD_IDS: readonly string[] = ["thread-ecosystems", "thread-conflict", "thread-superseded", "thread-safety", "thread-north-attendance"];

/**
 * The question each canned chat answers, in the order the chat home offers them. Kept here, not read back from the chat,
 * so an owner who edits the chat's first question cannot change what the home offers. `routeQuestion` sends each to its chat.
 */
export const CANNED_QUESTIONS: Readonly<Record<string, string>> = {
  "thread-ecosystems": "What should Grade 7 study about ecosystems?",
  "thread-conflict": "When do lab hours end?",
  "thread-superseded": "What is the attendance policy?",
  "thread-safety": "What are the lab safety rules?",
  "thread-north-attendance": "What is the attendance policy?",
};

function routeQuestion(text: string, institutionId: string) {
  const value = text.toLowerCase();
  if (institutionId === "inst-north") {
    return value.includes("attendance") || value.includes("absence") || value.includes("field trip") ? "thread-north-attendance" : null;
  }
  if (institutionId !== "inst-sample") return null;
  if (value.includes("ecosystem") || value.includes("food web") || value.includes("decomposer")) {
    return "thread-ecosystems";
  }
  if (value.includes("lab hour") || value.includes("disagree")) return "thread-conflict";
  if (value.includes("lab safety") || value.includes("wash hands")) return "thread-safety";
  // The attendance thread answers from the current 2025 memo and names the 2024 memo only as history.
  if (value.includes("attendance") || value.includes("absence") || value.includes("superseded")) return "thread-superseded";
  return null;
}

const copyCitations = (citations: Citation[] | undefined) => citations?.map((citation) => ({ ...citation }));

function freshMessage(message: ChatMessage): ChatMessage {
  return {
    ...message,
    citations: copyCitations(message.citations),
    id: nid("msg"),
    createdAt: new Date().toISOString(),
    feedback: undefined,
    reason: undefined,
    earlier: undefined,
    followUps: undefined,
    status: "done",
  };
}

function declineMessage(content: string, kind: AnswerKind): ChatMessage {
  return { id: nid("msg"), role: "assistant", kind, content, createdAt: new Date().toISOString(), citations: [], source: "sample", status: "done" };
}

function searchCopy(message: ChatMessage): ChatMessage {
  const snippets = (message.citations ?? []).map((citation, index) => `- ${citation.snippet}⟦${index + 1}⟧`).join("\n");
  return { ...freshMessage(message), kind: "search", content: snippets || "Search only. The model is offline, and no page matched." };
}

/**
 * Chat never cites a page that is waiting for review or was rejected, whatever its scope. Superseded pages stay
 * citable so the superseded and conflict states keep working. A page with retrieval off is never cited. A page this store does not know is left alone: the
 * live library lives behind FastAPI.
 */
function citable(db: DB, citation: Citation) {
  const doc = db.documents.find((item) => item.id === citation.docId);
  // A slide source (retrieval off) was never indexed for chat, so it is not cited either.
  return !doc || (doc.status !== "pending" && doc.status !== "rejected" && doc.retrieval !== false);
}

/** Keeps the citations `allow` accepts and renumbers the markers. Nothing left to cite means the answer declines. */
function restrict(message: ChatMessage, allow: (citation: Citation) => boolean, decline: () => ChatMessage): { message: ChatMessage; changed: boolean } {
  const citations = message.citations ?? [];
  const keep = citations.map(allow);
  const kept = citations.filter((_citation, index) => keep[index]);
  if (kept.length === citations.length) return { message, changed: false };
  if (kept.length === 0) return { message: decline(), changed: true };
  return { message: { ...message, content: renumberMarkers(message.content, keep), citations: kept }, changed: true };
}

const answered = (message: ChatMessage) => message.role === "assistant" && (message.status === undefined || message.status === "done");

type Plan = { threadId: string; title?: string; cannedId?: string; message: ChatMessage };

/** Today's routing, unchanged: per-school canned threads, the asker's own copy and its reuse, decline, and the model-down search copy. */
function plan(question: string, ctx: AnswerContext): Plan {
  const { db, session, school } = ctx;
  // Out of scope goes first: it needs no page and no model, and never lands in a sample chat.
  if (isOutOfScope(question)) {
    return {
      threadId: ctx.threadId ?? nid("thread"),
      title: ctx.threadId ? undefined : questionTopic(question),
      message: declineMessage(OUT_OF_SCOPE, "out_of_scope"),
    };
  }
  const down = healthNow(db.healthChecks).model === "down";
  const knownId = routeQuestion(question, school);
  const known = knownId ? db.threads.find((thread) => thread.id === knownId && thread.institutionId === school) : undefined;
  // The canned chat answers from its id, so deleting or renaming it changes nothing for anyone else. The asker's own chat
  // is the canned chat itself when they own it and it is not deleted, else their copy, found by `cannedId` (never by title).
  // A deleted chat is not the asker's own any more: asking again starts a new one.
  const own = known
    ? known.ownerId === session.userId && !known.deletedAt
      ? known
      : db.threads.find((thread) => thread.ownerId === session.userId && !thread.deletedAt && thread.cannedId === known.id && thread.institutionId === school)
    : undefined;
  const visible = new Set(visibleDocs(db, session).map((doc) => doc.id));

  // A repeat ask on the asker's own known thread shows its answer again (the JSON ask). A follow-up, and every stream, gets a new message.
  const reusable = !ctx.threadId && ctx.reuseOwnAnswer !== false ? own?.messages.find(answered) : undefined;
  const sourceOf = known?.messages.find(answered);
  const foreign = Boolean(known) && known?.ownerId !== session.userId;

  let message: ChatMessage;
  if (reusable) {
    // Same message, same id, unless a page had to be dropped: then it is a new answer and gets a new id.
    const result = restrict(reusable, (citation) => citable(db, citation), () => declined(db, session));
    message = result.changed ? freshMessage(result.message) : result.message;
  } else if (sourceOf) {
    const result = restrict(sourceOf, (citation) => citable(db, citation) && (!foreign || visible.has(citation.docId)), () => declined(db, session));
    message = freshMessage(result.message);
  } else {
    message = declined(db, session);
  }
  if (down) message = sourceOf || reusable ? searchCopy(message) : declineMessage(OFFLINE, "search");

  const threadId = ctx.threadId ?? own?.id ?? nid("thread");
  const creates = !ctx.threadId && !own;
  // A copy keeps the sample's name, unless its owner gave the sample a name of their own.
  const title = creates ? (known && !known.titleEdited ? known.title : questionTopic(question)) : undefined;
  return { threadId, title, cannedId: creates ? known?.id : undefined, message };
}

function mockPaceMs() {
  const value = Number(process.env.HARNESS_MOCK_STREAM_MS ?? "30");
  return Number.isFinite(value) && value >= 0 ? value : 30;
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

/** Words with their trailing space, so a `⟦n⟧` marker (no spaces inside) always lands whole in one delta. */
function words(content: string) {
  const parts = content.match(/\s*\S+\s*/g);
  return parts && parts.join("") === content ? parts : content ? [content] : [];
}

export const mockAnswerer: Answerer = {
  async *answer(question, ctx) {
    const { threadId, title, cannedId, message } = plan(question, ctx);
    yield { type: "start", threadId, messageId: message.id, title, cannedId, kind: message.kind, source: message.source };
    if (ctx.signal.aborted) return;
    yield { type: "citations", citations: message.citations ?? [] };
    if (ctx.signal.aborted) return;
    const pace = ctx.paceMs ?? mockPaceMs();
    let first = true;
    for (const text of words(message.content)) {
      if (!first && pace > 0) await sleep(pace, ctx.signal);
      if (ctx.signal.aborted) return;
      first = false;
      yield { type: "delta", text };
      if (ctx.signal.aborted) return;
    }
    yield { type: "done", message: { ...message, citations: copyCitations(message.citations), status: "done" } };
  },
};

type LiveReply = {
  declined?: boolean;
  answer?: string;
  citations?: { id: string; docId: string; page: number; snippet: string; title: string }[];
};

/** Today's FastAPI call. A failure returns null, and the caller falls back to the mock like it always has. */
async function fetchLive(question: string, session: Session, signal: AbortSignal): Promise<LiveReply | null> {
  const base = process.env.NEXT_PUBLIC_FASTAPI_URL || "http://127.0.0.1:8000";
  try {
    const response = await fetch(`${base}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${session.apiToken}` },
      body: JSON.stringify({ query: question }),
      cache: "no-store",
      signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as LiveReply;
  } catch {
    return null;
  }
}

/** B1 swaps this body for a streaming FastAPI call. Nothing outside this object changes. */
export const liveAnswerer: Answerer = {
  async *answer(question, ctx) {
    const data = await fetchLive(question, ctx.session, ctx.signal);
    if (ctx.signal.aborted) return;
    if (!data) {
      yield* mockAnswerer.answer(question, ctx);
      return;
    }
    const visible = new Set(visibleDocs(ctx.db, ctx.session).map((doc) => doc.id));
    const drafted: ChatMessage = {
      id: nid("msg"),
      role: "assistant",
      kind: data.declined ? "decline" : "grounded",
      content: data.answer || "No answer returned.",
      createdAt: new Date().toISOString(),
      citations: (data.citations ?? []).map((citation) => ({
        id: citation.id,
        docId: citation.docId,
        title: citation.title,
        page: citation.page,
        snippet: citation.snippet,
        highlightTop: 30,
        highlightHeight: 16,
        status: "current" as const,
      })),
      source: "live",
    };
    // Approved and visible pages only. A page this store does not know belongs to the live library and passes.
    const { message } = restrict(drafted, (citation) => citable(ctx.db, citation) && (visible.has(citation.docId) || !ctx.db.documents.some((doc) => doc.id === citation.docId)), () => declined(ctx.db, ctx.session));
    const final: ChatMessage = { ...message, id: drafted.id, source: "live", status: "done" };
    yield { type: "start", threadId: ctx.threadId ?? nid("thread"), messageId: final.id, title: ctx.threadId ? undefined : questionTopic(question), kind: final.kind, source: "live" };
    yield { type: "citations", citations: final.citations ?? [] };
    yield { type: "delta", text: final.content };
    yield { type: "done", message: final };
  },
};

export function answererFor(session: Session): Answerer {
  return process.env.NEXT_PUBLIC_HARNESS_API === "fastapi" && session.apiToken ? liveAnswerer : mockAnswerer;
}
