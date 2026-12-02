"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { call } from "@/api/client";
import { StatusPill } from "@/components/charts";
import { useToast } from "@/components/providers";
import { Panel, Shell } from "@/components/shell";
import { services, SimulatedNote } from "@/components/super/shared";
import type { Health } from "@/lib/domain";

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
