"use client";

import { useQuery } from "@tanstack/react-query";
import { call } from "@/api/client";
import { formatCount, RankedBars } from "@/components/charts";
import { Panel, Shell } from "@/components/shell";

export function InstitutionsScreen() {
  const query = useQuery({
    queryKey: ["institutions"],
    queryFn: () =>
      call<{ institutions: { id: string; name: string; city: string; people: number; documents: number; personal: number; queue: number }[] }>(
        "/api/harness/institutions",
      ),
  });
  const schools = query.data?.institutions ?? [];
  const metrics = [
    ["people", "People"],
    ["documents", "Documents"],
    ["queue", "Waiting in queue"],
  ] as const;
  return (
    <Shell>
      <Panel title="Institutions">
        {query.isLoading ? <p className="text-14 text-muted" role="status">Loading schools</p> : null}
        {schools.length === 0 && !query.isLoading ? <p className="text-14 text-muted">No schools yet.</p> : null}
        {schools.length > 1 ? (
          <section className="mb-6 rounded-panel bg-panel p-6 shadow-resting">
            <h2 className="mb-5 text-lg font-semibold">Side by side</h2>
            <div className="grid gap-6">
              {metrics.map(([key, title]) => (
                <div key={key} className="min-w-0">
                  <h3 className="mb-2 text-12 text-muted">{title}</h3>
                  <RankedBars label={`${title} by school`} rows={schools.map((school) => ({ label: school.name, value: school[key] }))} />
                </div>
              ))}
            </div>
          </section>
        ) : null}
        {schools.length > 0 ? (
          <ul className="divide-y divide-line rounded-panel bg-panel shadow-resting">
            {query.data?.institutions.map((institution) => (
              <li key={institution.id} className="px-4 py-4">
                <p className="text-14 font-medium">{institution.name}</p>
                <p className="mt-0.5 text-12 text-muted">{institution.city}</p>
                <p className="mt-2 text-14 tabular-nums text-secondary">
                  {formatCount(institution.people)} people · {formatCount(institution.documents)} documents · {formatCount(institution.queue)} waiting
                </p>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
    </Shell>
  );
}

