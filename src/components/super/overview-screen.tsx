"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { call } from "@/api/client";
import { AuditLine } from "@/components/admin/frame";
import { formatCount, Sparkline } from "@/components/charts";
import { Panel, Shell } from "@/components/shell";
import { HealthRows } from "@/components/super/health-screen";
import { schoolColumns } from "@/components/super/school-columns";
import { Card, CardHeader, DataTable, ErrorState, Skeleton, StatTile, type Delta } from "@/components/ui";
import { flagRules } from "@/lib/school-status";
import type { Rate } from "@/server/admin-home";
import type { SuperOverview } from "@/server/super-overview";
import { serviceLabels } from "@/server/health";
import { schoolName } from "@/components/admin/frame";

/* Plan §6.2 (Fig 27): is the system up, which school needs help, and who has no school yet. Every number is a sum of the school rows. */

function countDelta(now: number, before: number): Delta | undefined {
  const change = now - before;
  if (change === 0) return undefined;
  return { text: `${formatCount(Math.abs(change))} ${Math.abs(change) === 1 ? "page" : "pages"}`, direction: change > 0 ? "up" : "down", good: change < 0, context: `vs ${formatCount(before)}, 7 days ago` };
}

function rateDelta(current: Rate, previous: Rate): Delta | undefined {
  if (current.percent === null || previous.percent === null || current.percent === previous.percent) return undefined;
  const change = current.percent - previous.percent;
  return { text: `${Math.abs(change)} ${Math.abs(change) === 1 ? "pt" : "pts"}`, direction: change > 0 ? "up" : "down", good: change > 0, context: `vs ${previous.percent}% the week before` };
}

function Skeletons() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-label="Loading the overview">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="rounded-panel bg-panel p-5 shadow-resting">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="mt-3 h-7 w-1/3" />
          <Skeleton className="mt-3 h-10 w-full" />
        </div>
      ))}
    </div>
  );
}

export function OverviewScreen() {
  const router = useRouter();
  const query = useQuery({ queryKey: ["overview"], queryFn: () => call<SuperOverview>("/api/harness/overview"), refetchInterval: 30_000 });
  const data = query.data;
  const down = data?.pipeline.services.filter((service) => service.state === "down") ?? [];
  return (
    <Shell>
      <Panel title="Overview" description="Is the system up, which school needs help, and who has no school yet.">
        <p className="-mt-4 mb-6 text-12 text-muted">Sample data. Health is simulated.</p>
        {query.isError ? <ErrorState onRetry={() => void query.refetch()} /> : null}
        {query.isLoading ? <Skeletons /> : null}
        {data ? (
          <>
            {down.length ? (
              <div role="alert" className="mb-4 rounded-panel border border-danger/30 bg-danger/10 px-4 py-3 text-14">
                {down.map((service) => `${serviceLabels[service.service]} is down.`).join(" ")} Pages and answers that depend on it wait until it is back.
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatTile
                label="Pages waiting"
                value={formatCount(data.totals.waiting)}
                unit={data.totals.waiting === 1 ? "page" : "pages"}
                delta={countDelta(data.totals.waiting, data.totals.waitingBefore)}
                note={`${data.schools.map((school) => `${school.waiting.total} ${school.name}`).join(" + ")}${data.totals.oldestDays !== null ? `. Oldest ${data.totals.oldestDays} ${data.totals.oldestDays === 1 ? "day" : "days"}` : ""}`}
                href="/super-admin/institutions"
              >
                <Sparkline data={data.totals.waitingLevel} kind="level" tone="bad" unit="pages" height={40} label="Pages waiting across all schools, last 30 days" />
              </StatTile>
              <StatTile
                label="Answered with a source"
                value={data.totals.answered.percent === null ? "None yet" : `${data.totals.answered.percent}%`}
                unit={data.totals.answered.total ? `${formatCount(data.totals.answered.hits)} of ${formatCount(data.totals.answered.total)}` : undefined}
                delta={rateDelta(data.totals.answered, data.totals.answeredBefore)}
                note="All schools, last 7 days"
                href="/super-admin/audit?show=unanswered"
              >
                <Sparkline data={data.totals.answeredWeekly} kind="level" tone="good" format={(value) => `${value}%`} height={40} label="Questions answered with a source, percent per week" />
              </StatTile>
              <StatTile
                label="Active teachers"
                value={`${data.totals.teachers.active} of ${data.totals.teachers.total}`}
                note={data.totals.teachers.total - data.totals.teachers.active > 0 ? `${data.totals.teachers.total - data.totals.teachers.active} ${data.totals.teachers.total - data.totals.teachers.active === 1 ? "teacher" : "teachers"} silent this week` : "Everyone used Tabi this week"}
              >
                <Sparkline data={data.totals.teachersWeekly} tone="neutral" unit="teachers" kind="level" height={40} label="Active teachers per week" />
              </StatTile>
              <StatTile label="Unassigned sign-ups" value={formatCount(data.totals.unassigned)} note="Needs a school" href="/super-admin/accounts" />
            </div>

            <Card className="mt-4">
              <CardHeader title="Schools that need attention" meta="Sample data" />
              <DataTable
                label="Schools that need attention"
                rows={data.schools}
                columns={schoolColumns({ now: data.now, withCity: false })}
                rowKey={(row) => row.id}
                rowLabel={(row) => row.name}
                onRowOpen={(row) => router.push(`/super-admin/institutions/${row.id}`)}
                empty={{ title: "No schools yet", body: "Schools appear here once they are set up." }}
              />
              <p className="mt-3 text-12 text-muted">{flagRules}</p>
            </Card>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
              <Card className="lg:col-span-8">
                <CardHeader title="Pipeline health" meta="Simulated" href="/super-admin/health" linkLabel="Health" />
                <HealthRows history={data.pipeline} />
              </Card>
              <Card className="lg:col-span-4">
                <CardHeader title="Library and people" meta="Active accounts and approved documents" />
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
                  {[
                    ["Institution documents", data.library.institution],
                    ["Personal documents", data.library.personal],
                    ["Faculty", data.people.faculty],
                    ["Institution admins", data.people.admins],
                    ["Super admins", data.people.supers],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-12 text-muted">{label}</dt>
                      <dd className="mt-0.5 text-18 font-medium tabular-nums">{formatCount(value as number)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-4 text-12 text-muted">{data.library.superseded} {data.library.superseded === 1 ? "document is" : "documents are"} superseded and set apart from the institution count.</p>
              </Card>
            </div>

            <Card className="mt-4 p-0">
              <div className="px-4 pt-5">
                <CardHeader title="Recent audit, all schools" href="/super-admin/audit" linkLabel="View all audit" />
              </div>
              <ul className="divide-y divide-line">
                {data.recent.map((event) => (
                  <AuditLine key={event.id} event={event} school={event.institutionId ? (data.schools.find((row) => row.id === event.institutionId)?.name ?? schoolName[event.institutionId] ?? event.institutionId) : "No school"} />
                ))}
              </ul>
            </Card>
            <p className="mt-3 text-12 text-muted">
              <Link className="underline underline-offset-4" href="/super-admin/institutions">All schools</Link>
            </p>
          </>
        ) : null}
      </Panel>
    </Shell>
  );
}
