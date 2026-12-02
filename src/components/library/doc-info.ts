import type { BadgeTone } from "@/components/ui";
import { shortDate } from "@/lib/dates";
import type { LibraryDocument } from "@/lib/domain";

export const kindLabels: Record<LibraryDocument["kind"], string> = {
  pdf: "PDF",
  image: "Image",
  docx: "DOCX",
  policy: "Policy",
};

export function pages(count: number) {
  return `${count} ${count === 1 ? "page" : "pages"}`;
}

type DocBadge = { label: string; tone: BadgeTone };

/** The status words on a card. A superseded document gets its own link badge, so it is not listed here. */
export function badgesOf(doc: LibraryDocument): DocBadge[] {
  const out: DocBadge[] = [];
  if (doc.status === "approved" && doc.approvedAt) out.push({ label: `Approved ${shortDate(doc.approvedAt)}`, tone: "success" });
  if (doc.status === "pending") out.push({ label: "Pending review", tone: "warning" });
  if (doc.status === "rejected") out.push({ label: doc.scope === "personal" ? "Not approved" : "Removed from search", tone: "danger" });
  if (doc.scope === "personal") {
    // Share state only matters once the school has approved the upload.
    if (doc.shareStatus === "pending") out.push({ label: "Waiting for review", tone: "warning" });
    else if (doc.shareStatus === "approved") out.push({ label: "Shared", tone: "info" });
    else if (doc.shareStatus === "rejected") out.push({ label: "Share declined", tone: "danger" });
    else if (doc.status === "approved") out.push({ label: "Private", tone: "neutral" });
  }
  return out;
}
