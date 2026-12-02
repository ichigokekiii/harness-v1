import type { AuditEvent, FeedbackReason } from "@/lib/domain";

/*
 * Sample usage: the questions faculty asked and the sources they opened, as audit rows with `meta`.
 * The admin Home computes every usage number from these rows (PR 5), so the same code reads real usage later.
 *
 * A profile describes one school. Rolling weeks, newest last. `answered` of each week's `total` questions were
 * answered with a source. `rated` answers a week carry a rating, `helpful` percent of them as helpful. Ratings
 * stay sample data until chat feedback lands (Phase 3a), which writes the same `rating` and `reason` fields.
 */
export type UsageTopic = { topic: string; question: string; documentIds: string[] };
export type UsageSource = { title: string; page: number; documentId?: string };
export type UsageProfile = {
  institutionId: string;
  /** Put in front of every row id; "" keeps Sample Academy's ids as they were. */
  idPrefix: string;
  actors: { id: string; name: string }[];
  weeks: { total: number; answered: number; rated: number; helpful: number }[];
  olderWeeks: number;
  answeredTopics: UsageTopic[];
  topicCycle: number[];
  gapTopics: Record<string, string>;
  thisWeekGaps: string[];
  reasonCycle: FeedbackReason[];
  thisWeekReasons: FeedbackReason[];
  sources: UsageSource[];
  opensPerWeek: [thisWeek: number, other: number];
};


const answered = [95, 94, 96, 95, 93, 94, 94, 91];
const helpful = [90, 92, 88, 92, 94, 90, 90, 92];

const answeredTopics: UsageTopic[] = [
  { topic: "Grade 7 ecosystems", question: "What should Grade 7 study about ecosystems?", documentIds: ["doc-ecosystems", "doc-safety"] },
  { topic: "Attendance policy", question: "What is the attendance policy?", documentIds: ["doc-attendance-new"] },
  { topic: "Lab hours disagree", question: "When do lab hours end?", documentIds: ["doc-hours-a", "doc-hours-b"] },
  { topic: "Lab safety rules", question: "Do students wash hands after a specimen lab?", documentIds: ["doc-safety"] },
];
// Weights 4 : 3 : 2 : 1 over every 10 answered questions.
const topicCycle = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3];

const gapTopics: Record<string, string> = {
  "Assessment windows this term": "When do second-term assessments open?",
  "Bus schedule": "When does the school bus leave?",
  "PE uniform policy": "What is the PE uniform policy?",
  "Field trip forms 2026": "Where are the 2026 field trip forms?",
  "Canteen menu": "What is on the canteen menu this week?",
};
// This week's 9 unanswered questions (plan §5.2 sample): 4 + 2 + 2 + 1.
const thisWeekGaps = [...Array(4).fill("Assessment windows this term"), "Bus schedule", "Bus schedule", "PE uniform policy", "PE uniform policy", "Field trip forms 2026"];

const reasonCycle: FeedbackReason[] = ["wrong", "not_in_documents", "outdated", "other"];
const thisWeekReasons: FeedbackReason[] = ["wrong", "not_in_documents", "wrong", "outdated"];


const sources: UsageSource[] = [
  { title: "Grade 7 Ecosystems (sample)", page: 2, documentId: "doc-ecosystems" },
  { title: "Grade 7 Ecosystems (sample)", page: 2, documentId: "doc-ecosystems" },
  { title: "Grade 7 Ecosystems (sample)", page: 2, documentId: "doc-ecosystems" },
  { title: "Attendance memo 2025 (sample)", page: 1, documentId: "doc-attendance-new" },
  { title: "Attendance memo 2025 (sample)", page: 1, documentId: "doc-attendance-new" },
  { title: "Sample Lab Safety", page: 1, documentId: "doc-safety" },
  { title: "Lab hours memo A (sample)", page: 1, documentId: "doc-hours-a" },
  { title: "Lab hours memo B (sample)", page: 1, documentId: "doc-hours-b" },
];

export const sampleAcademyUsage: UsageProfile = {
  institutionId: "inst-sample",
  idPrefix: "",
  actors: [
    { id: "user-faculty", name: "Demo Teacher" },
    { id: "user-mira", name: "Mira Sample" },
    { id: "user-elena", name: "Elena Demo" },
  ],
  weeks: answered.map((count, index) => ({ total: 100, answered: count, rated: 50, helpful: helpful[index] })),
  olderWeeks: 5,
  answeredTopics,
  topicCycle,
  gapTopics,
  thisWeekGaps,
  reasonCycle,
  thisWeekReasons,
  sources,
  opensPerWeek: [11, 7],
};

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;

/** Spread `count` events through rolling week `week` (0 = the last 7 days), each at least an hour inside it. */
function times(now: number, week: number, count: number) {
  const end = now - week * WEEK - HOUR;
  const span = WEEK - 2 * HOUR;
  return Array.from({ length: count }, (_, index) => new Date(end - Math.floor((index / count) * span)).toISOString());
}

export function sampleUsage(now: number, profile: UsageProfile = sampleAcademyUsage): AuditEvent[] {
  const { actors, answeredTopics, topicCycle, gapTopics, thisWeekGaps, reasonCycle, thisWeekReasons, sources } = profile;
  const gapCycle = Object.keys(gapTopics);
  const events: AuditEvent[] = [];
  const weeks = [...profile.weeks].reverse();
  // Older weeks of light use, so the 90 day view has history.
  for (let index = 0; index < profile.olderWeeks; index += 1) weeks.push({ total: 10, answered: 9, rated: 0, helpful: 0 });

  weeks.forEach((week, weekIndex) => {
    const stamps = times(now, weekIndex, week.total);
    const gaps = week.total - week.answered;
    const down = week.rated - Math.round((week.rated * week.helpful) / 100);
    // Unanswered questions sit every (total / gaps) slots, so they spread through the week.
    const gapSlots = new Set(Array.from({ length: gaps }, (_, index) => Math.floor(((index + 0.5) * week.total) / gaps)));
    let answeredIndex = 0;
    let gapIndex = 0;
    let downIndex = 0;
    stamps.forEach((at, slot) => {
      const actor = actors[slot % actors.length];
      if (gapSlots.has(slot)) {
        const topic = weekIndex === 0 ? thisWeekGaps[gapIndex] : gapCycle[(gapIndex + weekIndex) % gapCycle.length];
        gapIndex += 1;
        events.push({
          id: `audit-q-${profile.idPrefix}${weekIndex}-${slot}`,
          at,
          actor: actor.name,
          actorId: actor.id,
          action: "ask",
          detail: gapTopics[topic],
          institutionId: profile.institutionId,
          meta: { kind: "question", topic, answered: false, documentIds: [] },
        });
        return;
      }
      const subject = answeredTopics[topicCycle[answeredIndex % topicCycle.length]];
      // The first `rated` answered questions carry a rating; `down` of them, spread out, are not helpful.
      const rated = answeredIndex < week.rated;
      const isDown = rated && down > 0 && answeredIndex % Math.floor(week.rated / down) === 0 && downIndex < down;
      const reason = isDown ? (weekIndex === 0 ? thisWeekReasons[downIndex] : reasonCycle[(downIndex + weekIndex) % reasonCycle.length]) : undefined;
      if (isDown) downIndex += 1;
      answeredIndex += 1;
      events.push({
        id: `audit-q-${profile.idPrefix}${weekIndex}-${slot}`,
        at,
        actor: actor.name,
        actorId: actor.id,
        action: "ask",
        detail: subject.question,
        institutionId: profile.institutionId,
        meta: {
          kind: "question",
          topic: subject.topic,
          answered: true,
          documentIds: subject.documentIds,
          ...(rated ? { rating: isDown ? ("down" as const) : ("up" as const) } : {}),
          ...(reason ? { reason } : {}),
        },
      });
    });
    if (weekIndex < profile.weeks.length) {
      times(now, weekIndex, weekIndex === 0 ? profile.opensPerWeek[0] : profile.opensPerWeek[1]).forEach((at, index) => {
        const source = sources[(index + weekIndex) % sources.length];
        const opener = actors[(index + 1) % actors.length];
        events.push({
          id: `audit-o-${profile.idPrefix}${weekIndex}-${index}`,
          at,
          actor: opener.name,
          actorId: opener.id,
          action: "source_opened",
          detail: `Opened ${source.title}, page ${source.page}.`,
          institutionId: profile.institutionId,
          meta: { kind: "source_opened", ...source },
        });
      });
    }
  });
  return events;
}
