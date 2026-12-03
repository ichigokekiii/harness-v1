import type { ChatMessage, DB, Session } from "../src/lib/domain";
import { MARKER, copyWithSources, remarkCitations, renumberMarkers, stripMarkers, type MdNode } from "../src/lib/markdown-citations";
import { CANNED_QUESTIONS, OUT_OF_SCOPE_QUESTIONS, mockAnswerer, suggestKeywords, type Answerer, type AnswerContext, type AnswerEvent } from "../src/server/answerer";
import { answerFlag, canReport } from "../src/lib/answer-kind";
import type { AnswerKind } from "../src/lib/domain";
import { recordCheck } from "../src/server/health";
import { groupThreads, matchLine } from "../src/lib/chat-history";
import { freshDb, loadDb, resetDb, visibleDocs } from "../src/server/db";
import { buildChatHome } from "../src/server/chat-home";
import { draftedLabel, frameCount, REVIEW_NOTE } from "../src/lib/space-log";
import { beginTurn, finishTurn, purgeDeletedThreads, ticketTopic, wipeCitingAnswers } from "../src/server/turns";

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

// P3.6 history groups: calendar days in this machine's time zone, empty groups left out.
const at = (days: number, hour: number, minute = 0) => new Date(2026, 11, 3 - days, hour, minute).toISOString();
const noon = new Date(2026, 11, 3, 12, 0).getTime();
const groupOf = (updatedAt: string, pinned?: boolean) => groupThreads([{ updatedAt, pinned }], noon)[0]?.group;
check("an hour ago is Today", groupOf(at(0, 11)), "Today");
check("this morning is Today even when it is more than 24h ago in clock terms", groupOf(at(0, 0, 1)), "Today");
check("yesterday 23:59 is Yesterday", groupOf(at(1, 23, 59)), "Yesterday");
check("exactly 3 days ago is Previous 7 days", groupOf(at(3, 12)), "Previous 7 days");
check("2 days ago starts Previous 7 days", groupOf(at(2, 8)), "Previous 7 days");
check("7 days ago ends Previous 7 days", groupOf(at(7, 12)), "Previous 7 days");
check("8 days ago is Previous 30 days", groupOf(at(8, 12)), "Previous 30 days");
check("30 days ago ends Previous 30 days", groupOf(at(30, 12)), "Previous 30 days");
check("31 days ago is Older", groupOf(at(31, 12)), "Older");
check("a pinned old chat is Pinned", groupOf(at(90, 12), true), "Pinned");
check("a time in the future is Today", groupOf(at(-1, 12)), "Today");
check("a bad date is Older", groupOf("not a date"), "Older");

const mixed6 = [
  { id: "old", updatedAt: at(40, 9) },
  { id: "pin-old", updatedAt: at(50, 9), pinned: true },
  { id: "today-early", updatedAt: at(0, 8) },
  { id: "yest", updatedAt: at(1, 20) },
  { id: "today-late", updatedAt: at(0, 11) },
  { id: "pin-new", updatedAt: at(5, 9), pinned: true },
];
check(
  "groups come in order, pinned first, newest first, empty groups omitted",
  groupThreads(mixed6, noon).map((entry) => [entry.group, entry.threads.map((thread) => thread.id)]),
  [["Pinned", ["pin-new", "pin-old"]], ["Today", ["today-late", "today-early"]], ["Yesterday", ["yest"]], ["Older", ["old"]]],
);
check("no chats, no groups", groupThreads([], noon), []);

// P3.6 search line: the first message line that holds the text, markers removed, at most 120 characters.
const chat = (...lines: string[]) => ({ messages: lines.map((content, index) => ({ id: `m${index}`, role: "user" as const, content, createdAt: at(0, 9) })) });
check("matchLine finds the first line with the text", matchLine(chat("Hello there", "Plan the Quiz on Friday\nSecond line"), "quiz"), "Plan the Quiz on Friday");
check("matchLine ignores citation markers", matchLine(chat("Food webs.⟦1⟧ Decomposers recycle.⟦2⟧"), "recycle"), "Food webs. Decomposers recycle.");
check("matchLine is null when nothing matches", matchLine(chat("Hello"), "zebra"), null);
check("matchLine is null for an empty query", matchLine(chat("Hello"), "  "), null);
const long = `${"a".repeat(150)} needle ${"b".repeat(150)}`;
const clipped = matchLine(chat(long), "needle") ?? "";
check("matchLine keeps the match inside 120 characters", [clipped.length <= 120, clipped.includes("needle")], [true, true]);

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

  // R5 for the asker's own upload: their personal page is in the visible set, so only its status keeps it out of an answer.
  const upload = () => {
    const own = freshDb();
    const eco = own.threads.find((thread) => thread.id === "thread-ecosystems")?.messages[1];
    const cite = eco?.citations?.[1];
    if (!eco || !cite) throw new Error("the seeded answer has no second citation");
    cite.docId = "doc-own-upload";
    own.documents.unshift({
      id: "doc-own-upload", title: "My unit notes", scope: "personal", ownerId: teacher.userId, institutionId: "inst-sample", department: "Science", subject: "General", grade: "Grade 7",
      kind: "pdf", visibility: "private", status: "pending", retrieval: true, version: 1, pageCount: 1, updatedAt: new Date().toISOString(), versions: [],
    });
    return own;
  };
  const askedOf = async (db: DB) => doneOf(await collect(mockAnswerer.answer(ecosystems, context(db))));
  const pendingOwn = upload();
  check("the asker's own pending upload is visible to them", visibleDocs(pendingOwn, teacher).some((doc) => doc.id === "doc-own-upload"), true);
  const ownDropped = await askedOf(pendingOwn);
  check("their own pending upload is not cited and the markers renumber", [ownDropped.citations?.map((citation) => citation.docId), ownDropped.content.includes("⟦2⟧")], [["doc-ecosystems"], false]);
  const approvedOwn = upload();
  const ownDoc = approvedOwn.documents.find((doc) => doc.id === "doc-own-upload");
  if (ownDoc) ownDoc.status = "approved";
  const ownKept = await askedOf(approvedOwn);
  check("the same upload once approved survives the filter", [ownKept.citations?.map((citation) => citation.docId), ownKept.content.includes("⟦2⟧")], [["doc-ecosystems", "doc-own-upload"], true]);
  const slideSource = upload();
  const slide = slideSource.documents.find((doc) => doc.id === "doc-own-upload");
  if (slide) Object.assign(slide, { status: "approved", retrieval: false });
  check("a page with retrieval off is never cited", (await askedOf(slideSource)).citations?.map((citation) => citation.docId), ["doc-ecosystems"]);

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

  // P3.4: regenerate a done answer keeps both bodies, one row per question, and clears the old rating.
  const regenDb = freshDb();
  const regenBase = { ...base, threadId: "thread-p34", question: "Plan my weekend trip" };
  const cite = regenDb.threads.find((thread) => thread.id === "thread-ecosystems")?.messages[1]?.citations?.[0];
  if (!cite) throw new Error("no seeded citation");
  const firstBody: ChatMessage = { id: "msg-p34", role: "assistant", kind: "grounded", content: "First body.⟦1⟧", createdAt: "2026-12-01T10:00:00.000Z", citations: [cite], source: "sample", status: "done" };
  finishTurn(regenDb, { ...regenBase, end: { status: "done", message: firstBody }, mode: "new" });
  const regenRow = () => questionRows(regenDb).find((event) => event.meta?.kind === "question" && event.meta.messageId === "msg-p34");
  const asked = questionRows(regenDb).length;
  const rated = regenRow();
  if (rated?.meta?.kind === "question") rated.meta = { ...rated.meta, rating: "down", reason: "wrong" };
  const second: ChatMessage = { ...firstBody, content: "Second body, no source.", citations: [], createdAt: "2026-12-01T10:05:00.000Z" };
  finishTurn(regenDb, { ...regenBase, end: { status: "done", message: second }, mode: "regenerate" });
  const regenerated2 = regenDb.threads.find((thread) => thread.id === "thread-p34")?.messages[1];
  check("regenerating a done answer keeps the first body in earlier", [regenerated2?.earlier?.length, regenerated2?.earlier?.[0]?.content, regenerated2?.content], [1, "First body.⟦1⟧", "Second body, no source."]);
  check("the thread still holds one question and one answer", regenDb.threads.find((thread) => thread.id === "thread-p34")?.messages.map((message) => message.role), ["user", "assistant"]);
  check("regenerate leaves the question count unchanged", questionRows(regenDb).length, asked);
  const afterRegen = regenRow()?.meta;
  check("the row follows the new body and loses its rating", afterRegen?.kind === "question" ? [afterRegen.answered, afterRegen.rating, afterRegen.reason] : null, [false, undefined, undefined]);
  finishTurn(regenDb, { ...regenBase, end: { status: "done", message: { ...firstBody, content: "Third body.⟦1⟧", createdAt: "2026-12-01T10:10:00.000Z" } }, mode: "regenerate" });
  check("a third body makes three versions", regenDb.threads.find((thread) => thread.id === "thread-p34")?.messages[1]?.earlier?.map((version) => version.content), ["First body.⟦1⟧", "Second body, no source."]);

  // P3.4: edit truncates after the edited message and writes a new row; the old rows stay.
  const editDb = freshDb();
  const editBase = { ...base, threadId: "thread-p34-edit" };
  const answerOf = (id: string): ChatMessage => ({ ...firstBody, id, content: `Answer ${id}.⟦1⟧` });
  finishTurn(editDb, { ...editBase, question: "Plan my weekend trip", end: { status: "done", message: answerOf("msg-e1") }, mode: "new" });
  finishTurn(editDb, { ...editBase, question: "Plan my week", end: { status: "done", message: answerOf("msg-e2") }, mode: "new" });
  const firstUser = editDb.threads.find((thread) => thread.id === "thread-p34-edit")?.messages[0];
  check("two turns before the edit", editDb.threads.find((thread) => thread.id === "thread-p34-edit")?.messages.length, 4);
  const rowsBeforeEdit = questionRows(editDb).length;
  finishTurn(editDb, { ...editBase, question: "Plan my day", end: { status: "done", message: answerOf("msg-e3") }, mode: "edit", userMessageId: firstUser?.id });
  const edited = editDb.threads.find((thread) => thread.id === "thread-p34-edit")?.messages;
  check("edit keeps the edited question and drops everything after it", [edited?.map((message) => message.role), edited?.[0]?.id === firstUser?.id, edited?.[0]?.content, edited?.[1]?.id], [["user", "assistant"], true, "Plan my day", "msg-e3"]);
  check("edit adds one new row and keeps the old ones", [questionRows(editDb).length - rowsBeforeEdit, ["msg-e1", "msg-e2", "msg-e3"].map((id) => questionRows(editDb).filter((event) => event.meta?.kind === "question" && event.meta.messageId === id).length)], [1, [1, 1, 1]]);

  // P3.6: editing the first question retitles the chat unless the user renamed it; editing a later one leaves the title.
  check("the first edit retitled the chat", editDb.threads.find((thread) => thread.id === "thread-p34-edit")?.title, "Plan my day");
  const titleDb = freshDb();
  const titleBase = { ...base, threadId: "thread-p36" };
  finishTurn(titleDb, { ...titleBase, question: "Plan my weekend trip", end: { status: "done", message: answerOf("msg-t1") }, mode: "new" });
  finishTurn(titleDb, { ...titleBase, question: "And the week after", end: { status: "done", message: answerOf("msg-t2") }, mode: "new" });
  const titled = titleDb.threads.find((thread) => thread.id === "thread-p36");
  const laterUser = titled?.messages[2];
  if (!titled) throw new Error("no thread");
  finishTurn(titleDb, { ...titleBase, question: "And the month after", end: { status: "done", message: answerOf("msg-t3") }, mode: "edit", userMessageId: laterUser?.id });
  check("editing a later question keeps the title", titled.title, "Plan my weekend trip");
  titled.titleEdited = true;
  titled.title = "Trip plans";
  const firstOfTitled = titled.messages[0];
  finishTurn(titleDb, { ...titleBase, question: "Plan my weekend away", end: { status: "done", message: answerOf("msg-t4") }, mode: "edit", userMessageId: firstOfTitled?.id });
  check("a renamed chat keeps its name when the first question is edited", titled.title, "Trip plans");

  // P3.6: canned answers come from the sample chat by its id, so its owner deleting or renaming it changes nothing for others.
  const asMira = (db: DB): Session => {
    const user = db.users.find((candidate) => candidate.username === "mira");
    if (!user) throw new Error("no second teacher");
    return { ...teacher, userId: user.id, username: "mira", name: user.name };
  };
  const askCanned = async (db: DB, who: Session, question: string) => {
    const school = db.users.find((user) => user.id === who.userId)?.institutionId ?? "inst-sample";
    const events = await collect(mockAnswerer.answer(question, context(db, { session: who, school })));
    const opening = events[0];
    if (opening?.type !== "start") throw new Error("no start");
    const message = doneOf(events);
    finishTurn(db, { session: who, school, threadId: opening.threadId, question, end: { status: "done", message }, mode: "new", title: opening.title, cannedId: opening.cannedId });
    return { threadId: opening.threadId, message };
  };
  const hour = 60 * 60_000;

  // (a) The owner deletes the canned chat and a later delete purges everything past the window. Another teacher still gets the cited answer.
  const purgeDb = freshDb();
  const cannedChat = purgeDb.threads.find((thread) => thread.id === "thread-ecosystems");
  if (!cannedChat) throw new Error("no canned chat");
  const deletedAt = Date.now() - 2 * hour;
  cannedChat.deletedAt = new Date(deletedAt).toISOString();
  purgeDeletedThreads(purgeDb, Date.now(), 5 * 60_000);
  check("a deleted sample chat is hidden, never purged", purgeDb.threads.some((thread) => thread.id === "thread-ecosystems"), true);
  purgeDb.threads.push({ id: "thread-own-old", title: "Mine", ownerId: "user-faculty", institutionId: "inst-sample", updatedAt: new Date().toISOString(), messages: [], deletedAt: new Date(deletedAt).toISOString() });
  purgeDb.threads.push({ id: "thread-own-new", title: "Recent", ownerId: "user-faculty", institutionId: "inst-sample", updatedAt: new Date().toISOString(), messages: [], deletedAt: new Date().toISOString() });
  purgeDeletedThreads(purgeDb, Date.now(), 5 * 60_000);
  check("a user's chat deleted past the window is purged, a recent one is kept", [purgeDb.threads.some((thread) => thread.id === "thread-own-old"), purgeDb.threads.some((thread) => thread.id === "thread-own-new")], [false, true]);
  const afterPurge = await askCanned(purgeDb, asMira(purgeDb), ecosystems);
  check("another teacher still gets the cited answer after the owner deleted the sample chat", [afterPurge.message.kind, afterPurge.message.citations?.length], ["grounded", 2]);
  const ownerAgain = await askCanned(purgeDb, teacher, ecosystems);
  check("the owner asking after deleting gets a new chat, not the hidden one", [ownerAgain.threadId === "thread-ecosystems", ownerAgain.message.kind], [false, "grounded"]);
  check("and it is found again by the next ask", (await askCanned(purgeDb, teacher, ecosystems)).threadId, ownerAgain.threadId);

  // (b) The owner renames the sample chat. A teacher asking twice still gets one copy, and the copy keeps the question's name.
  const renameDb = freshDb();
  const renamed = renameDb.threads.find((thread) => thread.id === "thread-ecosystems");
  if (!renamed) throw new Error("no canned chat");
  renamed.title = "My own name";
  renamed.titleEdited = true;
  const miraSession = asMira(renameDb);
  const firstCopy = await askCanned(renameDb, miraSession, ecosystems);
  const secondCopy = await askCanned(renameDb, miraSession, ecosystems);
  check("a second ask reuses the first copy", [secondCopy.threadId, secondCopy.message.id], [firstCopy.threadId, firstCopy.message.id]);
  check("one copy for that teacher, named after the question", renameDb.threads.filter((thread) => thread.ownerId === miraSession.userId).map((thread) => [thread.cannedId, thread.title]), [["thread-ecosystems", ecosystems.slice(0, 64)]]);
  // Renaming the copy does not break the link either.
  const mine = renameDb.threads.find((thread) => thread.id === firstCopy.threadId);
  if (!mine) throw new Error("no copy");
  mine.title = "Renamed copy";
  check("a renamed copy is still the teacher's copy", (await askCanned(renameDb, miraSession, ecosystems)).threadId, firstCopy.threadId);

  // (c) The owner edits their sample chat's first question. Another teacher still gets the original grounded answer, at the seeded school and at North.
  const frozenDb = freshDb();
  const ownerChat = frozenDb.threads.find((thread) => thread.id === "thread-ecosystems");
  const ownerFirst = ownerChat?.messages[0];
  if (!ownerChat || !ownerFirst) throw new Error("no canned chat");
  const originalAnswer = frozenDb.threads.find((thread) => thread.id === "thread-ecosystems")?.messages[1]?.content;
  const outside = OUT_OF_SCOPE_QUESTIONS[1] ?? "";
  finishTurn(frozenDb, { session: teacher, school: "inst-sample", threadId: "thread-ecosystems", question: outside, end: { status: "done", message: { ...answerOf("msg-frozen"), kind: "out_of_scope", content: "This is outside school documents.", citations: [] } }, mode: "edit", userMessageId: ownerFirst.id });
  check("the owner's edit changed their own chat", ownerChat.messages.map((message) => message.content), [outside, "This is outside school documents."]);
  const frozenAsk = await askCanned(frozenDb, asMira(frozenDb), ecosystems);
  check("another teacher still gets the original answer after the owner edited the sample chat", [frozenAsk.message.kind, frozenAsk.message.citations?.length, frozenAsk.message.content], ["grounded", 2, originalAnswer]);
  const northDb = freshDb();
  const benChat = northDb.threads.find((thread) => thread.id === "thread-north-attendance");
  const benFirst = benChat?.messages[0];
  if (!benChat || !benFirst) throw new Error("no north canned chat");
  const northOriginal = benChat.messages[1]?.content;
  finishTurn(northDb, { session: { ...teacher, userId: benChat.ownerId }, school: "inst-north", threadId: benChat.id, question: outside, end: { status: "done", message: { ...answerOf("msg-frozen-north"), kind: "out_of_scope", content: "This is outside school documents.", citations: [] } }, mode: "edit", userMessageId: benFirst.id });
  const northUser = northDb.users.find((user) => user.institutionId === "inst-north" && user.id !== benChat.ownerId && user.role === "faculty");
  if (!northUser) throw new Error("no second north teacher");
  const northAnswer = await askCanned(northDb, { ...teacher, userId: northUser.id, username: northUser.username, name: northUser.name }, CANNED_QUESTIONS["thread-north-attendance"] ?? "");
  check("a North teacher still gets the original answer after the owner edited it", northAnswer.message.content, northOriginal);

  // The admin gap topic is the question, not the chat's name: a follow-up or a renamed chat must not file a gap under the chat title.
  const topicDb = freshDb();
  const declineBody = (id: string): ChatMessage => ({ ...answerOf(id), kind: "decline", content: "No approved page answers this yet.", citations: [] });
  const lastTopic = (db: DB) => {
    const meta = questionRows(db)[0]?.meta;
    return meta?.kind === "question" ? meta.topic : null;
  };
  const attendance = topicDb.threads.find((thread) => thread.id === "thread-superseded");
  if (!attendance) throw new Error("no attendance chat");
  const sports = "What is the uniform policy for sports day?";
  finishTurn(topicDb, { ...base, threadId: attendance.id, question: sports, end: { status: "done", message: declineBody("msg-topic-1") }, mode: "new" });
  check("a follow-up is filed under its own question, not the chat title", [lastTopic(topicDb), attendance.title === sports], [sports, false]);
  check("the report ticket for that gap takes the same topic", ticketTopic(topicDb, attendance), sports);
  // Asking the sample's own question again later in its chat is still that sample's topic (the admin Home groups on it).
  const ecosystemsAgain = topicDb.threads.find((thread) => thread.id === "thread-ecosystems");
  if (!ecosystemsAgain) throw new Error("no ecosystems chat");
  finishTurn(topicDb, { ...base, threadId: ecosystemsAgain.id, question: ecosystems, end: { status: "done", message: answerOf("msg-topic-eco") }, mode: "new" });
  check("a repeat of the sample's own question keeps the sample's topic", lastTopic(topicDb), "Grade 7 ecosystems");
  finishTurn(topicDb, { ...base, threadId: "thread-topic-new", question: "Plan my weekend trip", end: { status: "done", message: declineBody("msg-topic-2") }, mode: "new" });
  check("a first question is still filed under the chat title", lastTopic(topicDb), "Plan my weekend trip");
  const renamedChat = topicDb.threads.find((thread) => thread.id === "thread-topic-new");
  if (!renamedChat) throw new Error("no chat");
  check("a first question's ticket topic is the row's topic", ticketTopic(topicDb, renamedChat), "Plan my weekend trip");
  renamedChat.title = "My planning notes";
  renamedChat.titleEdited = true;
  finishTurn(topicDb, { ...base, threadId: renamedChat.id, question: "Zebra question", end: { status: "done", message: declineBody("msg-topic-3") }, mode: "new" });
  check("a renamed chat files the next question under the question", [lastTopic(topicDb), ticketTopic(topicDb, renamedChat)], ["Zebra question", "Zebra question"]);
  const renamedFirst = freshDb();
  finishTurn(renamedFirst, { ...base, threadId: "thread-topic-first", question: "Plan my weekend trip", end: { status: "done", message: declineBody("msg-topic-4") }, mode: "new", title: "My planning notes" });
  const namedAtStart = renamedFirst.threads.find((thread) => thread.id === "thread-topic-first");
  if (namedAtStart) namedAtStart.titleEdited = true;
  finishTurn(renamedFirst, { ...base, threadId: "thread-topic-first", question: "Zebra question", end: { status: "done", message: declineBody("msg-topic-5") }, mode: "new" });
  check("renaming after the first answer: the next gap uses the question", lastTopic(renamedFirst), "Zebra question");

  // P3.4: copy text is the answer without markers plus a Sources line.
  check("copy with sources", copyWithSources("A.⟦1⟧ B.⟦2⟧", [{ ...cite, title: "Guide", page: 3 }, { ...cite, title: "Memo", page: 1 }]), "A. B.\n\nSources: Guide, page 3; Memo, page 1");
  check("copy with no sources is just the text", copyWithSources("No match.", []), "No match.");

  // P3.4: deleting a document wipes every answer that cited it, in an older version too.
  const sweepDb = freshDb();
  const eco = sweepDb.threads.find((thread) => thread.id === "thread-ecosystems")?.messages[1];
  if (!eco) throw new Error("no seeded answer");
  eco.citations = [{ ...cite, docId: "doc-now" }];
  eco.earlier = [{ content: "Old body.⟦1⟧", kind: "grounded", citations: [{ ...cite, docId: "doc-old" }], status: "done", createdAt: "2026-12-01T09:00:00.000Z" }];
  wipeCitingAnswers(sweepDb, "doc-old");
  check("deleting the page an older version cited removes that version only", [eco.earlier, eco.kind === "decline", eco.citations?.[0]?.docId], [undefined, false, "doc-now"]);
  eco.earlier = [{ content: "Old body.⟦1⟧", kind: "grounded", citations: [{ ...cite, docId: "doc-old" }], status: "done", createdAt: "2026-12-01T09:00:00.000Z" }];
  wipeCitingAnswers(sweepDb, "doc-now");
  check("deleting the page the latest body cited wipes the whole answer", [eco.kind, eco.citations, eco.earlier], ["decline", [], undefined]);

  wipeCitingAnswers(sweepDb, "doc-ecosystems");
  check("deleting a page also wipes the frozen canned answer that cited it", [sweepDb.cannedAnswers["thread-ecosystems"]?.kind, sweepDb.cannedAnswers["thread-ecosystems"]?.citations], ["decline", []]);

  // P3.8: out of scope routes before the canned threads, matching exactly (case and spaces aside).
  const outDb = freshDb();
  for (const seed of OUT_OF_SCOPE_QUESTIONS) {
    const out = doneOf(await collect(mockAnswerer.answer(` ${seed.toUpperCase()} `, context(outDb))));
    check(`out of scope: ${seed}`, [out.kind, out.content, out.citations], ["out_of_scope", "This is outside school documents.", []]);
  }
  check("the out of scope list is the three seed questions", OUT_OF_SCOPE_QUESTIONS, ["What is the weather tomorrow?", "Who won the game last night?", "Write me a poem about the sea."]);
  check("a near miss is a decline", doneOf(await collect(mockAnswerer.answer("What is the weather today?", context(outDb)))).kind, "decline");
  const declined = doneOf(await collect(mockAnswerer.answer("When is the science fair?", context(outDb))));
  check("a decline names three keywords", [declined.kind, declined.content.startsWith("No approved page answers this yet."), declined.content.split("Suggested keywords: ")[1]?.split(", ").length], ["decline", true, 3]);
  const keywords = suggestKeywords(outDb, teacher);
  check("decline keywords are three and deterministic", [keywords.length, suggestKeywords(freshDb(), teacher)], [3, keywords]);
  const modelDown = freshDb();
  recordCheck(modelDown, { at: new Date().toISOString(), service: "model", state: "down", source: "demo" });
  const downOut = doneOf(await collect(mockAnswerer.answer(OUT_OF_SCOPE_QUESTIONS[0] ?? "", context(modelDown))));
  check("out of scope does not depend on the model", downOut.kind, "out_of_scope");
  // The model-down search copy offers no follow-ups: they belong to a written answer.
  const downEco = doneOf(await collect(mockAnswerer.answer(ecosystems, context(modelDown))));
  check("a search-only copy has no follow-ups", [downEco.kind, downEco.followUps], ["search", undefined]);
  check("the seeded ecosystems answer has two follow-ups", freshDb().threads.find((thread) => thread.id === "thread-ecosystems")?.messages[1]?.followUps?.length, 2);
  // R22: finishTurn marks an out-of-scope question's row, and a regenerate keeps the mark.
  const scopeDb = freshDb();
  const scopeEvents = await collect(mockAnswerer.answer(OUT_OF_SCOPE_QUESTIONS[0] ?? "", context(scopeDb)));
  const scopeStart = scopeEvents[0];
  if (scopeStart?.type !== "start") throw new Error("no start");
  const scopeBase = { session: teacher, school: "inst-sample", threadId: scopeStart.threadId, question: OUT_OF_SCOPE_QUESTIONS[0] ?? "" };
  const scopeRowsBefore = questionRows(scopeDb).length;
  finishTurn(scopeDb, { ...scopeBase, end: { status: "done", message: doneOf(scopeEvents) }, mode: "new" });
  const scopeMarked = () => questionRows(scopeDb).map((row) => (row.meta?.kind === "question" && row.meta.messageId === scopeMessageId ? row.meta.outOfScope : undefined)).find((value) => value !== undefined);
  const scopeMessageId = doneOf(scopeEvents).id;
  check("an out of scope row is marked", [questionRows(scopeDb).length - scopeRowsBefore, scopeMarked()], [1, true]);
  finishTurn(scopeDb, { ...scopeBase, end: { status: "done", message: doneOf(scopeEvents) }, mode: "regenerate" });
  check("regenerate keeps the mark", scopeMarked(), true);
  check("an ordinary row is not marked", questionRows(turnDb).some((row) => row.meta?.kind === "question" && row.meta.outOfScope), false);
  // P3.9: chat home. Four starters for Sample Academy, one for North, each answered from its own canned chat.
  const homeDb = freshDb();
  const sampleHome = buildChatHome(homeDb, "inst-sample");
  check("sample starters", sampleHome.starters, ["What should Grade 7 study about ecosystems?", "When do lab hours end?", "What is the attendance policy?", "What are the lab safety rules?"]);
  check("north starters", buildChatHome(homeDb, "inst-north").starters, ["What is the attendance policy?"]);
  const northStarter = buildChatHome(homeDb, "inst-north").starters[0] ?? "";
  const northAsked = (await collect(mockAnswerer.answer(northStarter, context(homeDb, { school: "inst-north", session: { ...teacher, userId: "user-lea-north", username: "lea-north", name: "Lea Placeholder" } }))))[0];
  check("north's starter routes to its canned chat", northAsked?.type === "start" ? northAsked.cannedId : null, "thread-north-attendance");
  // Each canned chat's seeded first question is the exact text the chat home offers.
  check("each canned chat's first question equals its starter", Object.entries(CANNED_QUESTIONS).map(([id]) => homeDb.threads.find((thread) => thread.id === id)?.messages[0]?.content), Object.values(CANNED_QUESTIONS));
  check("a school with no canned chat has no starters", buildChatHome(homeDb, "inst-nowhere"), { starters: [], newest: [] });
  const cannedOf = ["thread-ecosystems", "thread-conflict", "thread-superseded", "thread-safety"];
  for (const [index, question] of sampleHome.starters.entries()) {
    const asked = (await collect(mockAnswerer.answer(question, context(homeDb, { session: { ...teacher, userId: "user-mira", name: "Mira Sample" } }))))[0];
    check(`starter ${question} routes to its canned chat`, asked?.type === "start" ? asked.cannedId : null, cannedOf[index]);
  }
  const firstDoc = homeDb.documents[0];
  if (!firstDoc) throw new Error("no seeded document");
  homeDb.documents.unshift({ ...firstDoc, id: "doc-pending-check", title: "Pending", status: "pending", approvedAt: "2030-01-01T00:00:00.000Z" }, { ...firstDoc, id: "doc-personal-check", title: "Personal", scope: "personal", approvedAt: "2030-01-01T00:00:00.000Z" });
  const newest = buildChatHome(homeDb, "inst-sample").newest;
  check("newest are three approved institution pages, never pending or personal", [newest.length, newest.some((doc) => doc.id.endsWith("-check"))], [3, false]);
  check("newest are in date order", newest.map((doc) => doc.approvedAt), [...newest.map((doc) => doc.approvedAt)].sort().reverse());
  check("north newest are north's own", buildChatHome(homeDb, "inst-north").newest.map((doc) => doc.id).sort(), ["doc-north-attendance", "doc-north-trips"]);
  const board = freshDb().boards[0];
  check("the seeded board's draft step counts its frames", [board?.log.find((entry) => entry.kind === "step" && entry.label.startsWith("Drafted"))?.kind === "step", board?.log.some((entry) => entry.kind === "step" && entry.label === draftedLabel(frameCount(board.shapes)))], [true, true]);
  check("the review note", board?.log.some((entry) => entry.kind === "note" && entry.text === REVIEW_NOTE && REVIEW_NOTE === "Draft-AI, teacher review required."), true);
  check("space log labels", [draftedLabel(1), draftedLabel(10)], ["Drafted 1 frame", "Drafted 10 frames"]);
  const kinds: AnswerKind[] = ["grounded", "decline", "search", "conflict", "superseded", "out_of_scope"];
  check("only a decline can be reported", kinds.filter(canReport), ["decline"]);
  check("flags", kinds.map(answerFlag), [null, null, null, "Sources disagree", "This passage is superseded", null]);
}

answererChecks().then(
  () => console.log("chat ok"),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
