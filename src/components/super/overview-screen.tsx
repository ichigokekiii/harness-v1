"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { call } from "@/api/client";
import { AuditLine } from "@/components/admin/frame";
import { countPerDay, RankedBars, Sparkline, StatusPill } from "@/components/charts";
import { Panel, Shell } from "@/components/shell";
import { services, SimulatedNote, StatRow } from "@/components/super/shared";
import type { AuditEvent, Health } from "@/lib/domain";

export function OverviewScreen() {
  const query = useQuery({
    queryKey: ["overview"],
    queryFn: () =>
      call<{
        queue: number;
        roles: Record<string, number>;
        institutionDocs: number;
        personalDocs: number;
        waiting: number;
        audit: AuditEvent[];
        health: Health;
      }>("/api/harness/overview"),
  });
  const words = useQuery({
    queryKey: ["activity"],
    queryFn: () => call<{ activity: { asked: { label: string; count: number }[] } }>("/api/harness/activity"),
  });
  const data = query.data;
  return (
    <Shell>
      <Panel title="Overview">
        {query.isLoading ? <p className="text-14 text-muted" role="status">Loading the overview</p> : null}
        {data ? (
          <div className="space-y-8">
            <section className="rounded-panel bg-panel p-6 shadow-resting">
              <h2 className="mb-5 text-lg font-semibold">Right now</h2>
              <StatRow
                stats={[
                  { label: "Waiting for approval", value: data.waiting },
                  { label: "Queue", value: data.queue },
                  { label: "Faculty", value: data.roles.faculty ?? 0 },
                  { label: "Slides", value: data.institutionDocs },
                ]}
              />
              <Link className="mt-5 inline-flex text-14 font-medium text-ink underline underline-offset-4" href="/super-admin/accounts">
                Review accounts
              </Link>
            </section>
            <section className="rounded-panel bg-panel p-6 shadow-resting">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h2 className="text-lg font-semibold">Health</h2>
                <SimulatedNote />
              </div>
              <ul className="divide-y divide-line">
                {services.map(([key, label]) => (
                  <li key={key} className="flex items-center justify-between gap-3 py-2.5 text-14">
                    <span>{label}</span>
                    <StatusPill state={data.health[key]} label={label} />
                  </li>
                ))}
              </ul>
            </section>
            {words.data ? (
              <section className="rounded-panel bg-panel p-6 shadow-resting">
                <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h2 className="text-lg font-semibold">Words people asked</h2>
                  <p className="text-12 text-muted">Sample counts</p>
                </div>
                <RankedBars
                  label="Words people asked, sample counts"
                  unit="asks"
                  rows={words.data.activity.asked.map((item) => ({ label: item.label, value: item.count }))}
                />
              </section>
            ) : null}
            <section className="rounded-panel bg-panel shadow-resting">
              <h2 className="px-4 pb-1 pt-5 text-lg font-semibold">Live audit</h2>
              <div className="px-4 pb-4 pt-3">
                <Sparkline label="Audit events per day, last 7 days" data={countPerDay(data.audit.map((event) => event.at), 7)} />
              </div>
              <ul className="divide-y divide-line">
                {data.audit.map((event) => (
                  <AuditLine key={event.id} event={event} />
                ))}
              </ul>
            </section>
          </div>
        ) : null}
      </Panel>
    </Shell>
  );
}

