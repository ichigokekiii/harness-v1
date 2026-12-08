// The table of what gets audited. Plain data and type imports only, so a script outside the test runner can read it.
import type { Page } from "@playwright/test";
import type { Role } from "../src/lib/domain";

/** Login usernames. */
export type Account = "faculty" | "admin" | "superadmin";
export type PageDef = { name: string; pattern: string; path: string; as: "public" | Account };

export const pages = [
  { name: "login", pattern: "/login", path: "/login", as: "public" },
  { name: "register", pattern: "/register", path: "/register", as: "public" },
  { name: "chat", pattern: "/chat", path: "/chat", as: "faculty" },
  { name: "chat-thread", pattern: "/chat/[threadId]", path: "/chat/thread-ecosystems", as: "faculty" },
  { name: "library", pattern: "/library", path: "/library", as: "faculty" },
  { name: "library-doc", pattern: "/library/[docId]", path: "/library/doc-ecosystems", as: "faculty" },
  { name: "space", pattern: "/space", path: "/space", as: "faculty" },
  { name: "space-board", pattern: "/space/[boardId]", path: "/space/board-ecosystems", as: "faculty" },
  { name: "forms", pattern: "/forms", path: "/forms", as: "faculty" },
  { name: "forms-detail", pattern: "/forms/[formId]", path: "/forms/form-leave", as: "faculty" },
  { name: "settings", pattern: "/settings", path: "/settings", as: "faculty" },
  { name: "admin-home", pattern: "/admin", path: "/admin", as: "admin" },
  { name: "admin-queue", pattern: "/admin/queue", path: "/admin/queue", as: "admin" },
  { name: "admin-queue-item", pattern: "/admin/queue/[itemId]", path: "/admin/queue/queue-worksheet", as: "admin" },
  { name: "admin-queue-memo", pattern: "/admin/queue/[itemId]", path: "/admin/queue/queue-memo", as: "admin" },
  { name: "admin-documents", pattern: "/admin/documents", path: "/admin/documents", as: "admin" },
  { name: "admin-people", pattern: "/admin/people", path: "/admin/people", as: "admin" },
  { name: "admin-tickets", pattern: "/admin/tickets", path: "/admin/tickets", as: "admin" },
  { name: "admin-audit", pattern: "/admin/audit", path: "/admin/audit", as: "admin" },
  { name: "eval", pattern: "/eval", path: "/eval", as: "admin" },
  { name: "admin-settings", pattern: "/settings", path: "/settings", as: "admin" },
  { name: "super-overview", pattern: "/super-admin", path: "/super-admin", as: "superadmin" },
  { name: "super-accounts", pattern: "/super-admin/accounts", path: "/super-admin/accounts", as: "superadmin" },
  { name: "super-institutions", pattern: "/super-admin/institutions", path: "/super-admin/institutions", as: "superadmin" },
  { name: "super-institution", pattern: "/super-admin/institutions/[id]", path: "/super-admin/institutions/inst-north", as: "superadmin" },
  { name: "super-audit", pattern: "/super-admin/audit", path: "/super-admin/audit", as: "superadmin" },
  { name: "super-health", pattern: "/super-admin/health", path: "/super-admin/health", as: "superadmin" },
  { name: "super-settings", pattern: "/settings", path: "/settings", as: "superadmin" },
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
