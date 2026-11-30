"use client";

import { useEffect, useRef } from "react";
import { Shell } from "@/components/shell";
import { actionLabel } from "@/lib/audit";
import type { AuditEvent, LibraryDocument, QueueItem } from "@/lib/domain";
import { bandOf } from "@/lib/queue";

export function Frame({ children }: { children: React.ReactNode }) {
  return (
    <Shell>
      {/* Restrained first-mount row entrance for admin lists. Scoped here (not globals.css,
          which another agent owns) and skipped entirely under prefers-reduced-motion. */}
      <style>{`
        @keyframes harness-row-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
        .harness-row-in { animation: harness-row-in 160ms ease-out both; }
        @media (prefers-reduced-motion: reduce) { .harness-row-in { animation: none; } }
      `}</style>
      {children}
    </Shell>
  );
}

/** Tracks which ids have already been rendered once, so refetches/polling don't replay the entrance. */
export function useRowEntrance<T extends string>(ids: T[]) {
  const seen = useRef<Set<T>>(new Set());
  const isFirstSeen = (id: T) => !seen.current.has(id);
  useEffect(() => {
    ids.forEach((id) => seen.current.add(id));
  }, [ids]);
  return isFirstSeen;
}

export const field = "mt-1.5 h-10 w-full rounded-lg border border-line bg-root px-3 text-14";
export const labelClass = "block text-13 font-medium text-secondary";
export const quietButton = "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-13 text-secondary hover:bg-soft hover:text-ink disabled:opacity-60";

export const schoolName: Record<string, string> = {
  "inst-sample": "Sample Academy",
  "inst-north": "North Demo School",
};

const roleLabels: Record<string, string> = {
  faculty: "Faculty",
  institution_admin: "Institution admin",
  super_admin: "Super admin",
};

export function roleLabel(role: string) {
  return roleLabels[role] ?? role;
}

export function withRoleLabels(text: string) {
  return text.replace(/\b(institution_admin|super_admin|faculty)\b/g, (slug) => roleLabel(slug).toLowerCase());
}

const scopeLabels: Record<string, string> = { institution: "Institution", department: "Department", personal: "Personal", private: "Private" };

export function plainLabel(value: string) {
  return scopeLabels[value] ?? value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");
}

export const samplePages: Record<string, string> = {
  "queue-worksheet": "/samples/queue-worksheet.svg",
  "queue-share": "/samples/queue-share.svg",
};

export function needsPerson(item: QueueItem) {
  return bandOf(item) === "person";
}

export function queueStatus(item: QueueItem) {
  if (item.status === "approved") return "Approved";
  if (item.status === "rejected") return "Rejected";
  if (needsPerson(item)) return "Needs a person";
  return "Needs review";
}

export function documentStatus(status: LibraryDocument["status"]) {
  if (status === "approved") return "Approved";
  if (status === "pending") return "Waiting";
  if (status === "rejected") return "Rejected";
  if (status === "superseded") return "Removed from search";
  return status;
}

export function AuditLine({ event, school }: { event: AuditEvent; school?: string }) {
  const when = new Date(event.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <li className="px-4 py-3.5 text-14 leading-6 text-secondary">
      <span className="font-medium text-ink">{event.actor}</span> · {actionLabel(event.action)} · {withRoleLabels(event.detail)}
      <p className="mt-1 text-12 text-muted">{school ? `${school} · ${when}` : when}</p>
    </li>
  );
}
