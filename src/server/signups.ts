import type { Account, DB } from "@/lib/domain";
import { addAudit } from "@/server/db";

/** The school whose email domain matches, or null when no school claims it. */
export function schoolForEmail(db: DB, email: string): string | null {
  const domain = email.trim().toLowerCase().split("@")[1];
  if (!domain) return null;
  return db.institutions.find((school) => school.emailDomain.toLowerCase() === domain)?.id ?? null;
}

/** Pending sign-ups no school has claimed: the Accounts badge and the Overview tile. */
export function unassignedCount(db: DB): number {
  return db.users.filter((user) => user.status === "pending" && user.institutionId === null).length;
}

export type SignupRole = "faculty" | "institution_admin";

export type SignupDecision =
  | { kind: "approve"; role: SignupRole; institutionId: string }
  | { kind: "decline"; reason?: string }
  | { kind: "move"; role: SignupRole; institutionId: string };

export type DecisionResult = { ok: true; account: Account } | { error: string; status: 400 | 404 | 409 };

/**
 * The one place a sign-up is decided. A school admin's People screen and the super admin's Accounts screen
 * both call it, so the rules cannot differ. Call it inside updateDb: it changes `db`.
 */
export function decideSignup(db: DB, actor: string, accountId: string, decision: SignupDecision): DecisionResult {
  const account = db.users.find((user) => user.id === accountId && user.role !== "super_admin");
  if (!account) return { error: "Person not found.", status: 404 };
  if (account.status !== "pending") return { error: "That sign-up was already decided.", status: 409 };
  if (decision.kind !== "decline" && !db.institutions.some((school) => school.id === decision.institutionId)) {
    return { error: "Choose a school.", status: 400 };
  }
  if (decision.kind === "approve") {
    account.status = "active";
    account.role = decision.role;
    account.institutionId = decision.institutionId;
    addAudit(db, { actor, action: "approve_account", detail: `Approved ${account.name} as ${decision.role === "faculty" ? "faculty" : "institution admin"}.`, institutionId: decision.institutionId });
  } else if (decision.kind === "decline") {
    account.status = "declined";
    const reason = decision.reason?.trim();
    addAudit(db, { actor, action: "decline_account", detail: `Declined ${account.name}'s sign-up${reason ? `: ${reason}` : "."}`, institutionId: account.institutionId });
  } else {
    account.role = decision.role;
    account.institutionId = decision.institutionId;
    const school = db.institutions.find((item) => item.id === decision.institutionId);
    addAudit(db, { actor, action: "move_account", detail: `Moved ${account.name}'s sign-up to ${school?.name ?? "a school"}.`, institutionId: decision.institutionId });
  }
  return { ok: true, account };
}
