"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { call } from "@/api/client";
import { AuditLine, Frame } from "@/components/admin/frame";
import { formatCount, RankedBars, Sparkline, StackedBars } from "@/components/charts";
import { useToast } from "@/components/providers";
import { Panel } from "@/components/shell";
import { Badge, Button, buttonClass, Card, CardHeader, EmptyState, ErrorState, Skeleton, StatTile } from "@/components/ui";
import type { Delta } from "@/components/ui";
import { feedbackReasons } from "@/lib/audit";
import { cn } from "@/lib/cn";
import { ageLabels, type AgeBucket } from "@/lib/queue";
import type { AdminHome, HomeRange, Rate } from "@/server/admin-home";

/*
 * Plan §5.2, variant A. Each tile answers one of the registrar's four jobs: clear the queue, keep the
 * library trustworthy, see what is used, handle people and tickets. Every number comes from one
 * /admin/home payload, so the tiles, the nav badges and the queue page agree.
 */

const ranges: HomeRange[] = [7, 30, 90];
const percent = (value: number) => `${value}%`;

function countDelta(now: number, before: number, days: number, unit: string, upIsGood: boolean): Delta | undefined {
  const change = now - before;
  if (change === 0) return undefined;
  return {
    text: `${formatCount(Math.abs(change))} ${Math.abs(change) === 1 ? unit.replace(/s$/, "") : unit}`,
    direction: change > 0 ? "up" : "down",
    good: change > 0 === upIsGood,
    context: `vs ${formatCount(before)}, ${days} days ago`,
  };
}

function rateDelta(current: Rate, previous: Rate, days: number): Delta | undefined {
  if (current.percent === null || previous.percent === null || current.percent === previous.percent) return undefined;
  const change = current.percent - previous.percent;
  return {
    text: `${Math.abs(change)} ${Math.abs(change) === 1 ? "pt" : "pts"}`,
    direction: change > 0 ? "up" : "down",
    good: change > 0,
    context: `vs ${previous.percent}% in the previous ${days} days`,
  };
}

/** Where each tile and header link goes. A school admin's Home links into /admin; the super admin's school detail links elsewhere or nowhere. */
export type HomeLinks = {
  /** false hides Create ticket and Upload document, so a read-only view offers no actions. */
  actions: boolean;
  queue?: string;
  age?: (bucket: AgeBucket) => string;
  tickets?: string;
  unanswered?: string;
  notHelpful?: string;
  asked?: string;
  opened?: string;
  audit?: string;
  attention?: { person?: string; retirement?: string; signups?: string };
  review?: (row: { documentId: string | null; question: string }) => string | undefined;
};

export const adminLinks: HomeLinks = {
  actions: true,
  queue: "/admin/queue",
  age: (bucket) => `/admin/queue?age=${bucket}`,
  tickets: "/admin/tickets",
  unanswered: "/admin/audit?show=unanswered",
  notHelpful: "/admin/audit?show=not-helpful",
  asked: "/admin/audit?action=ask",
  opened: "/admin/audit?action=source_opened",
  audit: "/admin/audit",
  attention: { person: "/admin/queue?band=person", retirement: "/admin/tickets?kind=retirement", signups: "/admin/people?tab=pending" },
  review: (row) => (row.documentId ? `/admin/documents?doc=${row.documentId}` : `/admin/audit?q=${encodeURIComponent(row.question)}`),
};

export const span = {
  tile: "lg:col-span-3 [&>*]:h-full",
  wide: "sm:col-span-2 lg:col-span-8",
  side: "sm:col-span-2 lg:col-span-4",
  half: "sm:col-span-2 lg:col-span-6",
  full: "sm:col-span-2 lg:col-span-12",
};

export function RangeSwitch({ value, onChange }: { value: HomeRange; onChange: (days: HomeRange) => void }) {
  return (
    <div className="inline-flex rounded-full bg-soft p-0.5" role="group" aria-label="Date range">
      {ranges.map((days) => (
        <button
          key={days}
          type="button"
          aria-pressed={value === days}
          onClick={() => onChange(days)}
          className={cn(
            "h-8 rounded-full px-3 text-13 font-medium transition-colors duration-150",
            value === days ? "bg-panel text-ink shadow-[0_1px_2px_rgb(0_0_0/8%)]" : "text-secondary hover:text-ink",
          )}
        >
          {days} days
        </button>
      ))}
    </div>
  );
}

export function HomeScreen() {
  const [days, setDays] = useState<HomeRange>(7);
  const query = useQuery({
    queryKey: ["admin-home", days],
    queryFn: () => call<AdminHome>(`/api/harness/admin/home?days=${days}`),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  return (
    <Frame>
      <Panel title="Home" description="What needs you today, and how the library is being used." action={<RangeSwitch value={days} onChange={setDays} />}>
        {query.isError ? <ErrorState onRetry={() => void query.refetch()} /> : null}
        {query.isLoading ? <HomeSkeleton /> : null}
        {data ? <Bento data={data} links={adminLinks} /> : null}
      </Panel>
    </Frame>
  );
}

function HomeSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12" role="status" aria-label="Loading Home">
      {[span.tile, span.tile, span.tile, span.tile, span.wide, span.side, span.half, span.half].map((className, index) => (
        <div key={index} className={cn("rounded-panel bg-panel p-5 shadow-resting", className)}>
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="mt-3 h-7 w-1/3" />
          <Skeleton className="mt-3 h-10 w-full" />
        </div>
      ))}
    </div>
  );
}

export function Bento({ data, links }: { data: AdminHome; links: HomeLinks }) {
  const { days, waiting, answered, helpful, tickets, attention } = data;
  const person = waiting.buckets.reduce((sum, row) => sum + row.person, 0);
  return (
    <>
      <p className="-mt-4 mb-6 text-12 text-muted">Sample data until real use builds up. Ratings stay sample until chat feedback ships.</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
        <div className={span.tile}>
          <StatTile
            label="Waiting for review"
            value={formatCount(waiting.total)}
            unit={waiting.total === 1 ? "page" : "pages"}
            delta={countDelta(waiting.total, waiting.previous, days, "pages", false)}
            note={waiting.oldest ? `Oldest: ${waiting.oldest.days} ${waiting.oldest.days === 1 ? "day" : "days"}` : "Nothing waiting"}
            href={links.queue}
          >
            <Sparkline data={waiting.level} kind="level" tone="bad" unit="pages" height={40} label={`Pages waiting for review, last ${waiting.level.length} days`} />
          </StatTile>
        </div>
        <div className={span.tile}>
          <StatTile
            label="Answered with a source"
            value={answered.current.percent === null ? "None yet" : `${answered.current.percent}%`}
            unit={answered.current.total ? `${formatCount(answered.current.hits)} of ${formatCount(answered.current.total)}` : undefined}
            delta={rateDelta(answered.current, answered.previous, days)}
            note={answered.current.total ? `Faculty questions, last ${days} days` : "No questions yet"}
            href={links.unanswered}
          >
            <Sparkline data={answered.weekly} kind="level" tone="good" format={percent} height={40} label="Questions answered with a source, percent per week" />
          </StatTile>
        </div>
        <div className={span.tile}>
          <StatTile
            label="Rated helpful"
            value={helpful.current.percent === null ? "None yet" : `${helpful.current.percent}%`}
            unit={helpful.current.total ? `${formatCount(helpful.current.hits)} of ${formatCount(helpful.current.total)}` : undefined}
            delta={rateDelta(helpful.current, helpful.previous, days)}
            note={helpful.current.total ? `Rated answers, last ${days} days. Includes sample ratings.` : "No ratings yet"}
            href={links.notHelpful}
          >
            <Sparkline data={helpful.weekly} kind="level" tone="good" format={percent} height={40} label="Answers rated helpful, percent per week" />
          </StatTile>
        </div>
        <div className={span.tile}>
          <StatTile
            label="Open tickets"
            value={formatCount(tickets.open)}
            unit={tickets.open === 1 ? "ticket" : "tickets"}
            note={`${formatCount(tickets.openedInRange)} opened in the last ${days} days`}
            href={links.tickets}
          >
            <dl className="space-y-1.5 text-13">
              <div className="flex justify-between gap-3">
                <dt className="text-secondary">Missing documents</dt>
                <dd className="font-medium tabular-nums">{formatCount(tickets.missing)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-secondary">Retirement requests</dt>
                <dd className="font-medium tabular-nums">{formatCount(tickets.retirement)}</dd>
              </div>
            </dl>
          </StatTile>
        </div>

        <Card className={span.wide}>
          <CardHeader
            title="Review queue by age"
            meta={
              waiting.oldest
                ? `${formatCount(waiting.total)} pages waiting now. Oldest: ${waiting.oldest.title}, page ${waiting.oldest.page}, ${waiting.oldest.days} days.`
                : "Nothing is waiting."
            }
            href={links.queue}
            linkLabel="Open queue"
          />
          {waiting.total ? (
            <StackedBars
              label="Pages waiting for review by age"
              unit="pages"
              series={[
                { label: `Needs a person (under 80%) ${person}`, tone: "bad" },
                { label: `Quick check (80 to 95%) ${waiting.total - person}`, tone: "warn" },
              ]}
              rows={waiting.buckets.map((row) => ({ label: ageLabels[row.key], values: [row.person, row.quick], href: links.age?.(row.key) }))}
            />
          ) : (
            <EmptyState title="Nothing to review" body="Pages at 95% or more are indexed on upload and never wait." action={links.actions ? <Link className={buttonClass("primary", "sm")} href="/admin/queue">Upload a document</Link> : undefined} />
          )}
          <p className="mt-3 text-12 text-muted">Pages at 95% or more were indexed on upload and never wait.</p>
        </Card>

        <NeedsAttention className={span.side} attention={attention} quick={waiting.total - person} links={links} />
        <Unanswered className={span.half} data={data} links={links} />
        <NotHelpful className={span.half} data={data} links={links} />

        <Card className={span.half}>
          <CardHeader title="Most asked" meta={`Faculty questions by topic, last ${days} days`} href={links.asked} linkLabel="Audit" />
          <RankedBars label={`Most asked topics, last ${days} days`} unit="questions" tone="neutral" layout="list" rows={data.asked.map((row) => ({ label: row.label, value: row.count }))} />
        </Card>
        <Card className={span.half}>
          <CardHeader title="Most opened sources" meta={`Citations opened from Chat, last ${days} days`} href={links.opened} linkLabel="Audit" />
          <RankedBars label={`Most opened sources, last ${days} days`} unit="opens" tone="neutral" layout="list" rows={data.opened.map((row) => ({ label: row.label, value: row.count }))} />
        </Card>

        <Card className={cn(span.full, "p-0")}>
          <div className="px-4 pt-5">
            <CardHeader title="Recent activity" href={links.audit} linkLabel="View all audit" />
          </div>
          {data.recent.length ? (
            <ul className="divide-y divide-line">
              {data.recent.map((event) => (
                <AuditLine key={event.id} event={event} />
              ))}
            </ul>
          ) : (
            <p className="px-6 pb-6 text-14 text-muted">Nothing has happened yet.</p>
          )}
        </Card>
      </div>
    </>
  );
}

function NeedsAttention({ attention, quick, className, links }: { attention: AdminHome["attention"]; quick: number; className: string; links: HomeLinks }) {
  const rows = [
    {
      count: attention.needsPerson,
      text: `${attention.needsPerson === 1 ? "page needs" : "pages need"} a person`,
      sub: attention.flagged ? `${attention.flagged} flagged: possible injected instructions` : null,
      href: links.attention?.person,
      verb: "Review",
      tone: "var(--chart-7)",
    },
    { count: attention.retirements, text: attention.retirements === 1 ? "retirement request" : "retirement requests", sub: null, href: links.attention?.retirement, verb: "Decide", tone: "var(--text-muted)" },
    { count: attention.signups, text: attention.signups === 1 ? "sign-up waiting" : "sign-ups waiting", sub: null, href: links.attention?.signups, verb: "Approve", tone: "var(--text-muted)" },
  ].filter((row) => row.count > 0);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    <Card className={className}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-15 font-semibold">Needs attention</h2>
        {total ? <Badge tone="count">{total}</Badge> : null}
      </div>
      {rows.length ? (
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.text} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: row.tone }} />
              <span className="min-w-0 flex-1 text-14">
                <span className="font-semibold tabular-nums">{row.count}</span> {row.text}
                {row.sub ? <span className="block text-12 text-muted">{row.sub}</span> : null}
              </span>
              {row.href ? (
                <Link className="shrink-0 text-13 text-secondary hover:text-ink hover:underline" href={row.href}>
                  {row.verb} <span aria-hidden>→</span>
                  <span className="sr-only"> {row.text}</span>
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-14 text-muted">Nothing needs you right now.</p>
      )}
      <p className="mt-4 text-12 text-muted">
        {quick ? `Items only a person can clear. The other ${quick} ${quick === 1 ? "page needs" : "pages need"} a quick check in the queue.` : "Items only a person can clear."}
      </p>
    </Card>
  );
}

function Unanswered({ data, className, links }: { data: AdminHome; className: string; links: HomeLinks }) {
  const { current, weekly, topics } = data.answered;
  const client = useQueryClient();
  const toast = useToast();
  const create = useMutation({
    mutationFn: (topic: { topic: string; question: string }) => call<{ id: string }>("/api/harness/tickets", { method: "POST", body: topic }),
    onSuccess: async (_result, topic) => {
      toast.push(`Opened a ticket for ${topic.topic}.`);
      await Promise.all([client.invalidateQueries({ queryKey: ["admin-home"] }), client.invalidateQueries({ queryKey: ["counts"] })]);
    },
    onError: (error) => toast.push(error.message),
  });
  const max = Math.max(1, ...topics.map((row) => row.count));
  return (
    <Card className={className}>
      <CardHeader
        title="Questions without an answer"
        meta={
          current.total
            ? `${formatCount(current.hits)} of ${formatCount(current.total)} answered with a source (${current.percent}%). ${formatCount(current.total - current.hits)} had none.`
            : "No questions yet"
        }
        href={links.unanswered}
        linkLabel="Audit"
      />
      {weekly.length ? (
        <>
          <h3 className="mb-1 text-12 font-semibold text-secondary">Answered with a source, percent per week</h3>
          <Sparkline data={weekly} kind="level" tone="good" format={percent} min={80} height={72} label="Questions answered with a source, percent per week" />
        </>
      ) : null}
      {/* With no questions the line under the title says so, and there is nothing to explain. */}
      {current.total ? (
        <>
          <h3 className="mb-2 mt-5 text-12 font-semibold text-secondary">Why: {formatCount(current.total - current.hits)} unanswered, by topic</h3>
          {topics.length ? (
            <ul className="divide-y divide-line">
              {topics.map((row) => (
                <li key={row.topic} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex justify-between gap-3 text-13">
                    <span className="min-w-0 truncate">{row.topic}</span>
                    <span className="font-semibold tabular-nums">{row.count}</span>
                  </div>
                  <div aria-hidden className="mt-1.5 h-2 overflow-hidden rounded-[4px] bg-soft">
                    <div className="h-full rounded-[4px]" style={{ width: `${(row.count / max) * 100}%`, background: "var(--chart-7)" }} />
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    {row.ticketId ? <Badge tone="info">Ticket open</Badge> : <Badge>No ticket</Badge>}
                    {!links.actions ? null : row.ticketId ? (
                      <Link className={buttonClass("secondary", "sm")} href={`/admin/queue?for=${row.ticketId}`}>
                        Upload document<span className="sr-only"> for {row.topic}</span>
                      </Link>
                    ) : (
                      <Button size="sm" loading={create.isPending && create.variables?.topic === row.topic} disabled={create.isPending} onClick={() => create.mutate({ topic: row.topic, question: row.question })}>
                        Create ticket<span className="sr-only"> for {row.topic}</span>
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-14 text-muted">Every question in this period was answered with a source.</p>
          )}
        </>
      ) : null}
    </Card>
  );
}

function NotHelpful({ data, className, links }: { data: AdminHome; className: string; links: HomeLinks }) {
  const { current, previous, reasons, latest } = data.helpful;
  const delta = rateDelta(current, previous, data.days);
  return (
    <Card className={className}>
      <CardHeader
        title="Answers rated not helpful"
        meta={current.total ? `${formatCount(current.total - current.hits)} of ${formatCount(current.total)} rated answers. Includes sample ratings.` : "No ratings yet"}
        href={links.notHelpful}
        linkLabel="Audit"
      />
      {current.percent !== null ? (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-2xl font-semibold tabular-nums">{current.percent}%</span>
            <span className="text-13 text-muted">
              helpful, {formatCount(current.hits)} of {formatCount(current.total)}
            </span>
          </p>
          {delta ? (
            <p className={cn("mt-1 text-12 font-medium tabular-nums", delta.good ? "text-success" : "text-danger")}>
              {delta.direction === "up" ? "▲" : "▼"} {delta.text}, {delta.good ? "better" : "worse"}
              <span className="font-normal text-muted"> {delta.context}</span>
            </p>
          ) : null}
          {current.total > current.hits ? (
            <>
              <h3 className="mb-2 mt-5 text-12 font-semibold text-secondary">Why they were rated not helpful</h3>
              <RankedBars label="Not helpful answers by reason" unit="answers" tone="bad" layout="list" rows={reasons.filter((row) => row.count).map((row) => ({ label: feedbackReasons[row.reason], value: row.count }))} />
            </>
          ) : null}
        </>
      ) : null}
      {latest.length ? (
        <>
          <h3 className="mb-1 mt-5 text-12 font-semibold text-secondary">Latest {latest.length}</h3>
          <ul className="divide-y divide-line">
            {latest.map((row) => (
              <li key={row.id} className="py-2.5 last:pb-0">
                <p className="text-13 font-medium">{row.question}</p>
                <div className="mt-1.5 flex min-w-0 items-center gap-2">
                  <Badge tone={row.reason === "wrong" ? "danger" : "neutral"}>{feedbackReasons[row.reason]}</Badge>
                  <span className="min-w-0 flex-1 truncate text-12 text-muted">{row.document ? `Cited: ${row.document.title}` : "No source cited"}</span>
                  {links.review?.({ documentId: row.document?.id ?? null, question: row.question }) ? (
                    <Link className="shrink-0 text-12 font-medium text-ink hover:underline" href={links.review({ documentId: row.document?.id ?? null, question: row.question }) as string}>
                      Review<span className="sr-only"> {row.question}</span>
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Card>
  );
}
