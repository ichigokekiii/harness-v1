import type { DayCount } from "@/components/charts";
import type { AuditEvent, DB } from "@/lib/domain";
import { isWaiting } from "@/lib/queue";
import { schoolFlags, type SchoolFlag } from "@/lib/school-status";
import { buildAdminHome, type Rate } from "@/server/admin-home";
import { healthView, type HealthView } from "@/server/health";
import { unassignedCount } from "@/server/signups";

/*
 * The super admin's numbers, built from one row per school so a total can never disagree with the table
 * (plan §6.2). Each row reuses the school admin's Home, so the Overview and a school's own Home agree.
 * Pure: give it the store and a clock.
 */

const DAY = 86_400_000;
const WEEK = 7 * DAY;

export type SchoolRow = {
  id: string;
  name: string;
  city: string;
  waiting: { total: number; previous: number; oldestDays: number | null; level: DayCount[] };
  answered: Rate;
  answeredBefore: Rate;
  teachers: { active: number; total: number };
  openTickets: number;
  adminLastSeen: string | null;
  /** Questions per week, 8 weeks, oldest first. */
  questionsWeekly: DayCount[];
  people: number;
  documents: number;
  pendingSignups: number;
  flags: SchoolFlag[];
};

export type SuperOverview = {
  now: string;
  schools: SchoolRow[];
  totals: {
    waiting: number;
    waitingBefore: number;
    oldestDays: number | null;
    waitingLevel: DayCount[];
    answered: Rate;
    answeredBefore: Rate;
    answeredWeekly: DayCount[];
    teachers: { active: number; total: number };
    teachersWeekly: DayCount[];
    unassigned: number;
  };
  library: { institution: number; personal: number; superseded: number };
  people: { faculty: number; admins: number; supers: number };
  pipeline: HealthView;
  recent: AuditEvent[];
};

const rate = (hits: number, total: number): Rate => ({ hits, total, percent: total ? Math.round((hits * 100) / total) : null });
const day = (time: number) => new Date(time).toISOString().slice(0, 10);

function weekRows(db: DB, institutionId: string, end: number, week: number) {
  const to = end - week * WEEK;
  return db.audit.filter((event) => event.institutionId === institutionId && Date.parse(event.at) > to - WEEK && Date.parse(event.at) <= to);
}

/** Distinct active teachers who asked or opened a source in the 7 days ending at `end - week weeks`. */
function activeTeachers(db: DB, institutionId: string, end: number, week: number) {
  const faculty = new Set(db.users.filter((user) => user.institutionId === institutionId && user.role === "faculty" && user.status === "active").map((user) => user.id));
  const seen = new Set<string>();
  for (const event of weekRows(db, institutionId, end, week)) {
    if (event.actorId && faculty.has(event.actorId) && (event.meta?.kind === "question" || event.meta?.kind === "source_opened")) seen.add(event.actorId);
  }
  return seen.size;
}

export function buildSchoolRows(db: DB, now: Date): SchoolRow[] {
  const end = now.getTime();
  const rows = db.institutions.map((school): SchoolRow => {
    const home = buildAdminHome(db, school.id, 7, now);
    const waitingRows = db.queue.filter((item) => item.institutionId === school.id && isWaiting(item));
    const oldest = [...waitingRows].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
    const admins = db.users.filter((user) => user.institutionId === school.id && user.role === "institution_admin" && user.lastSignInAt);
    const adminLastSeen = admins.map((user) => user.lastSignInAt as string).sort().at(-1) ?? null;
    const questionsWeekly = Array.from({ length: 8 }, (_, index) => {
      const week = 7 - index;
      return { date: day(end - week * WEEK), count: weekRows(db, school.id, end, week).filter((event) => event.meta?.kind === "question").length };
    });
    return {
      id: school.id,
      name: school.name,
      city: school.city,
      waiting: { total: home.waiting.total, previous: home.waiting.previous, oldestDays: home.waiting.oldest?.days ?? null, level: home.waiting.level },
      answered: home.answered.current,
      answeredBefore: home.answered.previous,
      teachers: {
        active: activeTeachers(db, school.id, end, 0),
        total: db.users.filter((user) => user.institutionId === school.id && user.role === "faculty" && user.status === "active").length,
      },
      openTickets: home.tickets.open,
      adminLastSeen,
      questionsWeekly,
      people: db.users.filter((user) => user.institutionId === school.id && user.status === "active").length,
      documents: db.documents.filter((doc) => doc.institutionId === school.id && doc.scope === "institution" && doc.status !== "superseded" && doc.status !== "rejected").length,
      pendingSignups: home.attention.signups,
      flags: schoolFlags({ oldestCreatedAt: oldest?.createdAt ?? null, answered: home.answered.current, adminLastSeen }, end),
    };
  });
  return rows.sort((a, b) => b.flags.length - a.flags.length || (b.waiting.oldestDays ?? -1) - (a.waiting.oldestDays ?? -1) || a.name.localeCompare(b.name));
}

export function buildSuperOverview(db: DB, now: Date): SuperOverview {
  const end = now.getTime();
  const schools = buildSchoolRows(db, now);
  const sum = (pick: (row: SchoolRow) => number) => schools.reduce((total, row) => total + pick(row), 0);
  const answeredHits = sum((row) => row.answered.hits);
  const answeredTotal = sum((row) => row.answered.total);
  const beforeHits = sum((row) => row.answeredBefore.hits);
  const beforeTotal = sum((row) => row.answeredBefore.total);
  const oldest = schools.map((row) => row.waiting.oldestDays).filter((value): value is number => value !== null);
  const weeklyRate = (week: number): Rate => {
    const rows = db.institutions.flatMap((school) => weekRows(db, school.id, end, week).filter((event) => event.meta?.kind === "question" && !event.meta.outOfScope));
    return rate(rows.filter((event) => event.meta?.kind === "question" && event.meta.answered).length, rows.length);
  };
  const answeredWeekly = Array.from({ length: 8 }, (_, index) => {
    const week = 7 - index;
    const value = weeklyRate(week);
    return value.percent === null ? null : { date: day(end - week * WEEK), count: value.percent };
  }).filter((row): row is DayCount => row !== null);
  const teachersWeekly = Array.from({ length: 8 }, (_, index) => {
    const week = 7 - index;
    return { date: day(end - week * WEEK), count: db.institutions.reduce((total, school) => total + activeTeachers(db, school.id, end, week), 0) };
  });
  const level = schools[0]?.waiting.level.map((point, index) => ({ date: point.date, count: sum((row) => row.waiting.level[index]?.count ?? 0) })) ?? [];
  const active = db.users.filter((user) => user.status === "active");
  return {
    now: now.toISOString(),
    schools,
    totals: {
      waiting: sum((row) => row.waiting.total),
      waitingBefore: sum((row) => row.waiting.previous),
      oldestDays: oldest.length ? Math.max(...oldest) : null,
      waitingLevel: level,
      answered: rate(answeredHits, answeredTotal),
      answeredBefore: rate(beforeHits, beforeTotal),
      answeredWeekly,
      teachers: { active: sum((row) => row.teachers.active), total: sum((row) => row.teachers.total) },
      teachersWeekly,
      unassigned: unassignedCount(db),
    },
    library: {
      institution: db.documents.filter((doc) => doc.scope === "institution" && doc.status !== "superseded" && doc.status !== "rejected").length,
      personal: db.documents.filter((doc) => doc.scope === "personal").length,
      superseded: db.documents.filter((doc) => doc.status === "superseded").length,
    },
    people: {
      faculty: active.filter((user) => user.role === "faculty").length,
      admins: active.filter((user) => user.role === "institution_admin").length,
      supers: active.filter((user) => user.role === "super_admin").length,
    },
    pipeline: healthView(db.healthChecks, now),
    recent: [...db.audit].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 8),
  };
}
