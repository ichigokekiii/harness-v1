import { readFileSync } from "node:fs";
import { ageBucket, bandOf, canBulkApprove, isWaiting, nextToReview, reviewOrder } from "../src/lib/queue";
import { createSeed } from "../src/server/seed";

const banned = ["xavier", "kimi", "google", "xs.edu", "gmail.com"];
const text = readFileSync(new URL("../src/server/seed.ts", import.meta.url), "utf8").toLowerCase();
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
  if (item.status === "needs_review" && (doc?.scope !== "personal" || doc.shareStatus !== "pending")) {
    console.error(`Queue item ${item.id} disagrees with its document.`);
    process.exit(1);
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
  if (db2.audit.length >= 1000) fail(`Audit has ${db2.audit.length} rows; keep it under 1,000.`);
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
