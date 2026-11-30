"use client";

import { Shell } from "@/components/shell";
import { actionLabel } from "@/lib/audit";
import type { AuditEvent } from "@/lib/domain";

/** Every admin screen sits in today's shell. */
export function Frame({ children }: { children: React.ReactNode }) {
  return <Shell>{children}</Shell>;
}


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

export function AuditLine({ event, school }: { event: AuditEvent; school?: string }) {
  const when = new Date(event.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <li className="px-4 py-3.5 text-14 leading-6 text-secondary">
      <span className="font-medium text-ink">{event.actor}</span> · {actionLabel(event.action)} · {withRoleLabels(event.detail)}
      <p className="mt-1 text-12 text-muted">{school ? `${school} · ${when}` : when}</p>
    </li>
  );
}
