"use client";

import { Check } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { call } from "@/api/client";
import { AuditLine } from "@/components/admin/frame";
import { AuditScreen } from "@/components/admin/audit-screen";
import { countPerDay, formatCount, RankedBars, Sparkline, StatusPill } from "@/components/charts";
import { useToast } from "@/components/providers";
import { Panel, Shell, StateMessage } from "@/components/shell";
import type { AuditEvent, Health, PublicAccount } from "@/lib/domain";

const services = [
  ["model", "Model"],
  ["ocr", "OCR"],
  ["index", "Index"],
] as const;

function SimulatedNote() {
  return <p className="text-12 text-muted">Simulated. Nothing pings the real services yet.</p>;
}

function StatRow({ stats }: { stats: { label: string; value: number }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label} className="min-w-0">
          <dt className="text-12 text-muted">{stat.label}</dt>
          <dd className="mt-0.5 text-18 font-medium tabular-nums text-ink">{formatCount(stat.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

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

export function AccountsScreen() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["accounts"],
    queryFn: () => call<{ accounts: PublicAccount[] }>("/api/harness/accounts"),
  });
  const toast = useToast();
  const approve = useMutation({
    mutationFn: (id: string) => call(`/api/harness/accounts/${id}/approve`, { method: "POST", body: {} }),
    onSuccess: (_result, id) => {
      const name = query.data?.accounts.find((account) => account.id === id)?.name;
      toast.push(name ? `Approved ${name}'s account.` : "Approved the account.");
      void client.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: () => toast.push("Couldn't approve. Try again."),
  });
  const accounts = query.data?.accounts ?? [];
  return (
    <Shell>
      <Panel title="Accounts">
        {query.isLoading ? <p className="text-14 text-muted" role="status">Loading accounts</p> : null}
        {!query.isLoading && accounts.length === 0 ? <StateMessage title="No one is waiting" body="New registrations show up here until you approve them." /> : null}
        {accounts.length > 0 ? (
          <ul className="divide-y divide-line overflow-hidden rounded-panel bg-panel shadow-resting">
            {accounts.map((account) => (
              <li key={account.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-shadow hover:z-10 hover:rounded-lg hover:shadow-hover">
                <div className="min-w-0">
                  <p className="text-14 font-medium">{account.name}</p>
                  <p className="mt-0.5 text-12 text-muted">{account.username} · {account.email}</p>
                </div>
                <button
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 text-13 font-medium text-primary-ink disabled:opacity-60"
                  type="button"
                  disabled={approve.isPending}
                  onClick={() => approve.mutate(account.id)}
                >
                  <Check size={15} />
                  Approve
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
    </Shell>
  );
}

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

export function SuperAuditScreen() {
  return <AuditScreen scope="super" />;
}

export function HealthScreen() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["health"], queryFn: () => call<{ health: Health }>("/api/harness/health") });
  const toast = useToast();
  const update = useMutation({
    mutationFn: (health: Partial<Health>) => call("/api/harness/health", { method: "PUT", body: health }),
    onSuccess: (_result, health) => {
      const names = { model: "the model", ocr: "OCR", index: "the index" } as const;
      for (const [key, state] of Object.entries(health) as [keyof typeof names, string][]) {
        toast.push(`Marked ${names[key]} as ${state === "up" ? "running" : "down"}.`);
      }
      void client.invalidateQueries({ queryKey: ["health"] });
    },
    onError: () => toast.push("Couldn't update health. Try again."),
  });
  const health = query.data?.health;
  return (
    <Shell>
      <Panel title="Health">
        <div className="mb-3">
          <SimulatedNote />
        </div>
        {health ? (
          <ul className="divide-y divide-line overflow-hidden rounded-panel bg-panel shadow-resting">
            {services.map(([key, label]) => (
              <li key={key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <p className="text-14 font-medium">{label}</p>
                  <StatusPill state={health[key]} label={label} />
                </div>
                <button
                  className="h-8 rounded-lg px-3 text-13 text-secondary hover:bg-soft hover:text-ink disabled:opacity-60"
                  type="button"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ [key]: health[key] === "up" ? "down" : "up" })}
                >
                  Mark {health[key] === "up" ? "down" : "running"}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-14 text-muted" role="status">Loading health</p>
        )}
      </Panel>
    </Shell>
  );
}
