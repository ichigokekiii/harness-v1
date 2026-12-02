import type { ChatMessage, DB, Session } from "../src/lib/domain";
import { MARKER, remarkCitations, renumberMarkers, stripMarkers, type MdNode } from "../src/lib/markdown-citations";
import { mockAnswerer, type Answerer, type AnswerContext, type AnswerEvent } from "../src/server/answerer";
import { freshDb, loadDb, resetDb } from "../src/server/db";
import { beginTurn, finishTurn } from "../src/server/turns";

// Chat checks. Later Phase 3 tasks append blocks below.
const check = (label: string, actual: unknown, wanted: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
    console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
    process.exit(1);
  }
};

// P3.1 markers
const sample = "Producers make food.⟦1⟧ Decomposers recycle.⟦2⟧ Extra.⟦9⟧";
const tree = (text: string): MdNode => ({
  type: "root",
  children: [{ type: "paragraph", children: [{ type: "text", value: text }] }],
});
const cites = (node: MdNode): MdNode[] => (node.type === "citation" ? [node] : (node.children ?? []).flatMap(cites));
const texts = (node: MdNode): string[] => (node.type === "text" ? [node.value ?? ""] : (node.children ?? []).flatMap(texts));

const root = tree(sample);
remarkCitations({ count: 2 })(root);
const found = cites(root);
check("two cite nodes", found.map((node) => node.index), [1, 2]);
check("cite sentence text", found.map((node) => texts(node).join("")), ["Producers make food.", " Decomposers recycle."]);
check("out of range marker stays literal", texts(root).filter((value) => !found.some((node) => texts(node).includes(value))), [" Extra.⟦9⟧"]);
check("stripMarkers", stripMarkers(sample), "Producers make food. Decomposers recycle. Extra.");
check("MARKER matches whole markers", sample.match(MARKER)?.length, 3);

const mixed = tree("Intro line. Cited line.⟦1⟧");
remarkCitations({ count: 1 })(mixed);
check("only the cited sentence is wrapped", [texts(mixed)[0], cites(mixed).map((node) => texts(node).join(""))], ["Intro line.", [" Cited line."]]);

const none = tree("No citations here.");
remarkCitations({ count: 0 })(none);
check("no markers, no cite nodes", cites(none).length, 0);

check("renumber drops a removed source and shifts the rest", renumberMarkers("A.⟦1⟧ B.⟦2⟧ C.⟦3⟧ D.⟦9⟧", [true, false, true]), "A.⟦1⟧ B. C.⟦2⟧ D.⟦9⟧");

// P3.2 answerer
const teacher: Session = { userId: "user-faculty", role: "faculty", name: "Demo Teacher", username: "faculty", provider: "credentials", exp: 0 };
const ecosystems = "What should Grade 7 study about ecosystems?";
const context = (db: DB, extra: Partial<AnswerContext> = {}): AnswerContext => ({
  db,
  session: teacher,
  school: "inst-sample",
  threadId: null,
  signal: new AbortController().signal,
  paceMs: 0,
  ...extra,
});
const collect = async (events: AsyncIterable<AnswerEvent>, until?: (event: AnswerEvent, seen: AnswerEvent[]) => void) => {
  const seen: AnswerEvent[] = [];
  for await (const event of events) {
    seen.push(event);
    until?.(event, seen);
  }
  return seen;
};
const doneOf = (events: AnswerEvent[]): ChatMessage => {
  const last = events.at(-1);
  if (last?.type !== "done") throw new Error("the stream did not end with done");
  return last.message;
};
const questionRows = (db: DB) => db.audit.filter((event) => event.meta?.kind === "question");

async function answererChecks() {
  const db = freshDb();
  const seeded = db.threads.find((thread) => thread.id === "thread-ecosystems")?.messages[1];
  const events = await collect(mockAnswerer.answer(ecosystems, context(db)));
  check("event order", [events[0]?.type, events[1]?.type, events.at(-1)?.type], ["start", "citations", "done"]);
  check("only deltas in between", [...new Set(events.slice(2, -1).map((event) => event.type))], ["delta"]);
  const firstMarked = events.findIndex((event) => event.type === "delta" && event.text.includes("⟦1⟧"));
  check("citations come before the first delta that uses them", events.findIndex((event) => event.type === "citations") < firstMarked, true);
  const text = events.flatMap((event) => (event.type === "delta" ? [event.text] : [])).join("");
  check("deltas rebuild the seeded content", text, seeded?.content);
  check("a marker is never split across deltas", events.every((event) => event.type !== "delta" || (event.text.match(/⟦/g) ?? []).length === (event.text.match(/⟧/g) ?? []).length), true);
  const start = events[0];
  check("start and done name the same message", start?.type === "start" && start.messageId === doneOf(events).id, true);

  const controller = new AbortController();
  let deltas = 0;
  const cut = await collect(mockAnswerer.answer(ecosystems, context(db, { signal: controller.signal })), (event) => {
    if (event.type === "delta" && ++deltas === 3) controller.abort();
  });
  check("abort after the third delta ends with no done", [cut.filter((event) => event.type === "delta").length, cut.some((event) => event.type === "done")], [3, false]);

  // R5: a citation whose page is pending is dropped and the markers renumber.
  const pending = freshDb();
  const safety = pending.documents.find((doc) => doc.id === "doc-safety");
  if (safety) safety.status = "pending";
  const dropped = doneOf(await collect(mockAnswerer.answer(ecosystems, context(pending))));
  check("a pending page is not cited", [dropped.citations?.map((citation) => citation.docId), dropped.content.includes("⟦2⟧")], [["doc-ecosystems"], false]);

  // An unknown question declines and starts its own thread.
  const unknown = await collect(mockAnswerer.answer("Plan my weekend trip", context(db)));
  const decline = doneOf(unknown);
  check("unknown question declines", [decline.kind, decline.citations], ["decline", []]);
  const first = unknown[0];
  check("unknown question gets a new thread", first?.type === "start" && first.threadId !== "thread-ecosystems", true);

  // finishTurn: stopped writes one row keyed by the message id, regenerate adds none.
  const turnDb = freshDb();
  const base = { session: teacher, school: "inst-sample" };
  const stopped = doneOf(await collect(mockAnswerer.answer("Plan my weekend trip", context(turnDb))));
  const unknownStart = (await collect(mockAnswerer.answer("Plan my weekend trip", context(turnDb))))[0];
  if (unknownStart?.type !== "start") throw new Error("no start");
  const threadId = unknownStart.threadId;
  const partial: ChatMessage = { ...stopped, id: "msg-p32", content: "No reliable", status: "stopped" };
  const rowsBefore = questionRows(turnDb).length;
  finishTurn(turnDb, { ...base, threadId, question: "Plan my weekend trip", end: { status: "stopped", message: partial }, mode: "new" });
  const rows = questionRows(turnDb);
  check("stopped writes one audit row", rows.length - rowsBefore, 1);
  check("the row is keyed by the message id", rows[0]?.meta?.kind === "question" && rows[0].meta.messageId, "msg-p32");
  const saved = turnDb.threads.find((thread) => thread.id === threadId);
  check("the new thread holds the question and the stopped body", [saved?.messages.map((message) => message.role), saved?.messages[1]?.status, saved?.messages[1]?.content], [["user", "assistant"], "stopped", "No reliable"]);

  const full: ChatMessage = { ...partial, content: "No reliable passage in the approved library matches that question.", status: "done" };
  finishTurn(turnDb, { ...base, threadId, question: "Plan my weekend trip", end: { status: "done", message: full }, mode: "regenerate" });
  check("regenerate adds no row", questionRows(turnDb).length - rowsBefore, 1);
  const regenerated = turnDb.threads.find((thread) => thread.id === threadId)?.messages[1];
  check("a stopped body goes into earlier", [regenerated?.earlier?.length, regenerated?.earlier?.[0]?.content, regenerated?.status], [1, "No reliable", "done"]);

  // R13: after an error there is no row, and a regenerate creates it without keeping the errored partial.
  const errorDb = freshDb();
  const errorRows = questionRows(errorDb).length;
  const broken: ChatMessage = { ...stopped, id: "msg-p32-err", content: "No rel", status: "error" };
  finishTurn(errorDb, { ...base, threadId: "thread-p32-err", question: "Plan my weekend trip", end: { status: "error", message: broken }, mode: "new" });
  check("an error writes no row", questionRows(errorDb).length - errorRows, 0);
  check("the errored partial is kept on the thread", errorDb.threads.find((thread) => thread.id === "thread-p32-err")?.messages[1]?.status, "error");
  finishTurn(errorDb, { ...base, threadId: "thread-p32-err", question: "Plan my weekend trip", end: { status: "done", message: { ...broken, content: "Done.", status: "done" } }, mode: "regenerate" });
  const retried = errorDb.threads.find((thread) => thread.id === "thread-p32-err")?.messages[1];
  check("retry creates the row and drops the errored partial", [questionRows(errorDb).length - errorRows, retried?.earlier, retried?.status], [1, undefined, "done"]);

  // R6: a follow-up with a threadId appends to that thread.
  const followDb = freshDb();
  const follow = await collect(mockAnswerer.answer("What is the attendance policy?", context(followDb, { threadId: "thread-ecosystems" })));
  const followStart = follow[0];
  check("a follow-up continues the thread", followStart?.type === "start" && followStart.threadId, "thread-ecosystems");
  finishTurn(followDb, { ...base, threadId: "thread-ecosystems", question: "What is the attendance policy?", end: { status: "done", message: doneOf(follow) }, mode: "new" });
  check("the follow-up appends two messages", followDb.threads.find((thread) => thread.id === "thread-ecosystems")?.messages.map((message) => message.role), ["user", "assistant", "user", "assistant"]);

  // Today's repeat ask on a known thread adds no message, only a row.
  const repeatDb = freshDb();
  const repeat = await collect(mockAnswerer.answer(ecosystems, context(repeatDb)));
  const repeatStart = repeat[0];
  if (repeatStart?.type !== "start") throw new Error("no start");
  finishTurn(repeatDb, { ...base, threadId: repeatStart.threadId, question: ecosystems, end: { status: "done", message: doneOf(repeat) }, mode: "new" });
  check("a repeat ask leaves the thread as it was", [repeatDb.threads.find((thread) => thread.id === "thread-ecosystems")?.messages.length, questionRows(repeatDb).length - questionRows(freshDb()).length], [2, 1]);

  // One audit row per message id: asking the same canned question twice is two questions, but only one row names the message.
  const twiceDb = freshDb();
  const questionsBefore = questionRows(twiceDb).length;
  for (let round = 0; round < 2; round += 1) {
    const events = await collect(mockAnswerer.answer(ecosystems, context(twiceDb)));
    const opening = events[0];
    if (opening?.type !== "start") throw new Error("no start");
    finishTurn(twiceDb, { ...base, threadId: opening.threadId, question: ecosystems, end: { status: "done", message: doneOf(events) }, mode: "new" });
  }
  check("asking twice keeps one answer message", twiceDb.threads.find((thread) => thread.id === "thread-ecosystems")?.messages.length, 2);
  check("asking twice counts two questions", questionRows(twiceDb).length - questionsBefore, 2);
  check("exactly one row carries the message id", questionRows(twiceDb).filter((event) => event.meta?.kind === "question" && event.meta.messageId === "msg-eco-assistant").length, 1);

  // A copy never shares citation objects with the thread it came from.
  const mira = freshDb();
  const sibling = mira.users.find((user) => user.username === "mira");
  if (!sibling) throw new Error("no second teacher");
  const copied = doneOf(await collect(mockAnswerer.answer(ecosystems, context(mira, { session: { ...teacher, userId: sibling.id, username: "mira" } }))));
  const canned = mira.threads.find((thread) => thread.id === "thread-ecosystems")?.messages[1];
  check("a copy has its own citations", [copied.citations?.length, copied.citations === canned?.citations, copied.citations?.[0] === canned?.citations?.[0]], [2, false, false]);
  const own = doneOf(await collect(mockAnswerer.answer(ecosystems, context(mira))));
  check("a reused answer has its own citations too", [own.citations === canned?.citations, own.citations?.[0] === canned?.citations?.[0]], [false, false]);

  // A hang-up on the very event that reports an error still settles as an error: partial saved, no audit row.
  process.env.VERCEL = "1"; // keeps this check's store in /tmp
  resetDb();
  const failing: Answerer = {
    async *answer() {
      yield { type: "start", threadId: "thread-p32-hangup", messageId: "msg-p32-hangup", kind: "decline" };
      yield { type: "citations", citations: [] };
      yield { type: "delta", text: "No reliable " };
      yield { type: "error", message: "boom" };
    },
  };
  const rowsAtStart = questionRows(loadDb()).length;
  const began = await beginTurn({ answerer: failing, ...base, question: "Plan my weekend trip", context: { db: loadDb(), session: teacher, school: "inst-sample", threadId: null, paceMs: 0 }, controller: new AbortController(), mode: "new" });
  if (!began.ok) throw new Error("turn did not begin");
  for (;;) {
    const next = await began.turn.events.next();
    if (next.done || next.value.type === "error") break;
  }
  await began.turn.events.return(undefined);
  const hungUp = loadDb().threads.find((thread) => thread.id === "thread-p32-hangup");
  check("hanging up at the error event saves an error, not a stop", [hungUp?.messages[1]?.status, hungUp?.messages[1]?.content], ["error", "No reliable "]);
  check("and writes no audit row", questionRows(loadDb()).length - rowsAtStart, 0);
  delete process.env.VERCEL;
}

answererChecks().then(
  () => console.log("chat ok"),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
