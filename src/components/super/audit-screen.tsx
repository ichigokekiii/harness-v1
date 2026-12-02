"use client";

import { AuditScreen } from "@/components/admin/audit-screen";

export function SuperAuditScreen({ initial }: { initial?: { action?: string; q?: string; show?: string; school?: string } }) {
  return <AuditScreen scope="super" initial={initial} />;
}
