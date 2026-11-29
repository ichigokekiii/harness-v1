import { readFileSync } from "node:fs";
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
