export const roles = ["faculty", "institution_admin", "super_admin"] as const;

export type Role = (typeof roles)[number];

export const roleLabels: Record<Role, string> = {
  faculty: "Teacher",
  institution_admin: "Institution admin",
  super_admin: "Super admin",
};

export function roleLabel(role: Role | string | undefined) {
  return role && role in roleLabels ? roleLabels[role as Role] : "Member";
}

/** Lowercase role words for running text, such as audit rows. */
export function roleWords(role: Role | string | undefined) {
  if (role === "faculty") return "faculty";
  if (role === "institution_admin") return "institution admin";
  if (role === "super_admin") return "super admin";
  return "member";
}

export type Provider = "credentials" | "google" | "google-mock";

export type Session = {
  userId: string;
  role: Role;
  name: string;
  username: string;
  provider: Provider;
  apiToken?: string;
  exp: number;
};

export type Account = {
  id: string;
  username: string;
  password: string;
  name: string;
  email: string;
  role: Role;
  department: string;
  /** null only for a sign-up no school has claimed yet, and for the super admin. */
  institutionId: string | null;
  status: "active" | "disabled" | "pending" | "declined";
  /** When a pending sign-up asked to join. */
  requestedAt?: string;
  /** The last time this person signed in. Set at sign-in. */
  lastSignInAt?: string;
  /** One-time hints this person has closed (`dismissKeys`). Absent until the first one. */
  dismissed?: string[];
};

export const dismissKeys = ["chat-tips"] as const;
export type DismissKey = (typeof dismissKeys)[number];

export type PublicAccount = Omit<Account, "password">;

export type CitationStatus = "current" | "superseded" | "conflict";

export type Citation = {
  id: string;
  docId: string;
  title: string;
  page: number;
  snippet: string;
  highlightTop: number;
  highlightHeight: number;
  status: CitationStatus;
  note?: string;
};

export type AnswerKind = "grounded" | "decline" | "search" | "conflict" | "superseded" | "out_of_scope";

export type MessageStatus = "streaming" | "done" | "stopped" | "error";

/** An earlier body of the same answer, kept when the teacher regenerates it. */
export type AnswerVersion = {
  content: string;
  kind: AnswerKind;
  citations: Citation[];
  status: MessageStatus;
  createdAt: string;
};

/** `content` is markdown. A citation is `⟦n⟧` (1-based into `citations`) placed after the sentence it supports. */
export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  kind?: AnswerKind;
  citations?: Citation[];
  source?: "sample" | "live";
  /** Absent means "done". */
  status?: MessageStatus;
  feedback?: "up" | "down";
  reason?: FeedbackReason;
  earlier?: AnswerVersion[];
  followUps?: string[];
};

export type Thread = {
  id: string;
  title: string;
  ownerId: string;
  institutionId: string;
  updatedAt: string;
  messages: ChatMessage[];
  /** Fixture threads reachable by link but left out of the chat list and the command palette. */
  unlisted?: boolean;
  /** Pinned chats sit first in the chat list, whatever their date. */
  pinned?: boolean;
  /** Set when the chat is deleted. The chat is hidden at once and can be restored for a few minutes. */
  deletedAt?: string;
  /** The canned sample chat this chat answers from (its id). A copy is found by this, never by its title, which the owner can change. */
  cannedId?: string;
  /** The person renamed the chat, so a changed first question no longer retitles it. */
  titleEdited?: boolean;
};

export type DocScope = "institution" | "personal";
export type DocStatus = "approved" | "pending" | "rejected" | "superseded";
export type DocKind = "pdf" | "image" | "docx" | "policy";

export type LibraryDocument = {
  id: string;
  title: string;
  scope: DocScope;
  ownerId: string;
  institutionId: string;
  department: string;
  subject: string;
  grade: string;
  kind: DocKind;
  visibility: "department" | "institution" | "private" | "rejected";
  status: DocStatus;
  retrieval: boolean;
  version: number;
  pageCount: number;
  updatedAt: string;
  shareStatus?: "pending" | "approved" | "rejected";
  approvedAt?: string;
  /** The document that replaced this one, when status is "superseded" by a newer version. */
  supersededBy?: string;
  /** Sample text of each page, in order. One entry per page of `pageCount`. Only `GET library/:id` carries it. */
  pages?: string[];
  /** The start of page 1, capped, for the card sheet. Lists carry this instead of `pages`. */
  firstPage?: string;
  versions: { version: number; updatedAt: string; note: string }[];
};

export type QueueStatus = "needs_review" | "approved" | "rejected" | "needs_transcription" | "auto_indexed";

/** How the page reached Tabi (Fig 25 "Input type"). null means the reader could not tell. */
export type InputType = "scan" | "photo" | "digital";

export type RejectReason = "unreadable" | "wrong_document" | "duplicate" | "personal_data" | "other";

/** PR 4: a page whose text reads like an instruction to the model. `line` is the matched text. */
export type QueueFlag = { kind: "possible_injection"; line: string };

export type QueueItem = {
  id: string;
  documentId?: string;
  title: string;
  page: number;
  pageCount: number;
  confidence: number;
  handwritten: boolean;
  status: QueueStatus;
  flags: QueueFlag[];
  /** Words the reader scored under 80%, underlined in the review text. */
  lowWords: string[];
  decidedAt?: string;
  rejectReason?: RejectReason;
  /** The page and its document as they were before the last decision, so Undo restores both. */
  before?: { item: Omit<QueueItem, "before">; document: LibraryDocument | null; createdDocumentId?: string };
  source: "upload" | "faculty_share" | "faculty_upload";
  uploadedBy: string;
  institutionId: string;
  scanLines: string[];
  ocrText: string;
  metadata: {
    subject: string;
    grade: string;
    type: string;
    department: string;
    visibility: "department" | "institution";
    inputType: InputType | null;
  };
  createdAt: string;
};

export type TicketKind = "missing_document" | "retirement";
export type TicketStatus = "open" | "done";

export type Ticket = {
  id: string;
  kind: TicketKind;
  status: TicketStatus;
  title: string;
  detail: string;
  documentId?: string;
  /** Missing-document tickets: the unanswered topic and the question that raised it. */
  topic?: string;
  question?: string;
  openedBy: string;
  institutionId: string;
  createdAt: string;
};

export type AuditAction =
  | "login"
  | "register"
  | "ask"
  | "source_opened"
  | "ticket"
  | "upload"
  | "approve"
  | "reject"
  | "needs_transcription"
  | "undo_review"
  | "invite"
  | "enable"
  | "disable"
  | "approve_account"
  | "decline_account"
  | "move_account"
  | "retire"
  | "dismiss"
  | "close"
  | "visibility"
  | "remove_from_search"
  | "restore_to_search"
  | "supersede"
  | "document_deleted";

export type FeedbackReason = "wrong" | "not_in_documents" | "outdated" | "other";

/** Usage facts carried on audit rows, so every dashboard count is computed from one log (PR 5). */
export type AuditMeta =
  | { kind: "question"; topic: string; answered: boolean; documentIds: string[]; messageId?: string; outOfScope?: true; rating?: "up" | "down"; reason?: FeedbackReason }
  | { kind: "source_opened"; title: string; page: number; documentId?: string };

export type AuditEvent = {
  id: string;
  at: string;
  actor: string;
  action: AuditAction;
  detail: string;
  /** null for platform rows, such as a sign-up no school has claimed. */
  institutionId: string | null;
  /** Who did it, on question and source rows, so "active teachers" can count people. */
  actorId?: string;
  meta?: AuditMeta;
};

export type Align = "left" | "center" | "right";
export type Tool = "select" | "frame" | "rect" | "ellipse" | "text" | "draw" | "comment" | "hand";
export type ShapeKind = "frame" | "rect" | "ellipse" | "text" | "draw" | "comment" | "group";

/** The library page a shape's words are linked to. */
export type Cite = { docId: string; title: string; page: number };

export type Shape = {
  id: string;
  parentId?: string;
  kind: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  fill: string;
  color: string;
  fontSize: number;
  fontWeight: 400 | 600 | 700;
  align: Align;
  opacity: number;
  radius: number;
  stroke: string;
  points?: { x: number; y: number }[];
  slide: boolean;
  image?: string;
  /** Degrees clockwise around the center; missing means 0. */
  rotation?: number;
  /** A locked shape, and everything inside it, cannot be selected or changed on the canvas. */
  locked?: boolean;
  /** A hidden shape, and everything inside it, is not drawn, selected or exported. */
  hidden?: boolean;
  /** The agent drafted it. Deleted when it no longer applies, never stored false or null. */
  generated?: true;
  /** Deleted when it no longer applies, never stored null. */
  cite?: Cite;
};

/** One line under a log step: plain text, or a way to a shape on this board (`shapeId`) or to a page of the app (`href`). */
export type StepItem = { text: string; href?: string; shapeId?: string };

export type AgentEntry =
  | { id: string; kind: "user"; text: string; at: string }
  | { id: string; kind: "step"; label: string; state: "done" | "active"; items?: readonly StepItem[] }
  | { id: string; kind: "note"; text: string };

export const templateIds = ["lesson-45", "syllabus", "exit-ticket", "deck-16x9", "blank"] as const;
export type TemplateId = (typeof templateIds)[number];

export type Board = {
  id: string;
  title: string;
  ownerId: string;
  institutionId: string;
  mode: "freeform" | "slides";
  prompt: string;
  shapes: Shape[];
  log: AgentEntry[];
  updatedAt: string;
  /** The template the board was opened from. Absent on any other board. */
  templateId?: TemplateId;
  /** The last explicit save. Absent on a board nobody has saved or edited yet. */
  saved?: BoardContent;
};

/** What the editor edits, saves and undoes. Everything else on a `Board` is identity. */
export type BoardContent = Pick<Board, "title" | "mode" | "shapes" | "log">;

export type FormField = {
  id: string;
  label: string;
  kind: "text" | "date" | "yesno" | "long";
  required: boolean;
  value: string;
};

export type FormDraft = {
  id: string;
  title: string;
  sourceLabel: string;
  sourceFile?: string;
  sourcePreview?: string;
  ownerId: string;
  fields: FormField[];
  signature: string | null;
  updatedAt: string;
};

export type EvalArm = "baseline" | "harness";
export type EvalOutcome = "success" | "skip" | "timeout" | "pending";

export type EvalTask = {
  id: string;
  pair: number;
  arm: EvalArm;
  title: string;
  prompt: string;
};

export type EvalAttempt = {
  taskId: string;
  outcome: EvalOutcome;
  score: number | null;
  ms: number | null;
  notes: string;
  participantId: string;
};

export type Institution = {
  id: string;
  name: string;
  city: string;
  /** Sign-ups with this email domain join this school. */
  emailDomain: string;
};

export type ServiceState = "up" | "down";

export type Health = {
  model: ServiceState;
  ocr: ServiceState;
  index: ServiceState;
};

export type Service = "model" | "ocr" | "index";

/** One check of one service. "Now" is the latest check, and the history is the rest. */
export type HealthCheck = { at: string; service: Service; state: ServiceState; note?: string; source: "simulated" | "demo" | "live" };

export type DB = {
  seedVersion?: number;
  users: Account[];
  threads: Thread[];
  /** The answer each seeded canned chat gave, frozen at seed time (by thread id). Its owner can edit or delete the chat; this does not change. */
  cannedAnswers: Record<string, ChatMessage>;
  documents: LibraryDocument[];
  queue: QueueItem[];
  tickets: Ticket[];
  audit: AuditEvent[];
  boards: Board[];
  forms: FormDraft[];
  evalTasks: EvalTask[];
  evalAttempts: EvalAttempt[];
  institutions: Institution[];
  healthChecks: HealthCheck[];
};

export function publicAccount(account: Account): PublicAccount {
  return {
    id: account.id,
    username: account.username,
    name: account.name,
    email: account.email,
    role: account.role,
    department: account.department,
    institutionId: account.institutionId,
    status: account.status,
    requestedAt: account.requestedAt,
    lastSignInAt: account.lastSignInAt,
  };
}
