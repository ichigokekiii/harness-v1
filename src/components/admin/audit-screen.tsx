"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { call } from "@/api/client";
import { countPerDay, Sparkline } from "@/components/charts";
import { Panel, StateMessage } from "@/components/shell";
import type { AuditEvent } from "@/lib/domain";
import { Frame, field, labelClass, schoolName, AuditLine } from "@/components/admin/frame";

export function AuditScreen({ scope }: { scope: "admin" | "super" }) {
  const [q, setQ] = useState("");
  const query = useQuery({
    queryKey: ["audit", scope, q],
    queryFn: () => call<{ events: AuditEvent[] }>(`/api/harness/audit?q=${encodeURIComponent(q)}`),
  });
  return (
    <Frame>
      <Panel title="Audit">
        <label className={`${labelClass} mb-6 max-w-md`}>
          Filter
          <input className={field} value={q} onChange={(event) => setQ(event.target.value)} />
        </label>
        {(query.data?.events.length ?? 0) === 0 && !query.isLoading ? <StateMessage title="No events" body="Try a different filter." /> : null}
        {(query.data?.events.length ?? 0) > 0 ? (
          <section className="mb-6 rounded-panel bg-panel p-6 shadow-resting">
            <h2 className="mb-5 text-lg font-semibold">{q ? "Matching events, last 7 days" : "Events, last 7 days"}</h2>
            <Sparkline label="Audit events per day, last 7 days" data={countPerDay((query.data?.events ?? []).map((event) => event.at))} />
          </section>
        ) : null}
        {(query.data?.events.length ?? 0) > 0 ? (
          <ul className="divide-y divide-line rounded-panel bg-panel shadow-resting">
            {query.data?.events.map((event) => (
              <AuditLine key={event.id} event={event} school={scope === "super" ? schoolName[event.institutionId] ?? event.institutionId : undefined} />
            ))}
          </ul>
        ) : null}
      </Panel>
    </Frame>
  );
}
