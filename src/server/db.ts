import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AuditEvent, DB, Session } from "@/lib/domain";
import { createSeed, SEED_VERSION } from "@/server/seed";

function dbFile() {
  if (process.env.VERCEL) return path.join("/tmp", "harness-db.json");
  return path.join(process.cwd(), ".data", "db.json");
}

let memory: DB | null = null;

function clone(db: DB): DB {
  return structuredClone(db);
}

export function loadDb(): DB {
  if (memory) return memory;
  const file = dbFile();
  try {
    const stored = JSON.parse(readFileSync(file, "utf8")) as DB;
    if (stored.seedVersion !== SEED_VERSION) throw new Error("Stale sample store.");
    memory = stored;
  } catch {
    memory = createSeed();
    saveDb(memory);
  }
  return memory;
}

export function saveDb(db: DB) {
  memory = db;
  const file = dbFile();
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(db));
  } catch {
    // Demo on Vercel still runs in memory when the filesystem refuses a write.
  }
}

export function resetDb() {
  const next = createSeed();
  saveDb(next);
  return next;
}

export function updateDb(change: (db: DB) => void) {
  const db = loadDb();
  change(db);
  saveDb(db);
  return db;
}

export function addAudit(db: DB, event: Omit<AuditEvent, "id" | "at">) {
  db.audit.unshift({
    id: `audit-${crypto.randomUUID().slice(0, 8)}`,
    at: new Date().toISOString(),
    ...event,
  });
}

export function freshDb(): DB {
  return clone(createSeed());
}

export function nid(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

/** The school the signed-in person belongs to, or null when there is none. Every school-scoped route starts here. */
export function schoolOf(db: DB, session: Session): string | null {
  return db.users.find((user) => user.id === session.userId)?.institutionId ?? null;
}

/** The documents a signed-in person can see: their own personal pages and their school's pages that are not rejected. */
export function visibleDocs(db: DB, session: Session) {
  const institutionId = db.users.find((user) => user.id === session.userId)?.institutionId ?? "";
  return db.documents.filter((doc) => {
    if (doc.scope === "personal") return doc.ownerId === session.userId;
    if (doc.institutionId !== institutionId) return false;
    return doc.status !== "rejected";
  });
}
