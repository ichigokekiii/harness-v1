"use client";

import { formatCount } from "@/components/charts";

export const services = [
  ["model", "Model"],
  ["ocr", "OCR"],
  ["index", "Index"],
] as const;

export function SimulatedNote() {
  return <p className="text-12 text-muted">Simulated. Nothing pings the real services yet.</p>;
}

export function StatRow({ stats }: { stats: { label: string; value: number }[] }) {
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

