import type { Role } from "@/lib/domain";

/** Which /api/harness/counts number a nav row shows as a badge (plan §5.1, D17). */
export type NavBadge = "queue" | "people" | "tickets" | "accounts";

export type NavItem = {
  href: string;
  label: string;
  badge?: NavBadge;
};

const rules: { prefix: string; roles: Role[] }[] = [
  { prefix: "/chat", roles: ["faculty"] },
  { prefix: "/library", roles: ["faculty"] },
  { prefix: "/space", roles: ["faculty"] },
  { prefix: "/forms", roles: ["faculty"] },
  { prefix: "/eval", roles: ["institution_admin"] },
  { prefix: "/admin", roles: ["institution_admin"] },
  { prefix: "/super-admin", roles: ["super_admin"] },
  { prefix: "/settings", roles: ["faculty", "institution_admin", "super_admin"] },
];

export const navigation: Record<Role, NavItem[]> = {
  faculty: [
    { href: "/chat", label: "Chat" },
    { href: "/library", label: "Library" },
    { href: "/space", label: "Space" },
    { href: "/forms", label: "Forms" },
  ],
  institution_admin: [
    { href: "/admin", label: "Home" },
    { href: "/admin/queue", label: "OCR review", badge: "queue" },
    { href: "/admin/documents", label: "Documents" },
    { href: "/admin/people", label: "People", badge: "people" },
    { href: "/admin/tickets", label: "Tickets", badge: "tickets" },
    { href: "/admin/audit", label: "Audit" },
    { href: "/eval", label: "Eval" },
  ],
  super_admin: [
    { href: "/super-admin", label: "Overview" },
    { href: "/super-admin/accounts", label: "Accounts", badge: "accounts" },
    { href: "/super-admin/institutions", label: "Institutions" },
    { href: "/super-admin/audit", label: "Audit" },
    { href: "/super-admin/health", label: "Health" },
  ],
};

export function ruleFor(pathname: string) {
  return rules.find((rule) => pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`));
}

export function canVisit(role: Role, pathname: string) {
  const rule = ruleFor(pathname);
  if (!rule) return true;
  return rule.roles.includes(role);
}

export function homeFor(role: Role) {
  if (role === "institution_admin") return "/admin";
  if (role === "super_admin") return "/super-admin";
  return "/chat";
}
