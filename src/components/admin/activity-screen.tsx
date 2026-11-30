"use client";

import { useQuery } from "@tanstack/react-query";
import { call } from "@/api/client";
import { countPerDay, RankedBars, Sparkline } from "@/components/charts";
import { Panel } from "@/components/shell";
import type { AuditEvent } from "@/lib/domain";
import { Frame, AuditLine } from "@/components/admin/frame";

export function ActivityScreen() {
  const query = useQuery({
    queryKey: ["activity"],
    queryFn: () => call<{ activity: { asked: { label: string; count: number }[]; opened: { title: string; count: number }[] }; recent: AuditEvent[] }>("/api/harness/activity"),
  });
  const data = query.data;
  return (
    <Frame>
      <Panel title="Activity">
        {query.isLoading ? <p className="text-14 text-muted" role="status">Loading activity</p> : null}
        {data ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-panel bg-panel p-6 shadow-resting">
              <h2 className="mb-5 text-lg font-semibold">Words people asked</h2>
              <RankedBars label="Words people asked" unit="asks" rows={data.activity.asked.map((item) => ({ label: item.label, value: item.count }))} />
            </section>
            <section className="rounded-panel bg-panel p-6 shadow-resting">
              <h2 className="text-lg font-semibold">Pages opened</h2>
              <p className="mb-5 mt-0.5 text-12 text-muted">Sample counts, not tracked yet</p>
              <RankedBars label="Pages opened (sample counts)" unit="opens" rows={data.activity.opened.map((item) => ({ label: item.title, value: item.count }))} />
            </section>
          </div>
        ) : null}
        {data && data.recent.length > 0 ? (
          <section className="mt-8 rounded-panel bg-panel p-6 shadow-resting">
            <h2 className="mb-5 text-lg font-semibold">Recent events, last 7 days</h2>
            <Sparkline label="Recent audit events per day, last 7 days" data={countPerDay(data.recent.map((item) => item.at))} />
          </section>
        ) : null}
        {data && data.recent.length > 0 ? (
          <ul className="mt-4 divide-y divide-line rounded-panel bg-panel shadow-resting">
            {data.recent.map((item) => (
              <AuditLine key={item.id} event={item} />
            ))}
          </ul>
        ) : null}
      </Panel>
    </Frame>
  );
}
