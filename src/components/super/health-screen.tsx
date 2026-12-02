"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { call } from "@/api/client";
import { StatusPill, UptimeStrip } from "@/components/charts";
import { useToast } from "@/components/providers";
import { Panel, Shell } from "@/components/shell";
import { Button } from "@/components/ui";
import type { Health } from "@/lib/domain";
import type { HealthView } from "@/server/health";

/* Health is a log of checks (P2.4). Nothing pings a real service until Gate 2, so every row says Simulated. */

const timeFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function relativeTime(at: string | null, now: string) {
  if (!at) return "never";
  const minutes = Math.max(0, Math.floor((Date.parse(now) - Date.parse(at)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function HealthRows({ history }: { history: HealthView }) {
  return (
    <ul className="divide-y divide-line">
      {history.services.map((service) => (
        <li key={service.service} className="py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div className="flex items-center gap-3">
              <p className="text-14 font-medium">{service.label}</p>
              <StatusPill state={service.state} label={service.label} />
            </div>
            <p className="text-12 text-muted">Last check {relativeTime(service.lastCheck, history.now)}</p>
          </div>
          <div className="mt-3">
            <UptimeStrip hours={service.hours} label={`${service.label}, last 24 hours`} />
          </div>
          <p className="mt-2 text-13 text-secondary">Up for {service.upHours} of the last 24 hourly checks.</p>
          {service.lastError ? (
            <p className="mt-0.5 text-13 text-muted">
              Last error, {timeFormat.format(new Date(service.lastError.at))}: {service.lastError.note}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function HealthScreen({ demo = false }: { demo?: boolean }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["health"], queryFn: () => call<{ health: Health; history: HealthView }>("/api/harness/health") });
  const toast = useToast();
  const update = useMutation({
    mutationFn: (health: Partial<Health>) => call("/api/harness/health", { method: "PUT", body: health }),
    onSuccess: (_result, health) => {
      const names = { model: "the model", ocr: "OCR", index: "the index" } as const;
      for (const [key, state] of Object.entries(health) as [keyof typeof names, string][]) {
        toast.push(`Marked ${names[key]} as ${state === "up" ? "running" : "down"}.`);
      }
      void client.invalidateQueries({ queryKey: ["health"] });
      void client.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: () => toast.push("Couldn't update health. Try again."),
  });
  const history = query.data?.history;
  return (
    <Shell>
      <Panel title="Health">
        <p className="mb-3 text-12 text-muted">Simulated. Nothing pings the real services until Gate 2.</p>
        {history ? (
          <div className="rounded-panel bg-panel px-4 shadow-resting">
            <HealthRows history={history} />
          </div>
        ) : (
          <p className="text-14 text-muted" role="status">Loading health</p>
        )}
        {demo && history ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-12 text-muted">Demo toggle</span>
            {history.services.map((service) => (
              <Button
                key={service.service}
                variant="ghost"
                size="sm"
                disabled={update.isPending}
                onClick={() => update.mutate({ [service.service]: service.state === "up" ? "down" : "up" })}
              >
                Mark {service.label} {service.state === "up" ? "down" : "running"}
              </Button>
            ))}
          </div>
        ) : null}
      </Panel>
    </Shell>
  );
}
