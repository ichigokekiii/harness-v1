"use client";

import { DownloadSimple } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { call } from "@/api/client";
import { Frame, schoolName, withRoleLabels } from "@/components/admin/frame";
import { countPerDay, Sparkline } from "@/components/charts";
import { Panel } from "@/components/shell";
import { Badge, Button, DataTable, inputClass, type Column } from "@/components/ui";
import { auditActions, actionLabel } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import type { AuditAction, AuditEvent } from "@/lib/domain";

/* Plan §5.5 Audit (FR-14): time, person, action, object, school; filters by action, person and range; CSV export. */

const ranges = [
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 90 days", days: 90 },
  { key: "all", label: "All time", days: 0 },
] as const;

const timeFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function AuditScreen({ scope, initial = {} }: { scope: "admin" | "super"; initial?: { action?: string; q?: string; show?: string; school?: string } }) {
  const query = useQuery({ queryKey: ["audit", scope], queryFn: () => call<{ events: AuditEvent[] }>("/api/harness/audit") });
  const [action, setAction] = useState(initial.action && initial.action in auditActions ? initial.action : "");
  const [person, setPerson] = useState("");
  const schools = useQuery({
    queryKey: ["institutions"],
    enabled: scope === "super",
    queryFn: () => call<{ institutions: { id: string; name: string }[] }>("/api/harness/institutions"),
  });
  const names: Record<string, string> = { ...schoolName, ...Object.fromEntries((schools.data?.institutions ?? []).map((row) => [row.id, row.name])) };
  const [school, setSchool] = useState(initial.school ?? "");
  const [range, setRange] = useState<(typeof ranges)[number]["key"]>(initial.show ? "7" : "all");
  const events = query.data?.events ?? [];
  const now = query.dataUpdatedAt;
  const days = ranges.find((item) => item.key === range)?.days ?? 0;
  const people = [...new Set(events.map((event) => event.actor))].sort();
  const actions = [...new Set(events.map((event) => event.action))].sort((a, b) => actionLabel(a).localeCompare(actionLabel(b)));
  const rows = events.filter(
    (event) => (!action || event.action === action) && (!person || event.actor === person) && (!school || event.institutionId === school) && (!days || now - Date.parse(event.at) <= days * 86_400_000),
  );
  const filters = [
    { label: "Unanswered", test: (event: AuditEvent) => event.meta?.kind === "question" && !event.meta.answered },
    { label: "Rated not helpful", test: (event: AuditEvent) => event.meta?.kind === "question" && event.meta.rating === "down" },
  ];

  const columns: Column<AuditEvent>[] = [
    { key: "at", header: "Time", sortValue: (event) => event.at, cell: (event) => <span className="whitespace-nowrap tabular-nums text-secondary">{timeFormat.format(new Date(event.at))}</span> },
    { key: "actor", header: "Person", sortValue: (event) => event.actor, cell: (event) => <span className="whitespace-nowrap font-medium">{event.actor}</span> },
    { key: "action", header: "Action", sortValue: (event) => actionLabel(event.action), cell: (event) => <Badge tone={auditActions[event.action as AuditAction]?.tone ?? "neutral"}>{actionLabel(event.action)}</Badge> },
    { key: "detail", header: "Object", cell: (event) => <span className="text-secondary">{withRoleLabels(event.detail)}</span> },
    ...(scope === "super" ? [{ key: "school", header: "School", cell: (event: AuditEvent) => <span className="whitespace-nowrap">{event.institutionId ? (names[event.institutionId] ?? event.institutionId) : "No school"}</span> }] : []),
  ];

  function exportCsv(list: AuditEvent[]) {
    const header = ["Time", "Person", "Action", "Object", ...(scope === "super" ? ["School"] : [])];
    const body = list.map((event) => [event.at, event.actor, actionLabel(event.action), withRoleLabels(event.detail), ...(scope === "super" ? [event.institutionId ? (names[event.institutionId] ?? event.institutionId) : "No school"] : [])]);
    const url = URL.createObjectURL(new Blob(["\uFEFF", toCsv([header, ...body])], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "tabi-audit.csv";
    link.click();
    // Revoking at once can cancel the download in Safari and Firefox.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // inputClass is w-full; filters in a toolbar size to their content.
  const select = inputClass.replace("w-full", "w-auto") + " h-9";
  return (
    <Frame>
      <Panel
        title="Audit"
        description="Every sign-in, question, upload, review and change, newest first."
      >
        {rows.length ? (
          <section className="mb-6 rounded-panel bg-panel p-6 shadow-resting">
            <h2 className="mb-5 text-lg font-semibold">Events per day, last 14 days</h2>
            <Sparkline label="Audit events per day, last 14 days" data={countPerDay(rows.map((event) => event.at), 14, new Date(now || 0))} />
          </section>
        ) : null}
        <DataTable
          key={`${action}-${person}-${range}-${school}`}
          label="Audit events"
          rows={rows}
          columns={columns}
          rowKey={(event) => event.id}
          loading={query.isLoading}
          error={query.isError}
          onRetry={() => void query.refetch()}
          initialQuery={initial.q}
          initialFilter={initial.show === "unanswered" ? "Unanswered" : initial.show === "not-helpful" ? "Rated not helpful" : undefined}
          search={{ placeholder: "Search events", text: (event) => `${event.actor} ${actionLabel(event.action)} ${event.detail}` }}
          filters={filters}
          toolbar={(visible) => (
            <>
              <select className={select} aria-label="Action" value={action} onChange={(event) => setAction(event.target.value)}>
                <option value="">All actions</option>
                {actions.map((item) => (
                  <option key={item} value={item}>
                    {actionLabel(item)}
                  </option>
                ))}
              </select>
              {scope === "super" ? (
                <select className={select} aria-label="School" value={school} onChange={(event) => setSchool(event.target.value)}>
                  <option value="">All schools</option>
                  {Object.entries(names).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              ) : null}
              <select className={select} aria-label="Person" value={person} onChange={(event) => setPerson(event.target.value)}>
                <option value="">Everyone</option>
                {people.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <select className={select} aria-label="Date range" value={range} onChange={(event) => setRange(event.target.value as typeof range)}>
                {ranges.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
              <Button variant="secondary" size="sm" className="ml-auto" onClick={() => exportCsv(visible)} disabled={!visible.length}>
                <DownloadSimple size={16} />
                Export CSV
              </Button>
            </>
          )}
          empty={{ title: "No events", body: "Try a different filter." }}
        />
      </Panel>
    </Frame>
  );
}
