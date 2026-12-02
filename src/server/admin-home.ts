import type { DayCount } from "@/components/charts";
import { feedbackReasons } from "@/lib/audit";
import type { AuditEvent, DB, FeedbackReason, QueueItem } from "@/lib/domain";
import { ageBucket, ageBuckets, bandOf, isWaiting, type AgeBucket } from "@/lib/queue";

/*
 * The admin Home, computed in one place from one store (plan §5.2): the waiting count here is the
 * nav badge and the queue page's count, and the unanswered topics add up to the answered rate.
 * Pure: give it the store and a clock, get every tile.
 */

export type Rate = { hits: number; total: number; percent: number | null };
export type HomeRange = 7 | 30 | 90;
export const homeRanges: HomeRange[] = [7, 30, 90];

export type AdminHome = {
  now: string;
  days: HomeRange;
  waiting: {
    total: number;
    previous: number;
    oldest: { id: string; title: string; page: number; days: number } | null;
    level: DayCount[];
    buckets: { key: AgeBucket; person: number; quick: number }[];
  };
  answered: { current: Rate; previous: Rate; weekly: DayCount[]; topics: { topic: string; count: number; ticketId: string | null; question: string }[] };
  helpful: {
    current: Rate;
    previous: Rate;
    weekly: DayCount[];
    reasons: { reason: FeedbackReason; count: number }[];
    latest: { id: string; question: string; reason: FeedbackReason; document: { id: string; title: string } | null }[];
  };
  tickets: { open: number; missing: number; retirement: number; openedInRange: number };
  attention: { needsPerson: number; flagged: number; retirements: number; signups: number };
  asked: { label: string; count: number; unanswered: number }[];
  opened: { label: string; count: number }[];
  recent: AuditEvent[];
};

const DAY = 86_400_000;
const WEEK = 7 * DAY;

function rate(hits: number, total: number): Rate {
  return { hits, total, percent: total ? Math.round((hits * 100) / total) : null };
}

const day = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Pages waiting at moment `at`: uploaded by then and not yet decided by then. */
function waitingAt(queue: QueueItem[], at: number) {
  return queue.filter((item) => {
    if (item.status === "auto_indexed" || Date.parse(item.createdAt) > at) return false;
    if (isWaiting(item)) return true;
    return item.decidedAt ? Date.parse(item.decidedAt) > at : false;
  }).length;
}

function tally<T>(rows: T[], key: (row: T) => string) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function buildAdminHome(db: DB, institutionId: string, days: HomeRange, now: Date): AdminHome {
  const end = now.getTime();
  const start = end - days * DAY;
  const before = start - days * DAY;
  const inRange = (at: string, from: number, to: number) => {
    const time = Date.parse(at);
    return time > from && time <= to;
  };

  const queue = db.queue.filter((item) => item.institutionId === institutionId);
  const waiting = queue.filter(isWaiting);
  const oldest = [...waiting].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
  const points = Math.max(days, 30);
  const level = Array.from({ length: points }, (_, index) => {
    const at = end - (points - 1 - index) * DAY;
    return { date: day(at), count: waitingAt(queue, at) };
  });

  const audit = db.audit.filter((event) => event.institutionId === institutionId);
  const questions = audit.flatMap((event) => (event.action === "ask" && event.meta?.kind === "question" ? [{ event, meta: event.meta }] : []));
  const asked = (from: number, to: number) => questions.filter(({ event }) => inRange(event.at, from, to));
  // Out-of-scope questions are not gaps in the school's documents: they leave the answered rate and the gap tally.
  const inScope = (rows: typeof questions) => rows.filter(({ meta }) => !meta.outOfScope);
  const answeredRate = (from: number, to: number) => {
    const rows = inScope(asked(from, to));
    return rate(rows.filter(({ meta }) => meta.answered).length, rows.length);
  };
  const helpfulRate = (from: number, to: number) => {
    const rows = asked(from, to).filter(({ meta }) => meta.rating);
    return rate(rows.filter(({ meta }) => meta.rating === "up").length, rows.length);
  };
  const weeks = days === 90 ? 13 : 8;
  const weekly = (measure: (from: number, to: number) => Rate) =>
    Array.from({ length: weeks }, (_, index) => {
      const to = end - (weeks - 1 - index) * WEEK;
      const value = measure(to - WEEK, to);
      return value.percent === null ? null : { date: day(to - WEEK + DAY), count: value.percent };
    }).filter((row): row is DayCount => row !== null);

  const current = asked(start, end);
  const openTickets = db.tickets.filter((ticket) => ticket.institutionId === institutionId && ticket.status === "open");
  const gaps = tally(
    inScope(current).filter(({ meta }) => !meta.answered),
    ({ meta }) => meta.topic,
  ).map(([topic, count]) => ({
    topic,
    count,
    ticketId: openTickets.find((ticket) => ticket.kind === "missing_document" && ticket.topic === topic)?.id ?? null,
    question: inScope(current).find(({ meta }) => meta.topic === topic && !meta.answered)?.event.detail ?? topic,
  }));
  const down = current.filter(({ meta }) => meta.rating === "down");
  const docTitle = (id: string | undefined) => {
    const doc = id ? db.documents.find((item) => item.id === id) : undefined;
    return doc ? { id: doc.id, title: doc.title } : null;
  };

  const opens = audit.filter((event) => event.meta?.kind === "source_opened" && inRange(event.at, start, end));

  return {
    now: now.toISOString(),
    days,
    waiting: {
      total: waiting.length,
      previous: waitingAt(queue, start),
      oldest: oldest ? { id: oldest.id, title: oldest.title, page: oldest.page, days: Math.floor((end - Date.parse(oldest.createdAt)) / DAY) } : null,
      level,
      buckets: ageBuckets.map((key) => {
        const rows = waiting.filter((item) => ageBucket(item.createdAt, end) === key);
        return { key, person: rows.filter((item) => bandOf(item) === "person").length, quick: rows.filter((item) => bandOf(item) !== "person").length };
      }),
    },
    answered: { current: answeredRate(start, end), previous: answeredRate(before, start), weekly: weekly(answeredRate), topics: gaps },
    helpful: {
      current: helpfulRate(start, end),
      previous: helpfulRate(before, start),
      weekly: weekly(helpfulRate),
      reasons: (Object.keys(feedbackReasons) as FeedbackReason[]).map((reason) => ({ reason, count: down.filter(({ meta }) => meta.reason === reason).length })),
      latest: [...down]
        .sort((a, b) => Date.parse(b.event.at) - Date.parse(a.event.at))
        .slice(0, 3)
        .map(({ event, meta }) => ({ id: event.id, question: event.detail, reason: meta.reason ?? "other", document: docTitle(meta.documentIds[0]) })),
    },
    tickets: {
      open: openTickets.length,
      missing: openTickets.filter((ticket) => ticket.kind === "missing_document").length,
      retirement: openTickets.filter((ticket) => ticket.kind === "retirement").length,
      openedInRange: db.tickets.filter((ticket) => ticket.institutionId === institutionId && inRange(ticket.createdAt, start, end)).length,
    },
    attention: {
      needsPerson: waiting.filter((item) => bandOf(item) === "person").length,
      flagged: waiting.filter((item) => item.flags.length > 0).length,
      retirements: openTickets.filter((ticket) => ticket.kind === "retirement").length,
      signups: pendingSignups(db, institutionId),
    },
    asked: tally(current, ({ meta }) => meta.topic)
      .slice(0, 8)
      .map(([label, count]) => ({ label, count, unanswered: inScope(current).filter(({ meta }) => meta.topic === label && !meta.answered).length })),
    opened: tally(opens, (event) => (event.meta?.kind === "source_opened" ? `${event.meta.title}, p. ${event.meta.page}` : event.detail))
      .slice(0, 8)
      .map(([label, count]) => ({ label, count })),
    recent: [...audit].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 8),
  };
}

function pendingSignups(db: DB, institutionId: string) {
  return db.users.filter((user) => user.institutionId === institutionId && user.status === "pending" && user.role !== "super_admin").length;
}

/** The three nav badges. The same rules as the tiles, so a badge never disagrees with Home. */
export function adminCounts(db: DB, institutionId: string) {
  return {
    queue: db.queue.filter((item) => item.institutionId === institutionId && isWaiting(item)).length,
    people: pendingSignups(db, institutionId),
    tickets: db.tickets.filter((ticket) => ticket.institutionId === institutionId && ticket.status === "open").length,
  };
}
