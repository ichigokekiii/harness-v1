import type { AnswerVersion, ChatMessage, Citation, DB, FeedbackReason, MessageStatus, Session, Thread } from "@/lib/domain";
import { CANNED_THREAD_IDS } from "@/server/canned";
import { CANNED_QUESTIONS, questionTopic, type Answerer, type AnswerContext, type AnswerEvent, type StartEvent } from "@/server/answerer";
import { addAudit, nid, updateDb } from "@/server/db";

/*
 * A turn is one question and its answer. The Answerer only produces events; this file is the only place a turn
 * is written to the store. Both transports (JSON ask, NDJSON stream) go through `beginTurn`, which settles the
 * turn exactly once when the stream ends, is stopped, fails, or the client hangs up.
 */

type TurnEnd = { status: Exclude<MessageStatus, "streaming">; message: ChatMessage };
type TurnMode = "new" | "regenerate" | "edit";

type FinishInput = {
  session: Session;
  school: string;
  threadId: string;
  question: string;
  end: TurnEnd;
  mode: TurnMode;
  /** The new thread's title when this turn creates it. Defaults to the question. */
  title?: string;
  /** The canned chat a new thread is a copy of. */
  cannedId?: string;
  /** For "edit": the user message whose text is replaced and after which everything is dropped. */
  userMessageId?: string;
};

const inFlight = new Set<string>();

/** Threads with an answer being written right now, in this process. A second stream on one of them is refused with 409. */
export function streamingThreads(): Set<string> {
  return inFlight;
}

/**
 * Deleting a page wipes every answer that cited it, because the text can quote the page. An answer whose latest body
 * cited it is replaced whole. An older version that cited it is dropped and the rest of the answer stays.
 */
export function wipeCitingAnswers(db: DB, documentId: string): void {
  const cites = (citations: Citation[] | undefined) => citations?.some((citation) => citation.docId === documentId) ?? false;
  // The frozen canned answers are wiped too, or the next copy of a sample chat would quote the deleted page.
  for (const message of [...db.threads.flatMap((thread) => thread.messages), ...Object.values(db.cannedAnswers)]) {
    if (cites(message.citations)) {
      message.kind = "decline";
      message.content = "This answer was removed because its source was deleted.";
      message.citations = [];
      message.earlier = undefined;
      message.followUps = undefined;
    } else if (message.earlier?.some((version) => cites(version.citations))) {
      const kept = message.earlier.filter((version) => !cites(version.citations));
      message.earlier = kept.length > 0 ? kept : undefined;
    }
  }
}

/**
 * Drops the chats that were deleted more than `windowMs` before `at`: they can no longer be restored. The sample chats that
 * canned answers come from are only ever hidden, so they stay.
 */
export function purgeDeletedThreads(db: DB, at: number, windowMs: number): void {
  db.threads = db.threads.filter((thread) => !thread.deletedAt || CANNED_THREAD_IDS.includes(thread.id) || at - Date.parse(thread.deletedAt) <= windowMs);
}

function questionRow(db: DB, messageId: string) {
  return db.audit.find((event) => event.meta?.kind === "question" && event.meta.messageId === messageId);
}

/**
 * Writes the answer and its audit row. Call it inside one `updateDb`.
 *  - "new": appends the question and the answer, creating the thread when it does not exist. When the thread already
 *    holds a message with the answer's id (asking a known question again) the thread is left as it was. Writes a row
 *    unless the answer errored.
 *  - "regenerate": replaces the message with that id, keeping the old body in `earlier` (a stopped body is kept, an
 *    errored partial is not). Updates the question's row instead of adding one, and creates it when it is missing.
 *  - "edit": replaces the text of `userMessageId`, drops everything after it, appends the answer, and writes a new row.
 */
export function finishTurn(db: DB, input: FinishInput): void {
  const { session, school, threadId, question, end, mode } = input;
  const now = new Date().toISOString();
  const message: ChatMessage = { ...end.message, status: end.status };
  const citations = message.kind === "decline" ? [] : (message.citations ?? []);
  const answered = end.status !== "error" && citations.length > 0;
  const documentIds = [...new Set(citations.map((citation) => citation.docId))];
  // An out-of-scope question is not a gap in the school's documents, so the admin Home leaves it out (R22).
  const outOfScope = message.kind === "out_of_scope" ? ({ outOfScope: true } as const) : {};

  let thread = db.threads.find((item) => item.id === threadId);

  if (mode === "regenerate") {
    const previous = thread?.messages.find((item) => item.id === message.id && item.role === "assistant");
    if (!thread || !previous) return;
    const kept: AnswerVersion[] = previous.earlier ?? [];
    const earlier: AnswerVersion[] =
      previous.status === "error"
        ? kept
        : [...kept, { content: previous.content, kind: previous.kind ?? "grounded", citations: previous.citations ?? [], status: previous.status ?? "done", createdAt: previous.createdAt }];
    const next: ChatMessage = { ...message, earlier: earlier.length > 0 ? earlier : undefined, feedback: undefined, reason: undefined };
    thread.messages = thread.messages.map((item) => (item.id === message.id ? next : item));
    thread.updatedAt = now;
    if (end.status === "error") return;
    const row = questionRow(db, message.id);
    if (row?.meta?.kind === "question") {
      // A new body is a new answer to rate: the old rating goes with the old body.
      row.meta = { kind: "question", topic: row.meta.topic, answered, documentIds, messageId: message.id, ...outOfScope };
      return;
    }
  } else {
    if (!thread) {
      thread = { id: threadId, title: input.title ?? questionTopic(question), ownerId: session.userId, institutionId: school, updatedAt: now, messages: [] };
      if (input.cannedId) thread.cannedId = input.cannedId;
      db.threads.unshift(thread);
    }
    const editAt = mode === "edit" ? thread.messages.findIndex((item) => item.id === input.userMessageId && item.role === "user") : -1;
    if (editAt >= 0) {
      const edited = thread.messages[editAt];
      thread.messages = [...thread.messages.slice(0, editAt), { ...edited, content: question }, message];
      thread.updatedAt = now;
      // The chat is named after its first question, unless the person gave it a name of their own.
      if (editAt === 0 && !thread.titleEdited) thread.title = questionTopic(question);
    } else if (!thread.messages.some((item) => item.id === message.id)) {
      thread.messages.push({ id: nid("msg"), role: "user", content: question, createdAt: now }, message);
      thread.updatedAt = now;
    }
  }

  if (end.status === "error") return;
  // One row per message id: asking a known question again is a new question, but the row that already names the message keeps it.
  const claimed = questionRow(db, message.id) !== undefined;
  // The question sits just before its answer. If the answer is not in the chat, file the row under the question itself.
  const asked = (thread?.messages.findIndex((item) => item.id === message.id) ?? -1) - 1;
  addAudit(db, {
    actor: session.name,
    action: "ask",
    actorId: session.userId,
    detail: question.slice(0, 120),
    institutionId: school,
    meta: { kind: "question", topic: asked >= 0 && thread ? topicAt(thread, asked) : questionTopic(question), answered, documentIds, ...(claimed ? {} : { messageId: message.id }), ...outOfScope },
  });
}

/** The topic of the user message at `index` in a chat: the chat's own title for its first question, else the question. A renamed chat's title is the person's, not a topic. */
function topicAt(thread: Thread, index: number): string {
  const content = thread.messages[index]?.content ?? "";
  // The sample's own question, asked again in its chat or a copy, is still that sample's topic.
  const sample = CANNED_QUESTIONS[thread.cannedId ?? thread.id];
  const isSample = sample !== undefined && sample.toLowerCase() === content.trim().toLowerCase();
  return (index === 0 || isSample) && !thread.titleEdited ? thread.title : questionTopic(content);
}

/**
 * The topic a "Report missing document" ticket is filed under: the one the chat's last question went to the admin Home
 * under, so the ticket matches that gap. Read from the question's row when it has one.
 */
export function ticketTopic(db: DB, thread: Thread): string {
  const lastUser = thread.messages.map((message) => message.role).lastIndexOf("user");
  if (lastUser < 0) return thread.title;
  const answerId = thread.messages[lastUser + 1]?.id;
  const row = answerId ? questionRow(db, answerId) : undefined;
  return row?.meta?.kind === "question" ? row.meta.topic : topicAt(thread, lastUser);
}

export type Rating = { rating: "up" | "down"; reason?: FeedbackReason } | { rating: null };

/**
 * Sets (or with `rating: null` clears) the thumb on one answer. Call it inside one `updateDb`. The message holds it, and so
 * does the question's audit row (the one that carries the message id), so the admin Home counts one rating per answer.
 * An answer with no row of its own (a seeded one, a repeat ask) keeps the rating on the message only, and `counted` is false.
 * Returns null when the thread has no assistant message with that id.
 */
export function rateAnswer(db: DB, threadId: string, messageId: string, input: Rating): { counted: boolean } | null {
  const message = db.threads.find((item) => item.id === threadId)?.messages.find((item) => item.id === messageId && item.role === "assistant");
  if (!message) return null;
  // A reason only goes with a thumbs down, so switching to up clears it.
  const rating = input.rating ?? undefined;
  const reason = input.rating === "down" ? input.reason : undefined;
  message.feedback = rating;
  message.reason = reason;
  const row = questionRow(db, messageId);
  if (row?.meta?.kind === "question") {
    const { kind, topic, answered, documentIds, messageId: rowMessageId, outOfScope } = row.meta;
    row.meta = { kind, topic, answered, documentIds, messageId: rowMessageId, ...(outOfScope ? { outOfScope } : {}), ...(rating ? { rating } : {}), ...(reason ? { reason } : {}) };
    return { counted: true };
  }
  return { counted: false };
}

/** Folds the events of one turn, so a stopped or failed stream can still be saved as the partial answer it was. */
function trackTurn() {
  let start: StartEvent | undefined;
  let citations: Citation[] = [];
  let text = "";
  let done: ChatMessage | undefined;
  return {
    apply(event: AnswerEvent) {
      switch (event.type) {
        case "start":
          start = event;
          break;
        case "citations":
          citations = event.citations;
          break;
        case "delta":
          text += event.text;
          break;
        case "done":
          done = event.message;
          break;
        case "error":
          break;
        default: {
          const unhandled: never = event;
          throw new Error(`Unhandled answer event: ${JSON.stringify(unhandled)}`);
        }
      }
    },
    finished: () => Boolean(done),
    /** The answer as it should be saved: the final message when there was one, else what arrived so far. */
    end(status: "stopped" | "error"): TurnEnd | null {
      if (done) return { status: "done", message: done };
      if (!start) return null;
      const partial: ChatMessage = {
        id: start.messageId,
        role: "assistant",
        kind: start.kind ?? (citations.length > 0 ? "grounded" : "decline"),
        content: text,
        createdAt: new Date().toISOString(),
        citations,
        source: start.source ?? "sample",
      };
      return { status, message: partial };
    },
  };
}

export type Turn = {
  start: StartEvent;
  /** Every event including `start`. Ends after `done` or `error`. The turn is saved when this ends or is returned early. */
  events: AsyncGenerator<AnswerEvent>;
  abort: () => void;
};

type BeganTurn = { ok: true; turn: Turn } | { ok: false; status: 409 | 502; error: string };

const BUSY = "An answer is still being written.";
const FAILED = "The answer could not be finished.";

/** Test hook (never in production): ends the stream with `error` once `count` deltas went out. */
async function* failAfter(events: AsyncIterable<AnswerEvent>, count: number): AsyncGenerator<AnswerEvent> {
  let sent = 0;
  for await (const event of events) {
    if ((event.type === "delta" || event.type === "done") && sent >= count) {
      yield { type: "error", message: `Test failure after ${count} deltas.` };
      return;
    }
    if (event.type === "delta") sent += 1;
    yield event;
  }
}

/** Writes a new body over an existing message: the answer keeps `id`, whatever the Answerer picked. */
async function* withMessageId(events: AsyncIterable<AnswerEvent>, id: string): AsyncGenerator<AnswerEvent> {
  for await (const event of events) {
    if (event.type === "start") yield { ...event, messageId: id };
    else if (event.type === "done") yield { ...event, message: { ...event.message, id } };
    else yield event;
  }
}

export async function beginTurn(input: {
  answerer: Answerer;
  session: Session;
  school: string;
  question: string;
  context: Omit<AnswerContext, "signal">;
  /** Aborting this stops the Answerer. The caller wires the request's own signal and a client hang-up to it. */
  controller: AbortController;
  mode: TurnMode;
  /** For "regenerate": the message being rewritten. */
  messageId?: string;
  /** For "edit": the user message whose text is replaced. */
  userMessageId?: string;
  failAfter?: number;
}): Promise<BeganTurn> {
  const { session, school, question, controller, mode } = input;
  const busy = (): BeganTurn => ({ ok: false, status: 409, error: BUSY });
  if (input.context.threadId && inFlight.has(input.context.threadId)) return busy();

  const answered = input.answerer.answer(question, { ...input.context, signal: controller.signal });
  const source = input.messageId ? withMessageId(answered, input.messageId) : answered;
  const iterator = (input.failAfter === undefined ? source : failAfter(source, input.failAfter))[Symbol.asyncIterator]();
  const first = await iterator.next();
  const opening = first.done ? undefined : first.value;
  if (opening?.type !== "start") {
    controller.abort();
    await iterator.return?.();
    return { ok: false, status: 502, error: opening?.type === "error" ? opening.message : FAILED };
  }
  if (inFlight.has(opening.threadId)) {
    controller.abort();
    await iterator.return?.();
    return busy();
  }
  const started: StartEvent = opening;
  inFlight.add(started.threadId);

  const tracker = trackTurn();
  async function* run(): AsyncGenerator<AnswerEvent> {
    let failed = false;
    try {
      tracker.apply(started);
      yield started;
      for (;;) {
        const next = await iterator.next();
        if (next.done) break;
        tracker.apply(next.value);
        // Before the yield: a hang-up at that yield must still settle as an error, not a stop.
        if (next.value.type === "error") failed = true;
        yield next.value;
        if (next.value.type === "error" || next.value.type === "done") return;
      }
      if (!controller.signal.aborted) {
        failed = true;
        yield { type: "error", message: FAILED };
      }
    } catch {
      failed = true;
      yield { type: "error", message: FAILED };
    } finally {
      inFlight.delete(started.threadId);
      // `done` has already gone to the client by now. If the save below fails it is only logged, so the client can see
      // done for an unsaved turn. Accepted for the mock store.
      const end = tracker.end(failed ? "error" : "stopped");
      if (end) {
        try {
          updateDb((db) => finishTurn(db, { session, school, threadId: started.threadId, question, end, mode, title: started.title, cannedId: started.cannedId, userMessageId: input.userMessageId }));
        } catch (cause) {
          console.error("Could not save the turn.", cause);
        }
      }
      controller.abort();
      try {
        await iterator.return?.();
      } catch {
        // The adapter is already closed.
      }
    }
  }
  return { ok: true, turn: { start: started, events: run(), abort: () => controller.abort() } };
}

/** Runs a turn to its end without a client, for the JSON transport. Returns how it ended. */
export async function drain(turn: Turn): Promise<"done" | "stopped" | "error"> {
  let last: AnswerEvent["type"] = "start";
  for await (const event of turn.events) last = event.type;
  return last === "done" ? "done" : last === "error" ? "error" : "stopped";
}

/** One AnswerEvent per line. Hanging up aborts the Answerer and saves what arrived as a stopped answer. */
export function ndjsonStream(turn: Turn): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(stream) {
      try {
        const next = await turn.events.next();
        if (next.done) stream.close();
        else stream.enqueue(encoder.encode(`${JSON.stringify(next.value)}\n`));
      } catch {
        stream.close();
      }
    },
    async cancel() {
      turn.abort();
      await turn.events.return(undefined);
    },
  });
}
