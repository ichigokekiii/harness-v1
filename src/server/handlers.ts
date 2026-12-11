import { NextResponse } from "next/server";
import { z } from "zod";
import type {
  Account,
  AgentEntry,
  Board,
  BoardContent,
  DB,
  FeedbackReason,
  LibraryDocument,
  QueueItem,
  RejectReason,
  Role,
  Session,
  Shape,
} from "@/lib/domain";
import { dismissKeys, publicAccount, roleWords, templateIds, type Citation } from "@/lib/domain";
import { canBulkApprove, isWaiting, rejectReasons } from "@/lib/queue";
import { adminCounts, buildAdminHome, homeRanges, type HomeRange } from "@/server/admin-home";
import { matchLine } from "@/lib/chat-history";
import { stripMarkers } from "@/lib/markdown-citations";
import { DEFAULT_BOARD_TITLE, LOG_LIMIT, NO_FILE_NOTE, REVIEW_NOTE, TEMPLATE_NOTE, draftedLabel, frameCount } from "@/lib/space-log";
import { buildTemplate, slideFrame, templates } from "@/lib/space-templates";
import { MAX_ITEMS, MAX_SHAPES, MAX_TEXT } from "@/lib/space-limits";
import { readSessionToken, tokenFromCookieHeader } from "@/lib/session";
import { buildSchoolRows, buildSuperOverview } from "@/server/super-overview";
import { healthNow, healthView, recordCheck, refreshSimulated } from "@/server/health";
import { decideSignup, schoolForEmail, unassignedCount } from "@/server/signups";
import { addAudit, loadDb, nid, resetDb, saveDb, schoolOf, updateDb, visibleDocs } from "@/server/db";
import { searchAll } from "@/server/search";
import { answererFor } from "@/server/answerer";
import { buildChatHome } from "@/server/chat-home";
import { beginTurn, drain, ndjsonStream, purgeDeletedThreads, rateAnswer, streamingThreads, ticketTopic, wipeCitingAnswers } from "@/server/turns";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Enter a username."),
  password: z.string().min(1, "Enter a password."),
});

const askSchema = z.object({
  text: z.string().trim().min(1, "Enter a question."),
  /** A follow-up: the answer is appended to this thread. */
  threadId: z.string().min(1).optional(),
});

/**
 * `regenerate` rewrites the thread's last answer (the old body is kept as an earlier version). `edit` replaces the text of
 * the user message `messageId`, drops everything after it and answers again.
 */
const streamSchema = z.object({
  text: z.string().trim().optional(),
  threadId: z.string().min(1).optional(),
  mode: z.enum(["new", "regenerate", "edit"]).optional(),
  messageId: z.string().min(1).optional(),
});

const threadEditSchema = z
  .object({
    title: z.string().trim().min(1, "Enter a name for the chat.").max(80, "Use 80 characters or fewer.").optional(),
    pinned: z.boolean().optional(),
  })
  .refine((body) => body.title !== undefined || body.pinned !== undefined, { message: "Nothing to change." });

/** A deleted chat can be brought back for this long. The Undo toast offers it for 5 seconds. */
const RESTORE_WINDOW_MS = 5 * 60_000;

const feedbackSchema = z
  .object({
    rating: z.enum(["up", "down"]).nullable(),
    reason: z.enum(["wrong", "not_in_documents", "outdated", "other"] as const satisfies readonly FeedbackReason[]).optional(),
  })
  .refine((body) => body.rating === "down" || body.reason === undefined, { message: "A reason goes with a thumbs down." });

const uploadSchema = z.object({
  name: z.string().trim().min(1),
  mime: z.string(),
});

const reviewSchema = z.object({
  action: z.enum(["approve", "reject", "needs_transcription"]),
  ocrText: z.string(),
  metadata: z.object({
    subject: z.string(),
    grade: z.string(),
    type: z.string(),
    department: z.string(),
    visibility: z.enum(["department", "institution"]),
    inputType: z.enum(["scan", "photo", "digital"]).nullable().optional(),
  }),
  reason: z.enum(["unreadable", "wrong_document", "duplicate", "personal_data", "other"]).optional(),
  confirmedText: z.boolean().optional(),
});

const inviteSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  role: z.enum(["faculty", "institution_admin"]),
  department: z.string().trim().min(1),
});

const passwordSchema = z.object({
  current: z.string().min(1),
  next: z.string().min(6, "Use at least 6 characters."),
});

const healthSchema = z.object({
  model: z.enum(["up", "down"]).optional(),
  ocr: z.enum(["up", "down"]).optional(),
  index: z.enum(["up", "down"]).optional(),
});

const MAX_POINTS = 5000;
/** The log is only ever appended to, and the editor trims it to this many (`capLog`), so a save is never refused for its length. */
const MAX_LOG = LOG_LIMIT;
const finite = z.number().finite();

/** A line under a log step. Its link stays inside the app: one leading slash, since `//host` and `/\host` leave it, and no whitespace or control character, since a URL parser drops a tab or newline and `/<tab>/host` becomes `//host`. */
const stepItem = z
  .object({
    text: z.string().max(MAX_TEXT),
    href: z.string().max(MAX_TEXT).regex(/^\/(?![/\\])[^\s\u0000-\u001f\u007f-\u009f]*$/).optional(),
    shapeId: z.string().max(MAX_TEXT).optional(),
  })
  .passthrough();

/** One line of a board's agent log (`AgentEntry`): each kind needs the fields the client reads, and extra fields are kept as sent. */
const logEntry = z.discriminatedUnion("kind", [
  z.object({ id: z.string().min(1), kind: z.literal("user"), text: z.string().max(MAX_TEXT), at: z.string().max(100) }).passthrough(),
  z.object({ id: z.string().min(1), kind: z.literal("step"), label: z.string().max(MAX_TEXT), state: z.enum(["done", "active"]), items: z.array(stepItem).max(MAX_ITEMS).optional() }).passthrough(),
  z.object({ id: z.string().min(1), kind: z.literal("note"), text: z.string().max(MAX_TEXT) }).passthrough(),
]);

/** What a shape must have to be stored. Other fields (text, fill, image) pass through as the editor wrote them. */
const shapeCheck = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["frame", "rect", "ellipse", "text", "draw", "comment", "group"]),
    x: finite,
    y: finite,
    w: finite,
    h: finite,
    rotation: finite.optional(),
    locked: z.boolean().optional(),
    hidden: z.boolean().optional(),
    generated: z.literal(true).optional(),
    // The chip puts `docId` into a link, and encoding a malformed one (a lone surrogate) would throw. Document ids are plain.
    cite: z.object({ docId: z.string().max(MAX_TEXT).regex(/^[A-Za-z0-9_-]+$/), title: z.string().max(MAX_TEXT), page: z.number().int().positive() }).optional(),
    text: z.string().max(MAX_TEXT).optional(),
    fill: z.string().max(200).optional(),
    parentId: z.string().nullable().optional(),
    points: z.array(z.object({ x: finite, y: finite })).max(MAX_POINTS).optional(),
  })
  .passthrough();

/** Checked in full, kept as sent: the stored shape is the editor's own object, not a stripped copy. */
const shapeSchema = z.custom<Shape>((value) => shapeCheck.safeParse(value).success, "Not a valid shape.");

/** A new board starts from a prompt or from a template. `attached` says a file was picked: only that fact is sent, never the file. */
const newBoardSchema = z
  .object({
    title: z.string().max(MAX_TEXT).optional(),
    prompt: z.string().max(MAX_TEXT).optional(),
    templateId: z.enum(templateIds).optional(),
    attached: z.literal(true).optional(),
  })
  .refine((body) => body.prompt || body.templateId);

const boardSchema = z.object({
  title: z.string().max(MAX_TEXT).refine((value) => value.trim().length > 0, "A board needs a title.").optional(),
  mode: z.enum(["freeform", "slides"]).optional(),
  shapes: z.array(shapeSchema).max(MAX_SHAPES).optional(),
  log: z.array(logEntry).max(MAX_LOG).optional(),
  /** Space "Save": the new content also becomes the board's saved version. */
  checkpoint: z.boolean().optional(),
});

function contentOf(board: Board): BoardContent {
  return structuredClone({ title: board.title, mode: board.mode, shapes: board.shapes, log: board.log });
}

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

function fail(error: string, status: number) {
  return json({ error }, status);
}

async function sessionFrom(request: Request) {
  return readSessionToken(tokenFromCookieHeader(request.headers.get("cookie") ?? ""));
}

function deny(session: Session | null, roles: Role[]) {
  if (!session) return fail("Sign in again.", 401);
  if (!roles.includes(session.role)) return fail("That action is for a different role.", 403);
  return undefined;
}

function userOf(db: DB, session: Session) {
  return db.users.find((user) => user.id === session.userId) ?? null;
}

/** Page text is read one document at a time (`GET library/:id`); lists and boards carry a short first-page preview instead. */
const PREVIEW_LENGTH = 280;
const withoutPages = (doc: LibraryDocument): LibraryDocument => {
  const first = doc.pages?.[0]?.trim();
  const firstPage = first && first.length > PREVIEW_LENGTH ? `${first.slice(0, PREVIEW_LENGTH).trimEnd()}…` : first;
  return { ...doc, pages: undefined, firstPage };
};

function classify(name: string, mime: string) {
  const lower = name.toLowerCase();
  if (mime === "application/pdf" || lower.endsWith(".pdf")) return "pdf" as const;
  if (mime === "image/jpeg" || mime === "image/png" || /\.(jpe?g|png)$/.test(lower)) return "image" as const;
  if (lower.endsWith(".docx") || mime.includes("wordprocessingml")) return "docx" as const;
  return null;
}

export async function loginLocal(username: string, password: string) {
  const parsed = loginSchema.safeParse({ username, password });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", status: 400 };
  const db = loadDb();
  const account = db.users.find(
    (user) => user.username === parsed.data.username && user.password === parsed.data.password,
  );
  if (account?.status === "declined") {
    return { error: "Your school's admin declined this account.", status: 403 };
  }
  if (!account || account.status === "disabled") {
    return { error: "That username and password did not match.", status: 401 };
  }
  if (account.status === "pending") {
    return { error: "Your school's admin still needs to approve this account.", status: 403 };
  }
  updateDb((next) => {
    const person = next.users.find((user) => user.id === account.id);
    if (person) person.lastSignInAt = new Date().toISOString();
    addAudit(next, {
      actor: account.name,
      action: "login",
      detail: `Signed in as ${roleWords(account.role)}.`,
      institutionId: account.institutionId,
    });
  });
  return { account };
}

const registerSchema = z.object({
  name: z.string().min(1, "Enter your name."),
  username: z.string().min(1, "Choose a username."),
  email: z.string().email("Enter a valid email."),
  password: z.string().min(6, "Use at least 6 characters."),
});

export async function registerLocal(input: unknown) {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", status: 400 };
  const db = loadDb();
  const username = parsed.data.username.trim();
  const email = parsed.data.email.trim().toLowerCase();
  if (db.users.some((user) => user.username.toLowerCase() === username.toLowerCase() || user.email.toLowerCase() === email)) {
    return { error: "That username or email is already in use.", status: 409 };
  }
  updateDb((next) => {
    const account: Account = {
      id: nid("user"),
      username,
      password: parsed.data.password,
      name: parsed.data.name.trim(),
      email,
      role: "faculty",
      department: "General",
      institutionId: schoolForEmail(next, email),
      status: "pending",
      requestedAt: new Date().toISOString(),
    };
    next.users.push(account);
    addAudit(next, {
      actor: account.name,
      action: "register",
      detail: `${account.name} asked to join.`,
      institutionId: account.institutionId,
    });
  });
  return { ok: true as const, matched: schoolForEmail(db, email) !== null };
}

export async function loginFastApi(email: string, password: string) {
  if (process.env.NEXT_PUBLIC_HARNESS_API !== "fastapi") return null;
  const base = process.env.NEXT_PUBLIC_FASTAPI_URL || "http://127.0.0.1:8000";
  try {
    const response = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, role: "faculty" }),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { token?: string; role?: string; name?: string; email?: string };
    if (!data.token) return null;
    const role: Role = data.role === "admin" ? "institution_admin" : "faculty";
    return {
      token: data.token,
      role,
      name: data.name || email,
      email: data.email || email,
    };
  } catch {
    return null;
  }
}

/**
 * Record a decision on a queue page and keep its document in step. A snapshot of the page and its
 * document is kept on the item so Undo can restore both exactly.
 */
function decide(
  next: DB,
  item: QueueItem,
  action: "approve" | "reject" | "needs_transcription",
  session: Session,
  options: { reason?: RejectReason; edits?: Pick<QueueItem, "ocrText" | "metadata"> },
) {
  const at = new Date().toISOString();
  const { before: _previous, ...snapshot } = item;
  void _previous;
  const doc = item.documentId ? next.documents.find((entry) => entry.id === item.documentId) : undefined;
  // Snapshot first, then apply the reviewer's edits, so Undo returns the page exactly as it was.
  item.before = { item: structuredClone(snapshot), document: doc ? structuredClone(doc) : null };
  if (options.edits) {
    item.ocrText = options.edits.ocrText;
    item.metadata = options.edits.metadata;
  }
  item.status = action === "approve" ? "approved" : action === "reject" ? "rejected" : "needs_transcription";
  if (action !== "needs_transcription") item.decidedAt = at;
  if (action === "reject") item.rejectReason = options.reason ?? "other";
  if (doc && action === "approve") {
    if (doc.scope === "personal" && item.source === "faculty_upload") {
      // An upload to the teacher's own library: the reviewer checks it and may fix its labels, but it stays private to its owner.
      doc.subject = item.metadata.subject;
      doc.grade = item.metadata.grade;
      doc.department = item.metadata.department;
    } else if (doc.scope === "personal") {
      doc.scope = "institution";
      doc.visibility = item.metadata.visibility;
      doc.subject = item.metadata.subject;
      doc.grade = item.metadata.grade;
      doc.department = item.metadata.department;
    }
    doc.status = "approved";
    doc.shareStatus = doc.shareStatus ? "approved" : undefined;
    doc.approvedAt = at;
  }
  if (doc && action === "reject" && doc.scope === "personal") {
    if (item.source === "faculty_share") {
      // Declining a share only declines the sharing: the page the school already approved stays approved and private.
      doc.shareStatus = "rejected";
    } else {
      // A rejected upload was never shared, so it carries no share state.
      if (item.source !== "faculty_upload") doc.shareStatus = "rejected";
      doc.status = "rejected";
    }
  }
  if (!doc && action === "approve") {
    const created: LibraryDocument = {
      id: nid("doc"),
      title: item.title,
      scope: "institution",
      ownerId: session.userId,
      institutionId: item.institutionId,
      department: item.metadata.department,
      subject: item.metadata.subject,
      grade: item.metadata.grade,
      kind: "pdf",
      visibility: item.metadata.visibility,
      status: "approved",
      retrieval: true,
      version: 1,
      pageCount: item.pageCount,
      updatedAt: at,
      approvedAt: at,
      versions: [{ version: 1, updatedAt: at, note: "Approved from the queue." }],
    };
    next.documents.unshift(created);
    item.documentId = created.id;
    item.before.createdDocumentId = created.id;
  }
  const page = item.pageCount > 1 ? `, page ${item.page}` : "";
  addAudit(next, {
    actor: session.name,
    action,
    detail:
      action === "approve"
        ? `Approved ${item.title}${page}.`
        : action === "reject"
          ? `Rejected ${item.title}${page}: ${rejectReasons[item.rejectReason ?? "other"].toLowerCase()}.`
          : `Sent ${item.title}${page} back for transcription.`,
    institutionId: item.institutionId,
  });
}

/** Test hooks for threads/stream: `?pace=<ms>` and `?fail=after:<n>`. Ignored in production. */
function testHooks(request: Request): { paceMs?: number; failAfter?: number } {
  if (process.env.NODE_ENV === "production") return {};
  const params = new URL(request.url).searchParams;
  const pace = params.get("pace");
  const fail = /^after:(\d+)$/.exec(params.get("fail") ?? "");
  return {
    paceMs: pace !== null && pace !== "" && Number.isFinite(Number(pace)) && Number(pace) >= 0 ? Number(pace) : undefined,
    failAfter: fail ? Number(fail[1]) : undefined,
  };
}

export async function handle(method: string, parts: string[], request: Request) {
  if (method === "POST" && parts[0] === "reset") {
    if (process.env.NODE_ENV === "production") return fail("Not found.", 404);
    resetDb();
    streamingThreads().clear();
    return json({ ok: true });
  }

  const session = await sessionFrom(request);
  const db = loadDb();
  if (refreshSimulated(db, Date.now())) saveDb(db);
  // Faculty and school admins always belong to a school. A miss is a 401, never another school's data.
  const school = session && session.role !== "super_admin" ? schoolOf(db, session) : null;
  if (session && session.role !== "super_admin" && !school) return fail("Sign in again.", 401);

  if (method === "GET" && parts[0] === "meta") {
    return json({ mode: process.env.NEXT_PUBLIC_HARNESS_API === "fastapi" ? "fastapi" : "mock" });
  }

  if (method === "GET" && parts[0] === "chat" && parts[1] === "home" && parts.length === 2) {
    const denied = deny(session, ["faculty"]);
    if (denied) return denied;
    return json(buildChatHome(db, school ?? ""));
  }

  if (method === "POST" && parts[0] === "me" && parts[1] === "dismiss" && parts.length === 2) {
    const denied = deny(session, ["faculty", "institution_admin", "super_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    const body = z.object({ key: z.enum(dismissKeys) }).safeParse(await request.json().catch(() => ({})));
    if (!body.success) return fail("Nothing to dismiss.", 400);
    updateDb((next) => {
      const account = userOf(next, session);
      if (account && !account.dismissed?.includes(body.data.key)) account.dismissed = [...(account.dismissed ?? []), body.data.key];
    });
    return json({ ok: true });
  }

  if (method === "GET" && parts[0] === "search" && parts.length === 1) {
    const denied = deny(session, ["faculty", "institution_admin", "super_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    return json(searchAll(db, session, new URL(request.url).searchParams.get("q") ?? ""));
  }

  if (parts[0] === "threads") {
    const denied = deny(session, ["faculty"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    if (method === "GET" && parts.length === 1) {
      const query = (new URL(request.url).searchParams.get("q") ?? "").trim();
      const mine = db.threads.filter((thread) => thread.ownerId === session.userId && !thread.unlisted && !thread.deletedAt);
      if (query) {
        // A chat matches by its title or by anything said in it. `match` is the line that holds the text, when a message does.
        const needle = query.toLowerCase();
        const found = mine
          .map((thread) => ({ thread, match: matchLine(thread, query) }))
          .filter(({ thread, match }) => match !== null || thread.title.toLowerCase().includes(needle))
          .sort((a, b) => Date.parse(b.thread.updatedAt) - Date.parse(a.thread.updatedAt));
        return json({ threads: found.map(({ thread: { messages, ...thread }, match }) => ({ ...thread, preview: stripMarkers(messages.at(-1)?.content ?? ""), match })) });
      }
      return json({ threads: mine.map(({ messages, ...thread }) => ({ ...thread, preview: stripMarkers(messages.at(-1)?.content ?? "") })) });
    }
    if (method === "GET" && parts[1]) {
      const thread = db.threads.find((item) => item.id === parts[1] && item.ownerId === session.userId && !item.deletedAt);
      if (!thread) return fail("Thread not found.", 404);
      return json({ thread, health: healthNow(db.healthChecks) });
    }
    if (method === "POST" && parts.length === 2 && parts[1] !== "ask" && parts[1] !== "stream") {
      const body = threadEditSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail(body.error.issues[0]?.message ?? "Nothing to change.", 400);
      if (!db.threads.some((item) => item.id === parts[1] && item.ownerId === session.userId && !item.deletedAt)) return fail("Thread not found.", 404);
      updateDb((next) => {
        const thread = next.threads.find((item) => item.id === parts[1]);
        if (!thread) return;
        if (body.data.title !== undefined) {
          thread.title = body.data.title;
          thread.titleEdited = true;
        }
        if (body.data.pinned !== undefined) thread.pinned = body.data.pinned ? true : undefined;
      });
      return json({ ok: true });
    }
    if (method === "DELETE" && parts.length === 2) {
      if (!db.threads.some((item) => item.id === parts[1] && item.ownerId === session.userId && !item.deletedAt)) return fail("Thread not found.", 404);
      const at = Date.now();
      updateDb((next) => {
        const thread = next.threads.find((item) => item.id === parts[1]);
        if (thread) thread.deletedAt = new Date(at).toISOString();
        purgeDeletedThreads(next, at, RESTORE_WINDOW_MS);
      });
      return json({ ok: true });
    }
    if (method === "POST" && parts[2] === "restore" && parts.length === 3) {
      const thread = db.threads.find((item) => item.id === parts[1] && item.ownerId === session.userId);
      if (!thread) return fail("Thread not found.", 404);
      if (!thread.deletedAt) return json({ ok: true });
      if (Date.now() - Date.parse(thread.deletedAt) > RESTORE_WINDOW_MS) return fail("This chat can no longer be restored.", 404);
      updateDb((next) => {
        const restored = next.threads.find((item) => item.id === parts[1]);
        if (restored) restored.deletedAt = undefined;
      });
      return json({ ok: true });
    }
    if (method === "POST" && (parts[1] === "ask" || parts[1] === "stream")) {
      const streaming = parts[1] === "stream";
      const raw: unknown = await request.json().catch(() => ({}));
      const body = streaming ? streamSchema.safeParse(raw) : askSchema.safeParse(raw);
      if (!body.success) return fail(body.error.issues[0]?.message ?? "Enter a question.", 400);
      const { threadId } = body.data;
      const mode = "mode" in body.data ? (body.data.mode ?? "new") : "new";
      const messageId = "messageId" in body.data ? body.data.messageId : undefined;
      let text = body.data.text ?? "";
      // A new thread is not saved until its answer ends, so a thread that is being written counts as found.
      if (threadId && streamingThreads().has(threadId)) return fail("An answer is still being written.", 409);
      const thread = threadId ? db.threads.find((item) => item.id === threadId && item.ownerId === session.userId && !item.deletedAt) : undefined;
      if (threadId && !thread) return fail("Thread not found.", 404);
      if (mode === "regenerate") {
        // The question is the one saved before the answer, never text from the client.
        const last = thread?.messages.at(-1);
        const asked = thread?.messages.at(-2);
        if (!thread || !last || last.id !== messageId || last.role !== "assistant" || last.status === "streaming" || asked?.role !== "user") {
          return fail("Only the last answer of a chat can be regenerated.", 409);
        }
        text = asked.content;
      } else if (mode === "edit") {
        // The edited text comes from the client, but only a user message of this thread can be replaced.
        if (!thread || !messageId) return fail("Choose the message to edit.", 400);
        if (!thread.messages.some((item) => item.id === messageId && item.role === "user")) return fail("Only your own messages can be edited.", 409);
        if (!text) return fail("Enter a question.", 400);
      } else if (!text) {
        return fail("Enter a question.", 400);
      }
      const hooks = streaming ? testHooks(request) : {};
      // The request's own signal stops the Answerer when the client hangs up.
      const controller = new AbortController();
      if (request.signal.aborted) controller.abort();
      request.signal.addEventListener("abort", () => controller.abort(), { once: true });
      const began = await beginTurn({
        answerer: answererFor(session),
        session,
        school: school ?? "",
        question: text,
        // The JSON transport waits for the whole answer, so it never paces the words.
        context: { db, session, school: school ?? "", threadId: threadId ?? null, paceMs: streaming ? hooks.paceMs : 0, reuseOwnAnswer: !streaming },
        controller,
        mode,
        messageId: mode === "regenerate" ? messageId : undefined,
        userMessageId: mode === "edit" ? messageId : undefined,
        failAfter: hooks.failAfter,
      });
      if (!began.ok) return fail(began.error, began.status);
      if (streaming) {
        return new Response(ndjsonStream(began.turn), {
          headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
        });
      }
      if ((await drain(began.turn)) === "error") return fail("The answer could not be finished.", 502);
      return json({ threadId: began.turn.start.threadId });
    }
    if (method === "POST" && parts[2] === "messages" && parts[3] && parts[4] === "feedback" && parts.length === 5) {
      const body = feedbackSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail(body.error.issues[0]?.message ?? "Choose a rating.", 400);
      const thread = db.threads.find((item) => item.id === parts[1] && item.ownerId === session.userId && !item.deletedAt);
      const message = thread?.messages.find((item) => item.id === parts[3] && item.role === "assistant");
      if (!thread || !message) return fail("Answer not found.", 404);
      if (message.status && message.status !== "done") return fail("Only a finished answer can be rated.", 409);
      const { rating, reason } = body.data;
      let counted = false;
      updateDb((next) => {
        counted = rateAnswer(next, thread.id, message.id, rating === null ? { rating } : { rating, reason })?.counted ?? false;
      });
      return json({ ok: true, counted });
    }
    if (method === "POST" && parts[2] === "ticket") {
      const reported = db.threads.find((item) => item.id === parts[1] && item.ownerId === session.userId && !item.deletedAt);
      if (!reported) return fail("Thread not found.", 404);
      // One open ticket per topic, the same rule as the admin Home gap list.
      if (db.tickets.some((ticket) => ticket.institutionId === (school ?? "") && ticket.status === "open" && ticket.kind === "missing_document" && ticket.topic === ticketTopic(db, reported))) {
        return fail("A ticket for that topic is already open.", 409);
      }
      updateDb((next) => {
        const thread = next.threads.find((item) => item.id === parts[1]);
        next.tickets.unshift({
          id: nid("ticket"),
          kind: "missing_document",
          status: "open",
          title: thread?.title ?? "Missing document",
          detail: `${session.name} reported a missing document from ${thread?.title ?? "a chat"}.`,
          topic: thread ? ticketTopic(next, thread) : undefined,
          question: [...(thread?.messages ?? [])].reverse().find((message) => message.role === "user")?.content,
          openedBy: session.name,
          institutionId: school ?? "",
          createdAt: new Date().toISOString(),
        });
        addAudit(next, {
          actor: session.name,
          action: "ticket",
          detail: "Reported a missing document.",
          institutionId: school ?? "",
        });
      });
      return json({ ok: true });
    }
  }

  if (parts[0] === "library") {
    const denied = deny(session, ["faculty"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    if (method === "GET" && parts.length === 2) {
      // One page the asker can see: its text, and which of the asker's own chats cite it.
      const doc = visibleDocs(db, session).find((item) => item.id === parts[1]);
      if (!doc) return fail("Document not found.", 404);
      const cites = (citations: Citation[] | undefined) => citations?.some((citation) => citation.docId === doc.id) ?? false;
      const citedBy = db.threads
        .filter((thread) => thread.ownerId === session.userId && !thread.deletedAt && !thread.unlisted)
        .filter((thread) => thread.messages.some((message) => cites(message.citations) || message.earlier?.some((version) => cites(version.citations))))
        .map((thread) => ({ threadId: thread.id, title: thread.title }));
      // A page made outside the sample seed has no stored text yet: one honest line per page.
      const pages = doc.pages ?? Array.from({ length: doc.pageCount }, () => "No page text is stored for this sample document.");
      const newer = doc.supersededBy ? visibleDocs(db, session).find((item) => item.id === doc.supersededBy) : undefined;
      return json({ document: withoutPages(doc), pages, citedBy, newer: newer ? { id: newer.id, title: newer.title } : null });
    }
    if (method === "GET") {
      const scope = new URL(request.url).searchParams.get("scope");
      const docs = visibleDocs(db, session).filter((doc) => (scope === "personal" ? doc.scope === "personal" : scope === "institution" ? doc.scope === "institution" : true));
      return json({ documents: docs.map(withoutPages) });
    }
    if (method === "POST" && parts[1] === "upload") {
      const body = uploadSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Choose a file.", 400);
      const kind = classify(body.data.name, body.data.mime);
      if (!kind) {
        return fail("Use a PDF, JPEG, or PNG. A DOCX file is only a slide source.", 400);
      }
      let documentId = "";
      updateDb((next) => {
        const owner = userOf(next, session);
        const doc: LibraryDocument = {
          id: nid("doc"),
          title: body.data.name.replace(/\.[^.]+$/, ""),
          scope: "personal",
          ownerId: session.userId,
          institutionId: school ?? "",
          department: owner?.department ?? "Science",
          subject: "General",
          grade: "Grade 7",
          kind,
          visibility: "private",
          // A slide source never reaches chat, so it has nothing to review. Anything else waits for the school's admins (D12).
          status: kind === "docx" ? "approved" : "pending",
          retrieval: kind !== "docx",
          version: 1,
          pageCount: 1,
          updatedAt: new Date().toISOString(),
          versions: [{ version: 1, updatedAt: new Date().toISOString(), note: kind === "docx" ? "Uploaded to Personal." : "Uploaded to Personal. Waiting for review." }],
        };
        documentId = doc.id;
        next.documents.unshift(doc);
        if (kind !== "docx") {
          // Same shape as a page uploaded from the admin queue: the reader has not run, so a person has to read it.
          next.queue.unshift({
            id: nid("queue"),
            documentId: doc.id,
            title: doc.title,
            page: 1,
            pageCount: 1,
            confidence: 70,
            handwritten: false,
            status: "needs_review",
            flags: [],
            lowWords: [],
            source: "faculty_upload",
            uploadedBy: session.name,
            institutionId: doc.institutionId,
            scanLines: [body.data.name, "Waiting for transcription."],
            ocrText: "",
            metadata: {
              subject: doc.subject,
              grade: doc.grade,
              type: kind,
              department: doc.department,
              visibility: "department",
              inputType: kind === "image" ? "photo" : null,
            },
            createdAt: new Date().toISOString(),
          });
        }
        addAudit(next, {
          actor: session.name,
          action: "upload",
          detail: `Uploaded ${doc.title}.`,
          institutionId: doc.institutionId,
        });
      });
      return json({
        documentId,
        status: kind === "docx" ? "approved" : "pending",
        message: kind === "docx" ? "Saved as a slide source. It is not added to chat retrieval." : "Saved to Personal. It is waiting for your school's review.",
      });
    }
    if (method === "POST" && parts[2] === "share") {
      let missing = false;
      let unapproved = false;
      let shared = false;
      let notPersonal = false;
      updateDb((next) => {
        const doc = next.documents.find((item) => item.id === parts[1] && item.ownerId === session.userId);
        if (!doc) {
          missing = true;
          return;
        }
        // One request at a time, and none for a page the school already took: a double click or a script must not queue two.
        if (doc.scope !== "personal") {
          notPersonal = true;
          return;
        }
        if (doc.shareStatus === "pending" || doc.shareStatus === "approved") {
          shared = true;
          return;
        }
        // Only a page the school has approved can be offered to the whole school.
        if (doc.status !== "approved") {
          unapproved = true;
          return;
        }
        doc.shareStatus = "pending";
        next.queue.unshift({
          id: nid("queue"),
          documentId: doc.id,
          title: doc.title,
          page: 1,
          pageCount: doc.pageCount,
          confidence: 90,
          handwritten: false,
          status: "needs_review",
          flags: [],
          lowWords: [],
          source: "faculty_share",
          uploadedBy: session.name,
          institutionId: doc.institutionId,
          scanLines: [doc.title, "Shared from Personal."],
          ocrText: doc.title,
          metadata: {
            subject: doc.subject,
            grade: doc.grade,
            type: doc.kind,
            department: doc.department,
            visibility: "institution",
            inputType: "digital",
          },
          createdAt: new Date().toISOString(),
        });
      });
      if (missing) return fail("Document not found.", 404);
      if (notPersonal) return fail("Only a personal page can be shared.", 409);
      if (shared) return fail("This page is already shared or waiting for review.", 409);
      if (unapproved) return fail("This page can be shared once your school has approved it.", 409);
      return json({ status: "pending" });
    }
    if (method === "POST" && parts[2] === "retire") {
      const target = visibleDocs(db, session).find((item) => item.id === parts[1]);
      if (!target) return fail("Document not found.", 404);
      if (target.scope !== "institution" || target.status !== "approved") return fail("Only an approved school document can be retired.", 409);
      if (db.tickets.some((ticket) => ticket.kind === "retirement" && ticket.status === "open" && ticket.documentId === target.id)) {
        return fail("A retirement request for this document is already open.", 409);
      }
      updateDb((next) => {
        const doc = next.documents.find((item) => item.id === parts[1]);
        next.tickets.unshift({
          id: nid("ticket"),
          kind: "retirement",
          status: "open",
          title: `Retire ${doc?.title ?? "document"}`,
          detail: `${session.name} asked to retire ${doc?.title ?? "a document"}.`,
          documentId: doc?.id,
          openedBy: session.name,
          institutionId: doc?.institutionId ?? school ?? "",
          createdAt: new Date().toISOString(),
        });
      });
      return json({ ok: true });
    }
  }

  if (parts[0] === "queue") {
    const denied = deny(session, ["institution_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    const institutionId = userOf(db, session)?.institutionId ?? "";
    if (method === "GET" && !parts[1]) {
      // Approved and rejected items leave the queue. Their status lives on the document.
      // Passed lists what was auto-indexed at 95% or more, so an admin can audit what never waited.
      const mine = db.queue.filter((entry) => entry.institutionId === institutionId);
      return json({ items: mine.filter(isWaiting), passed: mine.filter((entry) => entry.status === "auto_indexed") });
    }
    if (method === "GET" && parts[1]) {
      const item = db.queue.find((entry) => entry.id === parts[1] && entry.institutionId === institutionId);
      if (!item) return fail("Queue item not found.", 404);
      return json({ item });
    }
    if (method === "POST" && parts[1] === "approve") {
      // Bulk approve: quick-check pages only, all or nothing (plan §5.3).
      const body = z.object({ ids: z.array(z.string()).min(1).max(100) }).safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Choose pages to approve.", 400);
      const ids = [...new Set(body.data.ids)];
      const items = ids.map((id) => db.queue.find((entry) => entry.id === id && entry.institutionId === institutionId));
      if (items.some((item) => !item)) return fail("Queue item not found.", 404);
      const refused = items.filter((item) => item && !canBulkApprove(item));
      if (refused.length) return fail(`Open ${refused[0]?.title} to review it. Bulk approve is for quick-check pages only.`, 409);
      updateDb((next) => {
        for (const id of ids) {
          const item = next.queue.find((entry) => entry.id === id);
          if (item && canBulkApprove(item)) decide(next, item, "approve", session, {});
        }
      });
      return json({ ok: true });
    }
    if (method === "POST" && parts[1] === "undo") {
      const body = z.object({ ids: z.array(z.string()).min(1).max(100) }).safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Choose pages to restore.", 400);
      const items = body.data.ids.map((id) => db.queue.find((entry) => entry.id === id && entry.institutionId === institutionId));
      if (items.some((item) => !item?.before)) return fail("That decision can no longer be undone.", 409);
      updateDb((next) => {
        for (const id of body.data.ids) {
          const index = next.queue.findIndex((entry) => entry.id === id);
          const before = next.queue[index]?.before;
          if (!before) continue;
          next.queue[index] = structuredClone(before.item);
          if (before.createdDocumentId) next.documents = next.documents.filter((doc) => doc.id !== before.createdDocumentId);
          if (before.document) {
            const docIndex = next.documents.findIndex((doc) => doc.id === before.document?.id);
            if (docIndex >= 0) next.documents[docIndex] = structuredClone(before.document);
          }
          addAudit(next, { actor: session.name, action: "undo_review", detail: `Undid the decision on ${before.item.title}.`, institutionId: before.item.institutionId });
        }
      });
      return json({ ok: true });
    }
    if (method === "POST" && parts[1] === "upload") {
      const body = uploadSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Choose a file.", 400);
      const kind = classify(body.data.name, body.data.mime);
      if (!kind || kind === "docx") return fail("Upload a PDF, JPEG, or PNG.", 400);
      updateDb((next) => {
        next.queue.unshift({
          id: nid("queue"),
          title: body.data.name.replace(/\.[^.]+$/, ""),
          page: 1,
          pageCount: 1,
          confidence: 70,
          handwritten: false,
          status: "needs_review",
          flags: [],
          lowWords: [],
          source: "upload",
          uploadedBy: session.name,
          institutionId: school ?? "",
          scanLines: [body.data.name, "Waiting for transcription."],
          ocrText: "",
          metadata: {
            subject: "General",
            grade: "Grade 7",
            type: kind,
            department: userOf(next, session)?.department ?? "Records",
            visibility: "department",
            inputType: kind === "image" ? "photo" : null,
          },
          createdAt: new Date().toISOString(),
        });
      });
      return json({ ok: true });
    }
    if (method === "POST" && parts[2] === "review") {
      const body = reviewSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Check the metadata.", 400);
      if (body.data.action === "reject" && !body.data.reason) return fail("Choose why you are rejecting the page.", 400);
      const item = db.queue.find((entry) => entry.id === parts[1] && entry.institutionId === institutionId);
      if (!item) return fail("Queue item not found.", 404);
      if (!isWaiting(item)) return fail("That page was already reviewed.", 409);
      if (body.data.action === "approve" && item.flags.length && !body.data.confirmedText) {
        return fail("This page may contain injected instructions. Confirm you checked the text before approving.", 409);
      }
      updateDb((next) => {
        const target = next.queue.find((entry) => entry.id === item.id);
        if (!target) return;
        decide(next, target, body.data.action, session, {
          reason: body.data.reason,
          edits: {
            ocrText: body.data.ocrText,
            metadata: { ...body.data.metadata, inputType: body.data.metadata.inputType === undefined ? target.metadata.inputType : body.data.metadata.inputType },
          },
        });
      });
      return json({ ok: true });
    }
  }

  if (parts[0] === "documents") {
    const denied = deny(session, ["institution_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    const institutionId = userOf(db, session)?.institutionId ?? "";
    if (method === "GET") {
      // The admin list is the institution library. Private personal files stay out until a share is approved.
      const cited = new Map<string, number>();
      for (const event of db.audit) {
        if (event.institutionId !== institutionId || event.meta?.kind !== "question") continue;
        for (const id of event.meta.documentIds) cited.set(id, (cited.get(id) ?? 0) + 1);
      }
      return json({
        documents: db.documents
          .filter((doc) => doc.scope === "institution" && doc.institutionId === institutionId)
          .map((doc) => ({ ...withoutPages(doc), cited: cited.get(doc.id) ?? 0 })),
      });
    }
    const target = db.documents.find((doc) => doc.id === parts[1] && doc.institutionId === institutionId && doc.scope === "institution");
    if (!target) return fail("Document not found.", 404);
    if (method === "DELETE" && parts[1]) {
      // PR 3 (FR-17, TC1): delete permanently. Answers that cite it are wiped, because their text can quote it.
      updateDb((next) => {
        next.documents = next.documents.filter((doc) => doc.id !== target.id);
        next.queue = next.queue.filter((item) => item.documentId !== target.id);
        for (const ticket of next.tickets) {
          if (ticket.documentId === target.id && ticket.status === "open") ticket.status = "done";
        }
        for (const doc of next.documents) {
          if (doc.supersededBy === target.id) doc.supersededBy = undefined;
        }
        wipeCitingAnswers(next, target.id);
        addAudit(next, { actor: session.name, action: "document_deleted", detail: `Deleted ${target.title} permanently, with its search entries and cached answers.`, institutionId });
      });
      return json({ ok: true });
    }
    if (method === "POST" && parts[1]) {
      const body = z
        .object({
          visibility: z.enum(["department", "institution"]).optional(),
          searchable: z.boolean().optional(),
          supersededBy: z.string().optional(),
        })
        .safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Check the document.", 400);
      const replacement = body.data.supersededBy ? db.documents.find((doc) => doc.id === body.data.supersededBy && doc.institutionId === institutionId && doc.status === "approved") : undefined;
      if (body.data.supersededBy && (!replacement || replacement.id === target.id)) return fail("Choose an approved document to replace it.", 400);
      updateDb((next) => {
        const doc = next.documents.find((item) => item.id === target.id);
        if (!doc) return;
        if (body.data.visibility) {
          doc.visibility = body.data.visibility;
          addAudit(next, { actor: session.name, action: "visibility", detail: `Made ${doc.title} visible to the ${doc.visibility}.`, institutionId });
        }
        if (replacement) {
          doc.status = "superseded";
          doc.supersededBy = replacement.id;
          addAudit(next, { actor: session.name, action: "supersede", detail: `Superseded ${doc.title} with ${replacement.title}.`, institutionId });
        } else if (body.data.searchable === false) {
          doc.status = "superseded";
          doc.supersededBy = undefined;
          addAudit(next, { actor: session.name, action: "remove_from_search", detail: `Removed ${doc.title} from search.`, institutionId });
        } else if (body.data.searchable === true) {
          doc.status = "approved";
          doc.supersededBy = undefined;
          addAudit(next, { actor: session.name, action: "restore_to_search", detail: `Restored ${doc.title} to search.`, institutionId });
        }
      });
      return json({ ok: true });
    }
  }

  if (parts[0] === "people") {
    const denied = deny(session, ["institution_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    if (method === "GET") {
      // Platform accounts never appear in a school directory.
      const institutionId = userOf(db, session)?.institutionId ?? "";
      return json({
        people: db.users
          .filter((user) => user.institutionId === institutionId && user.role !== "super_admin")
          .map(publicAccount),
      });
    }
    if (method === "POST" && !parts[1]) {
      const body = inviteSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail(body.error.issues[0]?.message ?? "Check the person.", 400);
      updateDb((next) => {
        const account: Account = {
          id: nid("user"),
          username: body.data.email.split("@")[0] || nid("user"),
          password: "123456",
          name: body.data.name,
          email: body.data.email,
          role: body.data.role,
          department: body.data.department,
          institutionId: school ?? "",
          status: "active",
        };
        next.users.push(account);
        addAudit(next, {
          actor: session.name,
          action: "invite",
          detail: `Invited ${account.name}.`,
          institutionId: account.institutionId,
        });
      });
      return json({ ok: true });
    }
    if (method === "POST" && (parts[2] === "approve" || parts[2] === "decline")) {
      // D8: a school admin approves or declines their own school's sign-ups.
      const body = z
        .object({ role: z.enum(["faculty", "institution_admin"]).optional(), reason: z.string().max(300).optional() })
        .safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Check the decision.", 400);
      const person = db.users.find((item) => item.id === parts[1] && item.institutionId === school && item.role !== "super_admin");
      if (!person) return fail("Person not found.", 404);
      let outcome: ReturnType<typeof decideSignup> | undefined;
      updateDb((next) => {
        outcome = decideSignup(
          next,
          session.name,
          person.id,
          parts[2] === "approve"
            ? { kind: "approve", role: body.data.role ?? (person.role === "institution_admin" ? "institution_admin" : "faculty"), institutionId: school ?? "" }
            : { kind: "decline", reason: body.data.reason },
        );
      });
      if (outcome && "error" in outcome) return fail(outcome.error, outcome.status);
      return json({ ok: true });
    }
    if (method === "POST" && parts[2] === "status") {
      const body = z.object({ status: z.enum(["active", "disabled"]) }).safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Choose a status.", 400);
      const institutionId = userOf(db, session)?.institutionId ?? "";
      const target = db.users.find((item) => item.id === parts[1]);
      if (!target || target.institutionId !== institutionId) return fail("Person not found.", 404);
      if (target.role === "super_admin") return fail("Platform accounts are managed by a super admin.", 403);
      if (target.id === session.userId) return fail("You cannot change your own account here.", 403);
      if (target.status === "pending") return fail("Approve or decline the sign-up first.", 409);
      updateDb((next) => {
        const person = next.users.find((item) => item.id === target.id);
        if (!person) return;
        person.status = body.data.status;
        addAudit(next, {
          actor: session.name,
          action: body.data.status === "active" ? "enable" : "disable",
          detail: `${body.data.status === "active" ? "Turned on" : "Turned off"} ${person.name}.`,
          institutionId: person.institutionId,
        });
      });
      return json({ ok: true });
    }
  }

  if (parts[0] === "tickets") {
    const denied = deny(session, ["institution_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    if (method === "GET") {
      const institutionId = userOf(db, session)?.institutionId ?? "";
      return json({ tickets: db.tickets.filter((ticket) => ticket.institutionId === institutionId) });
    }
    if (method === "POST" && !parts[1]) {
      // From the admin Home gap list: file a missing-document ticket for an unanswered topic.
      const body = z.object({ topic: z.string().trim().min(1).max(120), question: z.string().max(200).optional() }).safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Name the topic.", 400);
      const institutionId = userOf(db, session)?.institutionId ?? "";
      const topic = body.data.topic;
      if (db.tickets.some((ticket) => ticket.institutionId === institutionId && ticket.status === "open" && ticket.kind === "missing_document" && ticket.topic === topic)) {
        return fail("A ticket for that topic is already open.", 409);
      }
      const id = nid("ticket");
      updateDb((next) => {
        next.tickets.unshift({
          id,
          kind: "missing_document",
          status: "open",
          title: `Missing document: ${topic}`,
          detail: `Faculty asked about ${topic} and no approved page answered.`,
          topic,
          question: body.data.question,
          openedBy: session.name,
          institutionId,
          createdAt: new Date().toISOString(),
        });
        addAudit(next, { actor: session.name, action: "ticket", detail: `Opened a ticket for ${topic}.`, institutionId });
      });
      return json({ id });
    }
    if (method === "POST" && parts[2] === "resolve") {
      // approve: retirement tickets only. dismiss or close: any ticket.
      const body = z.object({ action: z.enum(["approve", "dismiss", "close"]) }).safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Choose an action.", 400);
      const institutionId = userOf(db, session)?.institutionId ?? "";
      const found = db.tickets.find((item) => item.id === parts[1] && item.institutionId === institutionId);
      if (!found) return fail("Ticket not found.", 404);
      if (found.status === "done") return fail("That ticket is already closed.", 409);
      if (body.data.action === "approve" && found.kind !== "retirement") {
        return fail("Only a retirement request can be approved. Close a missing document ticket instead.", 400);
      }
      updateDb((next) => {
        const ticket = next.tickets.find((item) => item.id === found.id);
        if (!ticket) return;
        ticket.status = "done";
        if (ticket.kind === "retirement" && ticket.documentId && body.data.action === "approve") {
          // Retire removes it from search and keeps it listed for the audit trail (TC11). Only Delete permanently deletes.
          const doc = next.documents.find((item) => item.id === ticket.documentId);
          if (doc) {
            doc.status = "superseded";
            doc.supersededBy = undefined;
          }
        }
        addAudit(next, {
          actor: session.name,
          action: body.data.action === "approve" ? "retire" : body.data.action,
          detail:
            body.data.action === "approve"
              ? `Approved the ticket "${ticket.title}".`
              : body.data.action === "close"
                ? `Closed the ticket "${ticket.title}".`
                : `Dismissed the ticket "${ticket.title}".`,
          institutionId: ticket.institutionId,
        });
      });
      return json({ ok: true });
    }
  }

  if (method === "GET" && parts[0] === "admin" && parts[1] === "home") {
    const denied = deny(session, ["institution_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    const days = Number(new URL(request.url).searchParams.get("days") ?? 7);
    if (!homeRanges.includes(days as HomeRange)) return fail("Choose 7, 30, or 90 days.", 400);
    return json(buildAdminHome(db, school ?? "", days as HomeRange, new Date()));
  }

  if (method === "GET" && parts[0] === "counts") {
    const denied = deny(session, ["institution_admin", "super_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    if (session.role === "super_admin") return json({ accounts: unassignedCount(db) });
    return json(adminCounts(db, userOf(db, session)?.institutionId ?? ""));
  }

  if (parts[0] === "audit" && method === "GET") {
    const denied = deny(session, ["institution_admin", "super_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    const q = new URL(request.url).searchParams.get("q")?.toLowerCase() ?? "";
    const institution = new URL(request.url).searchParams.get("institution") ?? "";
    const events = db.audit.filter((event) => {
      if (session.role === "institution_admin" && event.institutionId !== (userOf(db, session)?.institutionId ?? "")) {
        return false;
      }
      if (institution && event.institutionId !== institution) return false;
      if (!q) return true;
      return `${event.actor} ${event.action} ${event.detail}`.toLowerCase().includes(q);
    });
    return json({ events });
  }

  if (parts[0] === "boards") {
    const denied = deny(session, ["faculty"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    if (method === "GET" && !parts[1]) {
      return json({ boards: db.boards.filter((board) => board.ownerId === session.userId) });
    }
    if (method === "GET" && parts[1]) {
      const board = db.boards.find((item) => item.id === parts[1] && item.ownerId === session.userId);
      if (!board) return fail("Board not found.", 404);
      return json({ board, documents: visibleDocs(db, session).map(withoutPages) });
    }
    if (method === "POST" && !parts[1]) {
      const body = newBoardSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Add a prompt.", 400);
      const { prompt = "", templateId, attached } = body.data;
      const template = templateId ? templates[templateId] : undefined;
      // A title of spaces would make every later save a 400, so a blank one becomes the default.
      const title = body.data.title?.trim() || (template?.name ?? DEFAULT_BOARD_TITLE);
      const id = nid("board");
      updateDb((next) => {
        const shapes = templateId ? buildTemplate(templateId, () => nid("shape")) : [slideFrame({ id: nid("shape"), x: 96, y: 96, text: title, fontSize: 28, fontWeight: 600 })];
        const note = (text: string): AgentEntry => ({ id: nid("log"), kind: "note", text });
        const step = (label: string): AgentEntry => ({ id: nid("log"), kind: "step", label, state: "done" });
        const log: AgentEntry[] = template
          ? [step(`Opened the ${template.name} template`), note(TEMPLATE_NOTE)]
          : [
              { id: nid("log"), kind: "user", text: prompt, at: new Date().toISOString() },
              step("Load sample frames"),
              step(draftedLabel(frameCount(shapes))),
              note(REVIEW_NOTE),
              ...(attached ? [note(NO_FILE_NOTE)] : []),
            ];
        const board: Board = {
          id,
          title,
          ownerId: session.userId,
          institutionId: school ?? "",
          mode: template?.mode ?? "freeform",
          prompt,
          ...(templateId ? { templateId } : {}),
          updatedAt: new Date().toISOString(),
          log,
          shapes,
        };
        board.saved = contentOf(board);
        next.boards.unshift(board);
      });
      return json({ boardId: id });
    }
    if (method === "PUT" && parts[1]) {
      const body = boardSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Could not save the board.", 400);
      let missing = false;
      let saved: BoardContent | undefined;
      updateDb((next) => {
        const board = next.boards.find((item) => item.id === parts[1] && item.ownerId === session.userId);
        if (!board) {
          missing = true;
          return;
        }
        // Discard needs a target, so the first plain write keeps what the board held before it.
        if (!body.data.checkpoint && !board.saved) board.saved = contentOf(board);
        if (body.data.title) board.title = body.data.title;
        if (body.data.mode) board.mode = body.data.mode;
        if (body.data.shapes) board.shapes = body.data.shapes;
        if (body.data.log) board.log = body.data.log as Board["log"];
        if (body.data.checkpoint) board.saved = contentOf(board);
        board.updatedAt = new Date().toISOString();
        saved = board.saved;
      });
      if (missing) return fail("Board not found.", 404);
      // The client mirrors the saved version it did not write itself (the seeded one) into its cache.
      return json({ ok: true, saved });
    }
  }

  if (parts[0] === "forms") {
    const denied = deny(session, ["faculty"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    if (method === "GET" && !parts[1]) return json({ forms: db.forms.filter((form) => form.ownerId === session.userId) });
    if (method === "GET" && parts[1]) {
      const form = db.forms.find((item) => item.id === parts[1] && item.ownerId === session.userId);
      if (!form) return fail("Form not found.", 404);
      // The signed-in account's own name and department, so the screen can fill empty fields.
      const account = userOf(db, session);
      return json({ form, profile: { name: account?.name ?? "", department: account?.department ?? "" } });
    }
    if (method === "PUT" && parts[1]) {
      const body = z
        .object({
          fields: z.array(
            z.object({
              id: z.string(),
              label: z.string(),
              kind: z.enum(["text", "date", "yesno", "long"]),
              required: z.boolean(),
              value: z.string(),
            }),
          ),
          signature: z.string().nullable(),
        })
        .safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Could not save the form.", 400);
      const savedAt = new Date().toISOString();
      updateDb((next) => {
        const form = next.forms.find((item) => item.id === parts[1] && item.ownerId === session.userId);
        if (!form) return;
        form.fields = body.data.fields;
        form.signature = body.data.signature;
        form.updatedAt = savedAt;
      });
      return json({ ok: true, savedAt });
    }
  }

  if (parts[0] === "eval") {
    const denied = deny(session, ["institution_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    if (method === "GET" && parts[1] === "export") {
      const header = "taskId,pair,arm,outcome,score,ms,notes,participantId";
      const lines = db.evalAttempts.map((attempt) => {
        const task = db.evalTasks.find((item) => item.id === attempt.taskId);
        const notes = `"${attempt.notes.replaceAll('"', "'")}"`;
        return [attempt.taskId, task?.pair ?? "", task?.arm ?? "", attempt.outcome, attempt.score ?? "", attempt.ms ?? "", notes, attempt.participantId].join(",");
      });
      return new NextResponse([header, ...lines].join("\n"), {
        headers: { "content-type": "text/csv; charset=utf-8" },
      });
    }
    if (method === "GET") return json({ tasks: db.evalTasks, attempts: db.evalAttempts });
    if (method === "PUT") {
      const body = z
        .object({
          participantId: z.string(),
          attempts: z.array(
            z.object({
              taskId: z.string(),
              outcome: z.enum(["success", "skip", "timeout", "pending"]),
              score: z.number().nullable(),
              ms: z.number().nullable(),
              notes: z.string(),
              participantId: z.string(),
            }),
          ),
        })
        .safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Could not save the eval log.", 400);
      updateDb((next) => {
        next.evalAttempts = body.data.attempts.map((attempt) => ({
          ...attempt,
          participantId: body.data.participantId,
          score: attempt.outcome === "skip" || attempt.outcome === "timeout" ? null : attempt.score,
          ms: attempt.outcome === "skip" || attempt.outcome === "timeout" ? null : attempt.ms,
        }));
      });
      return json({ ok: true });
    }
  }

  if (method === "GET" && parts[0] === "institutions") {
    const denied = deny(session, ["super_admin"]);
    if (denied) return denied;
    const now = new Date();
    if (!parts[1]) return json({ institutions: buildSchoolRows(db, now), now: now.toISOString() });
    const days = Number(new URL(request.url).searchParams.get("days") ?? "7");
    if (![7, 30, 90].includes(days)) return fail("Choose 7, 30 or 90 days.", 400);
    const school = buildSchoolRows(db, now).find((row) => row.id === parts[1]);
    if (!school) return fail("School not found.", 404);
    return json({ school, home: buildAdminHome(db, school.id, days as HomeRange, now) });
  }

  if (parts[0] === "health") {
    if (method === "GET") {
      const denied = deny(session, ["faculty", "institution_admin", "super_admin"]);
      if (denied) return denied;
      return json({ health: healthNow(db.healthChecks), history: healthView(db.healthChecks, new Date()) });
    }
    if (method === "PUT") {
      // Marking the model down changes every school's chat, so only the super admin can do it; the faculty
      // demo path (the degraded-banner test) stays available outside production.
      const denied = deny(session, process.env.NODE_ENV === "production" ? ["super_admin"] : ["faculty", "super_admin"]);
      if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
      const body = healthSchema.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Check the service status.", 400);
      updateDb((next) => {
        const at = new Date().toISOString();
        const note = (service: string, state: string) => (state === "down" ? `Demo toggle: ${service} marked down.` : undefined);
        if (body.data.model) recordCheck(next, { at, service: "model", state: body.data.model, note: note("the model", body.data.model), source: "demo" });
        if (session.role === "super_admin") {
          if (body.data.ocr) recordCheck(next, { at, service: "ocr", state: body.data.ocr, note: note("OCR", body.data.ocr), source: "demo" });
          if (body.data.index) recordCheck(next, { at, service: "index", state: body.data.index, note: note("the index", body.data.index), source: "demo" });
        }
      });
      return json({ health: healthNow(loadDb().healthChecks), history: healthView(loadDb().healthChecks, new Date()) });
    }
  }

  if (parts[0] === "accounts") {
    const denied = deny(session, ["super_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    if (method === "GET") {
      return json({
        accounts: db.users.filter((user) => user.status === "pending" && user.role !== "super_admin").map(publicAccount),
        schools: db.institutions.map(({ id, name }) => ({ id, name })),
      });
    }
    if (method === "POST" && (parts[2] === "approve" || parts[2] === "decline" || parts[2] === "move")) {
      // D8: the super admin can decide any school's sign-up, and is the only one who can see a sign-up with no school.
      const body = z
        .object({
          institutionId: z.string().optional(),
          role: z.enum(["faculty", "institution_admin"]).optional(),
          reason: z.string().max(300).optional(),
        })
        .safeParse(await request.json().catch(() => ({})));
      if (!body.success) return fail("Check the decision.", 400);
      let outcome: ReturnType<typeof decideSignup> | undefined;
      updateDb((next) => {
        const person = next.users.find((item) => item.id === parts[1]);
        const role = body.data.role ?? (person?.role === "institution_admin" ? "institution_admin" : "faculty");
        outcome = decideSignup(
          next,
          session.name,
          parts[1],
          parts[2] === "decline"
            ? { kind: "decline", reason: body.data.reason }
            : { kind: parts[2] as "approve" | "move", role, institutionId: body.data.institutionId ?? "" },
        );
      });
      if (outcome && "error" in outcome) return fail(outcome.error, outcome.status);
      return json({ ok: true });
    }
  }

  if (method === "GET" && parts[0] === "overview") {
    const denied = deny(session, ["super_admin"]);
    if (denied) return denied;
    return json(buildSuperOverview(db, new Date()));
  }

  if (method === "POST" && parts[0] === "settings" && parts[1] === "password") {
    const denied = deny(session, ["faculty", "institution_admin", "super_admin"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    const body = passwordSchema.safeParse(await request.json().catch(() => ({})));
    if (!body.success) return fail(body.error.issues[0]?.message ?? "Check the password.", 400);
    let ok = false;
    updateDb((next) => {
      const account = next.users.find((user) => user.id === session.userId);
      if (!account || account.password !== body.data.current) return;
      account.password = body.data.next;
      ok = true;
    });
    if (!ok) return fail("The current password is wrong.", 400);
    return json({ ok: true });
  }

  if (method === "POST" && parts[0] === "activity" && parts[1] === "open") {
    const denied = deny(session, ["faculty"]);
    if (denied) return denied;
    if (!session) return fail("Sign in again.", 401);
    const body = z
      .object({ title: z.string().min(1), docId: z.string().optional(), page: z.number().int().positive().optional() })
      .safeParse(await request.json().catch(() => ({})));
    if (!body.success) return fail("Missing title.", 400);
    const page = body.data.page ?? 1;
    if (body.data.docId && !visibleDocs(db, session).some((item) => item.id === body.data.docId)) return fail("Document not found.", 404);
    updateDb((next) => {
      addAudit(next, {
        actor: session.name,
        action: "source_opened",
        actorId: session.userId,
        detail: `Opened ${body.data.title}, page ${page}.`,
        institutionId: school ?? "",
        meta: { kind: "source_opened", title: body.data.title, page, documentId: body.data.docId },
      });
    });
    return json({ ok: true });
  }

  return fail("Not found.", 404);
}
