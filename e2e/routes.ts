// The table of what gets audited. Plain data and type imports only, so a script outside the test runner can read it.
import type { Page } from "@playwright/test";
import type { Role } from "../src/lib/domain";

/** Login usernames. */
export type Account = "faculty" | "admin" | "superadmin";
/** `ready`: text inside #content or main that is there only once the page's data has arrived. A heading or a missing skeleton also fits a page still loading, or one that failed. */
export type PageDef = { name: string; pattern: string; path: string; as: "public" | Account; ready: readonly string[] };

export const pages = [
  { name: "login", pattern: "/login", path: "/login", as: "public", ready: ["Log in"] },
  { name: "register", pattern: "/register", path: "/register", as: "public", ready: ["Create account"] },
  { name: "chat", pattern: "/chat", path: "/chat", as: "faculty", ready: ["Lab hours memo A (sample)"] },
  { name: "chat-thread", pattern: "/chat/[threadId]", path: "/chat/thread-ecosystems", as: "faculty", ready: ["A food web shows how energy moves"] },
  { name: "library", pattern: "/library", path: "/library", as: "faculty", ready: ["Sample Lab Safety"] },
  { name: "library-doc", pattern: "/library/[docId]", path: "/library/doc-ecosystems", as: "faculty", ready: ["Energy in an ecosystem."] },
  { name: "space", pattern: "/space", path: "/space", as: "faculty", ready: ["A grade 7 writing lesson"] },
  { name: "space-board", pattern: "/space/[boardId]", path: "/space/board-ecosystems", as: "faculty", ready: ["Dialogue can show character"] },
  { name: "forms", pattern: "/forms", path: "/forms", as: "faculty", ready: ["Leave form (sample)"] },
  { name: "forms-detail", pattern: "/forms/[formId]", path: "/forms/form-leave", as: "faculty", ready: ["Employee name"] },
  { name: "settings", pattern: "/settings", path: "/settings", as: "faculty", ready: ["Demo Teacher"] },
  { name: "admin-home", pattern: "/admin", path: "/admin", as: "admin", ready: ["Waiting for review"] },
  { name: "admin-queue", pattern: "/admin/queue", path: "/admin/queue", as: "admin", ready: ["Grade 7 worksheet scan (sample)"] },
  { name: "admin-queue-item", pattern: "/admin/queue/[itemId]", path: "/admin/queue/queue-worksheet", as: "admin", ready: ["Uploaded by Demo Registrar", "1 of 12"] },
  { name: "admin-queue-memo", pattern: "/admin/queue/[itemId]", path: "/admin/queue/queue-memo", as: "admin", ready: ["Uploaded by Elena Demo", "2 of 12"] },
  { name: "admin-documents", pattern: "/admin/documents", path: "/admin/documents", as: "admin", ready: ["Sample Lab Safety"] },
  { name: "admin-people", pattern: "/admin/people", path: "/admin/people", as: "admin", ready: ["mira@sampleacademy.test"] },
  { name: "admin-tickets", pattern: "/admin/tickets", path: "/admin/tickets", as: "admin", ready: ["Retire attendance memo 2024"] },
  { name: "admin-audit", pattern: "/admin/audit", path: "/admin/audit", as: "admin", ready: ["Signed in as institution admin."] },
  { name: "eval", pattern: "/eval", path: "/eval", as: "admin", ready: ["Find the lab rule from the paper packet."] },
  { name: "admin-settings", pattern: "/settings", path: "/settings", as: "admin", ready: ["Demo Registrar"] },
  { name: "super-overview", pattern: "/super-admin", path: "/super-admin", as: "superadmin", ready: ["North Demo School + "] },
  { name: "super-accounts", pattern: "/super-admin/accounts", path: "/super-admin/accounts", as: "superadmin", ready: ["kai@example.test"] },
  { name: "super-institutions", pattern: "/super-admin/institutions", path: "/super-admin/institutions", as: "superadmin", ready: ["Demo Harbor"] },
  { name: "super-institution", pattern: "/super-admin/institutions/[id]", path: "/super-admin/institutions/inst-north", as: "superadmin", ready: ["Demo Harbor. Read only"] },
  { name: "super-audit", pattern: "/super-admin/audit", path: "/super-admin/audit", as: "superadmin", ready: ["Signed in as super admin."] },
  { name: "super-health", pattern: "/super-admin/health", path: "/super-admin/health", as: "superadmin", ready: ["Up for 23 of the last 24 hourly checks."] },
  { name: "super-settings", pattern: "/settings", path: "/settings", as: "superadmin", ready: ["Demo Operator"] },
] as const satisfies readonly PageDef[];

export type PageName = (typeof pages)[number]["name"];
export type StateDef = { name: string; on: PageName; width?: number; open: (page: Page) => Promise<void> };

export const states = [] as const satisfies readonly StateDef[];

/** Route patterns that have a page.tsx and are not audited, with why. */
export const exempt: Record<string, string> = {
  "/": "redirects by role",
  "/kit": "dev only, 404 in production",
  "/admin/activity": "redirects to /admin",
  "/wireframes": "to be deleted (user decision 2026-12-08)",
};

export const accountOf: Record<Role, Account> = { faculty: "faculty", institution_admin: "admin", super_admin: "superadmin" };
