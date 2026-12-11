import { readFileSync } from "node:fs";
import { ageBucket, bandOf, canBulkApprove, isWaiting, nextToReview, reviewOrder } from "../src/lib/queue";
import { adminCounts, buildAdminHome } from "../src/server/admin-home";
import { toCsv } from "../src/lib/csv";
import { createSeed } from "../src/server/seed";
import { flagLabel, schoolFlags } from "../src/lib/school-status";
import { buildSchoolRows, buildSuperOverview } from "../src/server/super-overview";
import { healthNow, healthView, recordCheck } from "../src/server/health";
import { schoolForEmail, unassignedCount } from "../src/server/signups";
import { rateAnswer } from "../src/server/turns";
import { searchAll } from "../src/server/search";
import type { LibraryDocument, Session } from "../src/lib/domain";

const banned = ["xavier", "kimi", "google", "xs.edu", "gmail.com"];
import { readdirSync } from "node:fs";
const serverDir = new URL("../src/server/", import.meta.url);
const sampleFiles = ["seed.ts", ...readdirSync(serverDir).filter((name) => /^sample-.*\.ts$/.test(name))];
const text = sampleFiles.map((name) => readFileSync(new URL(name, serverDir), "utf8")).join("\n").toLowerCase();
const hits = banned.filter((word) => text.includes(word));
if (hits.length) {
  console.error(`Banned fixture text: ${hits.join(", ")}`);
  process.exit(1);
}

const db = createSeed();
const attempts = db.evalAttempts.length;
if (attempts !== 10) {
  console.error(`Expected 10 eval rows, found ${attempts}`);
  process.exit(1);
}
if (db.users.some((user) => user.password !== "123456")) {
  console.error("Sample passwords drifted.");
  process.exit(1);
}
if (db.evalAttempts.some((attempt) => attempt.outcome !== "pending" || attempt.score !== null || attempt.ms !== null)) {
  console.error("Eval rows must start unscored.");
  process.exit(1);
}
const attendance = db.threads.find((thread) => thread.id === "thread-superseded");
const firstCite = attendance?.messages.find((message) => message.role === "assistant")?.citations?.[0];
const current = db.documents.find((doc) => doc.id === firstCite?.docId);
if (!current || current.status !== "approved" || firstCite?.status !== "current") {
  console.error("The attendance answer must cite the current memo first.");
  process.exit(1);
}
for (const item of db.queue.filter((entry) => entry.documentId)) {
  const doc = db.documents.find((entry) => entry.id === item.documentId);
  // A shared page waits with its document pending a share. An upload to the personal library waits with its document pending.
  const agrees = item.source === "faculty_upload" ? doc?.scope === "personal" && doc.status === "pending" : doc?.scope === "personal" && doc.shareStatus === "pending";
  if (item.status === "needs_review" && !agrees) {
    console.error(`Queue item ${item.id} disagrees with its document.`);
    process.exit(1);
  }
}
// P3.10: every document has one page text per page, and every seeded citation's snippet appears on the page it cites.
for (const doc of db.documents) {
  if (doc.pages?.length !== doc.pageCount) {
    console.error(`${doc.id} has ${doc.pages?.length ?? 0} page texts for ${doc.pageCount} pages.`);
    process.exit(1);
  }
}
for (const thread of db.threads) {
  for (const message of thread.messages) {
    for (const citation of message.citations ?? []) {
      const doc = db.documents.find((entry) => entry.id === citation.docId);
      if (!doc?.pages?.[citation.page - 1]?.includes(citation.snippet)) {
        console.error(`Citation ${citation.id} snippet is not on ${citation.docId} page ${citation.page}.`);
        process.exit(1);
      }
    }
  }
}
console.log("fixtures ok");

// Phase 1: one sample dataset that every admin tile, badge and page reads (plan §5.2).
{
  const now = Date.parse("2026-11-30T12:00:00.000Z");
  const db2 = createSeed(new Date(now));
  const fail = (message: string) => {
    console.error(message);
    process.exit(1);
  };
  const waiting = db2.queue.filter((item) => item.institutionId === "inst-sample" && isWaiting(item));
  if (waiting.length !== 12) fail(`Expected 12 waiting pages, found ${waiting.length}`);
  const buckets = ["d0", "d1", "d3", "d7"].map((key) => waiting.filter((item) => ageBucket(item.createdAt, now) === key).length);
  if (buckets.join(",") !== "5,4,2,1") fail(`Expected age buckets 5,4,2,1, found ${buckets.join(",")}`);
  const person = waiting.filter((item) => bandOf(item) === "person").length;
  const quick = waiting.filter((item) => bandOf(item) === "quick").length;
  if (person !== 3 || quick !== 9) fail(`Expected 3 person and 9 quick, found ${person} and ${quick}`);
  const flagged = waiting.filter((item) => item.flags.length > 0);
  if (flagged.length !== 1 || flagged[0].confidence !== 71) fail("Expected exactly one flagged page, at 71%.");
  if (waiting.some((item) => item.confidence >= 95)) fail("A page at 95% or more never waits.");
  const band = (confidence: number) => bandOf({ confidence, status: "needs_review" });
  if ([79, 80, 94, 95].map(band).join(",") !== "person,quick,quick,indexed") fail("Band edges are wrong.");
  const hours = (h: number) => new Date(now - h * 3_600_000).toISOString();
  if ([24, 72, 168].map((h) => ageBucket(hours(h), now)).join(",") !== "d1,d3,d7") fail("Age bucket edges are wrong.");
  if (db2.audit.length >= 1500) fail(`Audit has ${db2.audit.length} rows; keep it under 1,500.`);
  const order = reviewOrder(waiting).map((item) => item.confidence);
  if (order.some((value, index) => index > 0 && value < order[index - 1])) fail("Review order must be lowest confidence first.");
  const memo = waiting.find((item) => item.flags.length);
  if (memo && canBulkApprove(memo)) fail("A flagged page can never be bulk approved.");
  if (waiting.filter(canBulkApprove).length !== 9) fail("Every quick-check page can be bulk approved.");
  const first = reviewOrder(waiting)[0];
  if (nextToReview(waiting, first.id)?.id !== reviewOrder(waiting)[1].id) fail("Next goes to the following page.");
  const last = reviewOrder(waiting).at(-1);
  if (nextToReview(waiting, last!.id)?.id !== first.id) fail("Next wraps to the first page.");
  if (nextToReview([first], first.id) !== null) fail("Next never returns the current page.");
  console.log("phase 1 fixtures ok");
}

// Phase 1 Home: every tile reads one builder, so the numbers reconcile (plan §5.2).
{
  const now = new Date("2026-11-30T12:00:00.000Z");
  const db3 = createSeed(now);
  const fail = (message: string) => {
    console.error(message);
    process.exit(1);
  };
  for (const days of [7, 30, 90] as const) {
    const home = buildAdminHome(db3, "inst-sample", days, now);
    const counts = adminCounts(db3, "inst-sample");
    const ageSum = home.waiting.buckets.reduce((sum, row) => sum + row.person + row.quick, 0);
    const lastLevel = home.waiting.level.at(-1)?.count;
    if (new Set([ageSum, home.waiting.total, counts.queue, lastLevel]).size !== 1) fail(`${days}d: waiting does not reconcile (${ageSum}, ${home.waiting.total}, ${counts.queue}, ${lastLevel})`);
    const topicSum = home.answered.topics.reduce((sum, row) => sum + row.count, 0);
    if (topicSum !== home.answered.current.total - home.answered.current.hits) fail(`${days}d: unanswered topics sum ${topicSum}`);
    const reasonSum = home.helpful.reasons.reduce((sum, row) => sum + row.count, 0);
    if (reasonSum !== home.helpful.current.total - home.helpful.current.hits) fail(`${days}d: reasons sum ${reasonSum}`);
    if (home.attention.needsPerson !== home.waiting.buckets.reduce((sum, row) => sum + row.person, 0)) fail(`${days}d: needs a person disagrees`);
  }
  const week = buildAdminHome(db3, "inst-sample", 7, now);
  const expect = (label: string, actual: unknown, wanted: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) fail(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
  };
  expect("waiting", [week.waiting.total, week.waiting.previous], [12, 9]);
  expect("oldest", week.waiting.oldest?.days, 9);
  expect("answered", week.answered.current, { hits: 91, total: 100, percent: 91 });
  expect("answered before", week.answered.previous.percent, 94);
  expect("helpful", week.helpful.current, { hits: 46, total: 50, percent: 92 });
  expect("topics", week.answered.topics.map((row) => [row.topic, row.count, Boolean(row.ticketId)]), [
    ["Assessment windows this term", 4, true],
    ["Bus schedule", 2, true],
    ["PE uniform policy", 2, false],
    ["Field trip forms 2026", 1, false],
  ]);
  expect("attention", week.attention, { needsPerson: 3, flagged: 1, retirements: 2, signups: 2 });
  expect("counts", adminCounts(db3, "inst-sample"), { queue: 12, people: 2, tickets: 4 });
  expect("latest", week.helpful.latest.length, 3);
  expect("weekly", week.answered.weekly.map((row) => row.count), [95, 94, 96, 95, 93, 94, 94, 91]);
  const empty = buildAdminHome({ ...db3, audit: [] }, "inst-sample", 7, now);
  expect("empty rate", empty.answered.current.percent, null);
  console.log("home fixtures ok");
}

// Phase 3a: chat feedback writes the same fields the seed's sample ratings use, so one rating is counted once.
{
  const now = new Date("2026-11-30T12:00:00.000Z");
  const db5 = createSeed(now);
  const fail = (message: string) => {
    console.error(message);
    process.exit(1);
  };
  const rated = (days: 7 | 30 | 90) => buildAdminHome(db5, "inst-sample", days, now).helpful;
  const seedRows = db5.audit.filter((event) => event.institutionId === "inst-sample" && event.meta?.kind === "question" && event.meta.rating);
  if (seedRows.length === 0 || rated(7).current.total !== 50 || rated(7).current.hits !== 46) fail("The sample ratings are no longer counted by the admin Home.");
  const before = rated(7);
  const at = now.toISOString();
  db5.threads.push({
    id: "thread-feedback-check",
    title: "Feedback check",
    ownerId: "user-faculty",
    institutionId: "inst-sample",
    updatedAt: at,
    messages: [{ id: "msg-feedback-check", role: "assistant", content: "Answer.", createdAt: at, kind: "grounded", status: "done" }],
  });
  db5.audit.unshift({ id: "audit-feedback-check", at, actor: "Sample", action: "ask", detail: "A question", institutionId: "inst-sample", meta: { kind: "question", topic: "Feedback check", answered: true, documentIds: [], messageId: "msg-feedback-check" } });
  const count = (label: string, wanted: { hits: number; total: number }) => {
    const { current } = rated(7);
    if (current.hits !== wanted.hits || current.total !== wanted.total) fail(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify({ hits: current.hits, total: current.total })}`);
  };
  count("unrated", before.current);
  const first = rateAnswer(db5, "thread-feedback-check", "msg-feedback-check", { rating: "down", reason: "outdated" });
  if (!first) fail("rateAnswer found no answer.");
  if (first?.counted !== true) fail("An answer with an audit row must report that its rating is counted.");
  count("down", { hits: before.current.hits, total: before.current.total + 1 });
  if (rated(7).latest[0]?.reason !== "outdated") fail("The newest not-helpful row should carry the reason.");
  rateAnswer(db5, "thread-feedback-check", "msg-feedback-check", { rating: "up" });
  count("down then up", { hits: before.current.hits + 1, total: before.current.total + 1 });
  const checked = db5.audit.find((event) => event.id === "audit-feedback-check")?.meta;
  if (checked?.kind !== "question" || checked.rating !== "up" || checked.reason !== undefined) fail("Switching to up must clear the reason and keep one rating.");
  rateAnswer(db5, "thread-feedback-check", "msg-feedback-check", { rating: null });
  count("cleared", before.current);
  if (rateAnswer(db5, "thread-feedback-check", "msg-nope", { rating: "up" })) fail("An unknown message must not be rated.");
  // A seeded answer has no audit row: the thumb is saved on the message, and the admin Home does not count it.
  db5.threads.find((thread) => thread.id === "thread-feedback-check")?.messages.push({ id: "msg-feedback-seeded", role: "assistant", content: "Seeded.", createdAt: at, kind: "grounded", status: "done" });
  const seeded = rateAnswer(db5, "thread-feedback-check", "msg-feedback-seeded", { rating: "down", reason: "wrong" });
  if (seeded?.counted !== false) fail("A rating on an answer with no audit row must report that it is not counted.");
  count("an uncounted rating leaves the Home alone", before.current);
  console.log("feedback fixtures ok");
}

// R22: an out-of-scope question is not a gap and not an unanswered question in the answered rate.
{
  const now = new Date("2026-11-30T12:00:00.000Z");
  const db6 = createSeed(now);
  const read = () => {
    const home = buildAdminHome(db6, "inst-sample", 7, now);
    return JSON.stringify([home.answered.current, home.answered.topics, home.asked]);
  };
  const before = read();
  db6.audit.unshift({
    id: "audit-out-of-scope-check",
    at: now.toISOString(),
    actor: "Sample",
    action: "ask",
    detail: "What is the capital of France?",
    institutionId: "inst-sample",
    meta: { kind: "question", topic: "Outside the documents", answered: false, documentIds: [], messageId: "msg-out-of-scope-check", outOfScope: true },
  });
  const after = JSON.parse(read()) as [unknown, { topic: string }[], { label: string; unanswered: number }[]];
  if (JSON.stringify(after[0]) !== JSON.stringify(JSON.parse(before)[0])) {
    console.error("An out-of-scope question changed the answered rate.");
    process.exit(1);
  }
  if (after[1].some((row) => row.topic === "Outside the documents") || after[2].some((row) => row.unanswered > 0 && row.label === "Outside the documents")) {
    console.error("An out-of-scope question appeared as a gap.");
    process.exit(1);
  }
  console.log("out-of-scope fixtures ok");
}

// Phase 2: North Demo School, the second sample school (PR 6).
{
  const at = new Date("2026-11-30T12:00:00.000Z");
  const north = createSeed(at);
  const check = (label: string, actual: unknown, wanted: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
      console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
      process.exit(1);
    }
  };
  const home = buildAdminHome(north, "inst-north", 7, at);
  check("north waiting", [home.waiting.total, home.waiting.previous], [5, 0]);
  check("north buckets", home.waiting.buckets.map((row) => row.person + row.quick), [3, 2, 0, 0]);
  check("north person", home.attention.needsPerson, 1);
  check("north oldest days", home.waiting.oldest?.days, 2);
  check("north answered", home.answered.current, { hits: 21, total: 25, percent: 84 });
  check("north answered before", home.answered.previous.percent, 88);
  check("north helpful", home.helpful.current.percent, null);
  check("north topics", home.answered.topics.map((row) => [row.topic, row.count, Boolean(row.ticketId)]), [["Enrollment dates", 2, false], ["Library hours", 2, true]]);
  check("north counts", adminCounts(north, "inst-north"), { queue: 5, people: 1, tickets: 1 });
  check("sample unchanged", adminCounts(north, "inst-sample"), { queue: 12, people: 2, tickets: 4 });
  if (north.users.some((user) => user.password !== "123456")) check("passwords", "drifted", "123456");
  const ids = north.audit.map((row) => row.id);
  if (new Set(ids).size !== ids.length) check("audit ids", "duplicates", "unique");
  check("unassigned sign-ups", unassignedCount(north), 1);
  check("email domain, North", schoolForEmail(north, "a@northdemo.test"), "inst-north");
  check("email domain, none", schoolForEmail(north, "a@example.test"), null);
  check("super admin has no school", north.users.find((user) => user.role === "super_admin")?.institutionId, null);
  console.log("phase 2 north ok");
}

// Phase 2: Health is a log of checks.
{
  const at = new Date("2026-11-30T12:00:00.000Z");
  const db4 = createSeed(at);
  const check = (label: string, actual: unknown, wanted: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
      console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
      process.exit(1);
    }
  };
  check("health now", healthNow(db4.healthChecks), { model: "up", ocr: "up", index: "up" });
  const view = healthView(db4.healthChecks, at);
  const byService = Object.fromEntries(view.services.map((service) => [service.service, service]));
  check("ocr hours", [byService.ocr.hours.filter((hour) => hour === "up").length, byService.ocr.hours.filter((hour) => hour === "mixed").length, byService.ocr.upHours], [23, 1, 23]);
  check("model and index up hours", [byService.model.upHours, byService.index.upHours], [24, 24]);
  check("ocr last error", byService.ocr.lastError?.note, "Simulated: the OCR worker restarted.");
  check("a service nobody checked is down", healthNow([]).model, "down");
  recordCheck(db4, { at: at.toISOString(), service: "model", state: "down", source: "demo" });
  check("a down check wins", healthNow(db4.healthChecks).model, "down");
  check("the last hour shows it", healthView(db4.healthChecks, at).services[0].hours[23], "down");
  console.log("phase 2 health ok");
}

// Phase 2: the Overview reconciles with its school rows, and the flag rules hold at their edges.
{
  const at = new Date("2026-11-30T12:00:00.000Z");
  const now = at.getTime();
  const db5 = createSeed(at);
  const check = (label: string, actual: unknown, wanted: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
      console.error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
      process.exit(1);
    }
  };
  const view = buildSuperOverview(db5, at);
  const rows = view.schools;
  const sum = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((total, row) => total + pick(row), 0);
  check("waiting reconciles", view.totals.waiting, sum((row) => row.waiting.total));
  check("waiting equals the badges", view.totals.waiting, db5.institutions.reduce((total, school) => total + adminCounts(db5, school.id).queue, 0));
  check("waiting before reconciles", view.totals.waitingBefore, sum((row) => row.waiting.previous));
  check("answered hits reconcile", [view.totals.answered.hits, view.totals.answered.total], [sum((row) => row.answered.hits), sum((row) => row.answered.total)]);
  check("teachers reconcile", view.totals.teachers, { active: sum((row) => row.teachers.active), total: sum((row) => row.teachers.total) });
  check("level reconciles", view.totals.waitingLevel.at(-1)?.count, view.totals.waiting);
  check("totals", [view.totals.waiting, view.totals.oldestDays, view.totals.answered, view.totals.answeredBefore.percent, view.totals.teachers, view.totals.unassigned], [17, 9, { hits: 112, total: 125, percent: 90 }, 93, { active: 5, total: 6 }, 1]);
  check("unassigned equals the badge", view.totals.unassigned, unassignedCount(db5));
  check("flags", rows.map((row) => [row.name, row.flags.map(flagLabel)]), [["North Demo School", ["Answer rate low", "Admin inactive 6 days"]], ["Sample Academy", ["Oldest page 9 days"]]]);
  check("library", view.library, { institution: 7, personal: 1, superseded: 1 });
  check("people", view.people, { faculty: 6, admins: 2, supers: 1 });
  check("documents add up", sum((row) => row.documents), view.library.institution);
  check("eight weekly points", [rows[0].questionsWeekly.length, view.totals.answeredWeekly.length], [8, 8]);
  check("rows equal buildSchoolRows", buildSchoolRows(db5, at).map((row) => row.id), rows.map((row) => row.id));

  const hours = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const flags = (input: { oldest?: string | null; percent?: number | null; seen?: string | null }) =>
    schoolFlags({ oldestCreatedAt: input.oldest ?? null, answered: { percent: input.percent ?? null }, adminLastSeen: input.seen === undefined ? hours(1) : input.seen }, now).map(flagLabel);
  check("85 is not low", flags({ percent: 85 }), []);
  check("84 is low", flags({ percent: 84 }), ["Answer rate low"]);
  check("no questions means no rate flag", flags({ percent: null }), []);
  check("admin seen 5 days ago is fine", flags({ seen: hours(120) }), []);
  check("admin seen 5 days and a minute ago is not", flags({ seen: new Date(now - 120 * 3_600_000 - 60_000).toISOString() }), ["Admin inactive 5 days"]);
  check("an admin who never signed in", flags({ seen: null }), ["Admin never signed in"]);
  check("oldest page at exactly 168 hours is flagged", flags({ oldest: hours(168) }), ["Oldest page 7 days"]);
  check("oldest page under 168 hours is not", flags({ oldest: hours(167) }), []);
  const empty = buildSuperOverview({ ...db5, institutions: [...db5.institutions, { id: "inst-empty", name: "Empty School", city: "Nowhere", emailDomain: "empty.test" }] }, at);
  const blank = empty.schools.find((row) => row.id === "inst-empty");
  check("an empty school", [blank?.answered.percent, blank?.flags.map(flagLabel), blank?.waiting.oldestDays], [null, ["Admin never signed in"], null]);
  console.log("phase 2 overview ok");
}

// CSV export must never run a cell as a formula (plan Review Focus 4).
{
  const csv = toCsv([["at", "detail"], ["2026-11-30", "=1+1"], ["x", 'say "hi", then go'], ["y", "@SUM(A1)"]]);
  const expected = 'at,detail\r\n2026-11-30,\'=1+1\r\nx,"say ""hi"", then go"\r\ny,\'@SUM(A1)';
  if (csv !== expected) {
    console.error(`CSV escaping is wrong:\n${csv}`);
    process.exit(1);
  }
  console.log("csv ok");
}

// Phase 5: the command palette search never crosses a school or a role.
{
  const db7 = createSeed(new Date("2026-11-30T12:00:00.000Z"));
  const wrong: string[] = [];
  const check = (label: string, actual: unknown, wanted: unknown) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) wrong.push(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
  };
  const as = (userId: string): Session => {
    const user = db7.users.find((item) => item.id === userId);
    if (!user) throw new Error(`No sample user ${userId}.`);
    return { userId, role: user.role, name: user.name, username: user.username, provider: "credentials", exp: 0 };
  };
  const ids = (hits: { id: string }[]) => hits.map((hit) => hit.id).sort();
  const total = (found: ReturnType<typeof searchAll>) => found.documents.length + found.people.length + found.tickets.length;

  const page = (id: string, change: Partial<LibraryDocument>): LibraryDocument => ({
    id,
    title: `Zebra ${id} (sample)`,
    scope: "institution",
    ownerId: "user-admin",
    institutionId: "inst-sample",
    department: "Science",
    subject: "Science",
    grade: "All",
    kind: "pdf",
    visibility: "institution",
    status: "approved",
    retrieval: true,
    version: 1,
    pageCount: 1,
    updatedAt: "2026-11-01T00:00:00.000Z",
    versions: [],
    ...change,
  });
  const mine = { scope: "personal", ownerId: "user-faculty", visibility: "private" } as const;
  db7.documents.push(
    page("z-approved", {}),
    page("z-pending", { status: "pending" }),
    page("z-rejected", { status: "rejected" }),
    page("z-old", { status: "superseded" }),
    page("z-mine", mine),
    page("z-mine-pending", { ...mine, status: "pending" }),
    page("z-mine-rejected", { ...mine, status: "rejected" }),
    page("z-theirs", { ...mine, ownerId: "user-admin" }),
  );
  check("faculty pages: approved school ones and their own, never pending or rejected", ids(searchAll(db7, as("user-faculty"), "zebra").documents), ["z-approved", "z-mine"]);
  check("admin pages: the school library in any state, no one's personal page", ids(searchAll(db7, as("user-admin"), "zebra").documents), ["z-approved", "z-old", "z-pending", "z-rejected"]);
  check("another school's admin finds none of them", total(searchAll(db7, as("user-admin-north"), "zebra")), 0);
  check("another school's teacher finds none of them", total(searchAll(db7, as("user-faculty-north"), "zebra")), 0);
  check("super admin pages: school libraries only", ids(searchAll(db7, as("user-super"), "zebra").documents), ["z-approved", "z-old", "z-pending", "z-rejected"]);

  // "Mira Sample" is a person and is named in tickets, so a leak would show.
  const registrar = searchAll(db7, as("user-admin"), "Mira Sample");
  check("the admin finds that person and a ticket", [registrar.people.length > 0, registrar.tickets.length > 0], [true, true]);
  const teacher = searchAll(db7, as("user-faculty"), "Mira Sample");
  check("faculty never get people or tickets", [teacher.people, teacher.tickets], [[], []]);

  // Every row of one school, searched by its own words from the other school.
  const rowsOf = (school: string) => [
    ...db7.documents.filter((doc) => doc.institutionId === school).map((doc) => ({ id: doc.id, term: doc.title })),
    ...db7.users.filter((user) => user.institutionId === school).flatMap((user) => [{ id: user.id, term: user.name }, { id: user.id, term: user.email }]),
    ...db7.tickets.filter((ticket) => ticket.institutionId === school).map((ticket) => ({ id: ticket.id, term: ticket.title })),
  ];
  for (const [school, outsiders] of [
    ["inst-sample", ["user-admin-north", "user-faculty-north"]],
    ["inst-north", ["user-admin", "user-faculty"]],
  ] as const) {
    const theirs = new Set(rowsOf(school).map((row) => row.id));
    for (const outsider of outsiders) {
      const leaked = new Set<string>();
      for (const { term } of rowsOf(school)) {
        const found = searchAll(db7, as(outsider), term);
        for (const hit of [...found.documents, ...found.people, ...found.tickets]) if (theirs.has(hit.id)) leaked.add(hit.id);
      }
      check(`${outsider} never sees a row of ${school}`, [...leaked], []);
    }
  }

  const unclaimed = searchAll(db7, as("user-kai"), "sample");
  check("an account with no school finds nothing", total(unclaimed), 0);

  const operator = searchAll(db7, as("user-super"), "attendance");
  check("super admin searches across schools", ["doc-north-attendance", "doc-attendance-new"].map((id) => operator.documents.some((hit) => hit.id === id)), [true, true]);
  check("super admin gets no tickets", operator.tickets, []);
  check("super admin finds people in either school", [searchAll(db7, as("user-super"), "Rosa Placeholder").people.length, searchAll(db7, as("user-super"), "Mira Sample").people.length], [1, 1]);

  check("an empty query finds nothing", total(searchAll(db7, as("user-admin"), "   ")), 0);
  check("a group holds five rows at most", searchAll(db7, as("user-admin"), "sample").people.length, 5);
  check("no password leaves the server", JSON.stringify(searchAll(db7, as("user-admin"), "sample")).includes("password") || JSON.stringify(searchAll(db7, as("user-admin"), "sample")).includes("123456"), false);

  const href = (userId: string, term: string, group: "documents" | "people" | "tickets") => searchAll(db7, as(userId), term)[group][0]?.href;
  check("a teacher's page opens in the library", href("user-faculty", "Sample Lab Safety", "documents"), "/library/doc-safety");
  check("an admin's page opens in Documents", href("user-admin", "Sample Lab Safety", "documents"), "/admin/documents?doc=doc-safety");
  check("a waiting sign-up opens on its tab", href("user-admin-north", "Rosa Placeholder", "people"), "/admin/people?tab=pending");
  check("a ticket opens in Tickets", href("user-admin", "Retire attendance memo 2024", "tickets"), "/admin/tickets");
  check("a super admin's page opens its school", href("user-super", "North Demo Field Trip Guide", "documents"), "/super-admin/institutions/inst-north");
  check("a super admin's sign-up opens in Accounts", href("user-super", "Kai Sample", "people"), "/super-admin/accounts");

  if (wrong.length) {
    console.error(wrong.join("\n"));
    process.exit(1);
  }
  console.log("search isolation ok");
}
