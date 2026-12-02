import type { BadgeTone } from "@/components/ui/badge";
import type { AuditAction, FeedbackReason } from "@/lib/domain";

/** One label and badge tone per audit action, so rows never show a raw slug. */
export const auditActions: Record<AuditAction, { label: string; tone: BadgeTone }> = {
  login: { label: "Signed in", tone: "neutral" },
  register: { label: "Signed up", tone: "info" },
  ask: { label: "Question asked", tone: "neutral" },
  source_opened: { label: "Source opened", tone: "neutral" },
  ticket: { label: "Ticket opened", tone: "info" },
  upload: { label: "Uploaded", tone: "neutral" },
  approve: { label: "Approved", tone: "success" },
  reject: { label: "Rejected", tone: "danger" },
  needs_transcription: { label: "Needs transcription", tone: "warning" },
  undo_review: { label: "Review undone", tone: "neutral" },
  invite: { label: "Invited", tone: "info" },
  enable: { label: "Turned on", tone: "success" },
  disable: { label: "Turned off", tone: "danger" },
  approve_account: { label: "Sign-up approved", tone: "success" },
  decline_account: { label: "Sign-up declined", tone: "danger" },
  move_account: { label: "Sign-up moved", tone: "info" },
  retire: { label: "Retired", tone: "warning" },
  dismiss: { label: "Dismissed", tone: "neutral" },
  close: { label: "Closed", tone: "neutral" },
  visibility: { label: "Visibility changed", tone: "neutral" },
  remove_from_search: { label: "Removed from search", tone: "warning" },
  restore_to_search: { label: "Restored to search", tone: "success" },
  supersede: { label: "Superseded", tone: "warning" },
  document_deleted: { label: "Deleted permanently", tone: "danger" },
};

export function actionLabel(action: string) {
  return auditActions[action as AuditAction]?.label ?? action.replaceAll("_", " ");
}

export const feedbackReasons: Record<FeedbackReason, string> = {
  wrong: "Wrong answer",
  not_in_documents: "Not in the documents",
  outdated: "Outdated",
  other: "Other",
};
