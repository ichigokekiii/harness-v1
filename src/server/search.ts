import { roleLabel, type Account, type DB, type LibraryDocument, type Session, type Ticket } from "@/lib/domain";
import { schoolOf } from "@/server/db";

/** One result: what it says, the line under it, and the existing page it opens. */
export type SearchHit = { id: string; label: string; detail: string; href: string };
export type SearchResults = { documents: SearchHit[]; people: SearchHit[]; tickets: SearchHit[] };

const PER_GROUP = 5;

/**
 * The command palette's search of documents, people and tickets. Pure: give it the store.
 * Faculty: their school's approved pages and their own personal ones, never a pending or rejected page, no people, no tickets.
 * A school admin: their school's library, people and tickets. The super admin: every school's library and people, no tickets.
 * Nobody but the owner ever finds a personal page.
 */
export function searchAll(db: DB, session: Session, q: string): SearchResults {
  const none: SearchResults = { documents: [], people: [], tickets: [] };
  const needle = q.trim().toLowerCase();
  if (!needle) return none;
  const matching = <T>(rows: T[], words: (row: T) => string[], hit: (row: T) => SearchHit) =>
    rows
      .filter((row) => words(row).some((text) => text.toLowerCase().includes(needle)))
      .slice(0, PER_GROUP)
      .map(hit);
  const documents = (rows: LibraryDocument[], detail: (doc: LibraryDocument) => string, href: (doc: LibraryDocument) => string) =>
    matching(rows, (doc) => [doc.title, doc.subject], (doc) => ({ id: doc.id, label: doc.title, detail: detail(doc), href: href(doc) }));
  const people = (rows: Account[], detail: (user: Account) => string, href: (user: Account) => string) =>
    matching(rows, (user) => [user.name, user.email], (user) => ({ id: user.id, label: user.name, detail: detail(user), href: href(user) }));
  const tickets = (rows: Ticket[]) =>
    matching(rows, (ticket) => [ticket.title, ticket.detail], (ticket) => ({ id: ticket.id, label: ticket.title, detail: ticket.status === "open" ? "Open" : "Resolved", href: "/admin/tickets" }));
  const schoolName = (id: string | null) => db.institutions.find((item) => item.id === id)?.name ?? "No school";

  switch (session.role) {
    case "faculty": {
      const school = schoolOf(db, session);
      if (!school) return none;
      const readable = db.documents.filter((doc) =>
        doc.scope === "personal"
          ? doc.ownerId === session.userId && doc.status !== "pending" && doc.status !== "rejected"
          : doc.institutionId === school && doc.status === "approved",
      );
      return {
        ...none,
        documents: documents(readable, (doc) => `${doc.scope === "personal" ? "Personal" : "School library"} · ${doc.subject}`, (doc) => `/library/${doc.id}`),
      };
    }
    case "institution_admin": {
      const school = schoolOf(db, session);
      if (!school) return none;
      return {
        documents: documents(
          db.documents.filter((doc) => doc.scope === "institution" && doc.institutionId === school),
          (doc) => doc.subject,
          (doc) => `/admin/documents?doc=${doc.id}`,
        ),
        people: people(
          db.users.filter((user) => user.institutionId === school && user.role !== "super_admin"),
          (user) => `${roleLabel(user.role)} · ${user.email}`,
          // The tabs of the People page. A declined account is listed with the disabled ones.
          (user) => `/admin/people?tab=${user.status === "active" || user.status === "pending" ? user.status : "disabled"}`,
        ),
        tickets: tickets(db.tickets.filter((ticket) => ticket.institutionId === school)),
      };
    }
    case "super_admin":
      return {
        ...none,
        documents: documents(
          db.documents.filter((doc) => doc.scope === "institution"),
          (doc) => schoolName(doc.institutionId),
          (doc) => `/super-admin/institutions/${doc.institutionId}`,
        ),
        people: people(
          db.users.filter((user) => user.role !== "super_admin"),
          (user) => `${schoolName(user.institutionId)} · ${user.email}`,
          (user) => (user.status === "pending" || !user.institutionId ? "/super-admin/accounts" : `/super-admin/institutions/${user.institutionId}`),
        ),
      };
    default: {
      const unreachable: never = session.role;
      return unreachable;
    }
  }
}
