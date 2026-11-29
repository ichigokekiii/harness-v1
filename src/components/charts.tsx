"use client";

import { Bar, BarChart, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/*
 * Charts are drawn in one ink (currentColor from `text-ink`) on the panel surface,
 * so light and dark themes follow the CSS tokens. Animations are off for everyone.
 * Each chart is aria-hidden; a visually hidden table carries the same numbers.
 */

const numberFormat = new Intl.NumberFormat("en-US");
export const formatCount = (value: number) => numberFormat.format(value);

const dayFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const formatDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

function TipBox({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-elevated px-2.5 py-1.5 text-[12px] text-ink shadow-[var(--shadow)]">
      <p className="text-muted">{title}</p>
      <p className="font-medium tabular-nums">{value}</p>
    </div>
  );
}

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export type RankedRow = { label: string; value: number };

export function RankedBars({
  rows,
  label,
  unit = "",
  limit = 8,
}: {
  rows: RankedRow[];
  /** What the chart counts, used for the accessible name and table caption. */
  label: string;
  /** Word after the number in the tooltip and hidden table, e.g. "asks". */
  unit?: string;
  /** Show at most this many rows, highest first. */
  limit?: number;
}) {
  const data = [...rows].sort((a, b) => b.value - a.value).slice(0, limit);
  if (data.length === 0) return <p className="text-[14px] text-muted">Nothing to show yet.</p>;
  const suffix = unit ? ` ${unit}` : "";
  return (
    <figure className="m-0 text-ink">
      <div aria-hidden className="w-full" style={{ height: data.length * 34 + 8 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 40, bottom: 4, left: 0 }} barCategoryGap={8} accessibilityLayer={false}>
            <XAxis type="number" hide domain={[0, "dataMax"]} allowDecimals={false} />
            <YAxis
              type="category"
              dataKey="label"
              width={128}
              tickLine={false}
              axisLine={{ stroke: "var(--text-muted)" }}
              tick={{ fill: "var(--text-secondary)", fontSize: 13 }}
              tickFormatter={(value: string) => clip(value, 18)}
            />
            <Tooltip
              cursor={{ fill: "var(--bg-soft)" }}
              isAnimationActive={false}
              content={({ active, payload }) => {
                const row = active ? (payload?.[0]?.payload as RankedRow | undefined) : undefined;
                return row ? <TipBox title={row.label} value={`${formatCount(row.value)}${suffix}`} /> : null;
              }}
            />
            <Bar dataKey="value" fill="currentColor" radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false}>
              <LabelList
                dataKey="value"
                position="right"
                formatter={(value) => formatCount(Number(value))}
                style={{ fill: "var(--text-secondary)", fontSize: 13, fontVariantNumeric: "tabular-nums" }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Count</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>
                {formatCount(row.value)}
                {suffix}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export type DayCount = { date: string; count: number };

/** Count timestamps per UTC day for the last `days` days ending today. Missing days count as 0. */
export function countPerDay(timestamps: string[], days = 7, end: Date = new Date()): DayCount[] {
  const counts = new Map<string, number>();
  for (const stamp of timestamps) {
    const time = new Date(stamp);
    if (Number.isNaN(time.getTime())) continue;
    const key = time.toISOString().slice(0, 10);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const last = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(last - (days - 1 - index) * 86_400_000).toISOString().slice(0, 10);
    return { date, count: counts.get(date) ?? 0 };
  });
}

export function Sparkline({
  data,
  label,
  unit = "events",
  height = 64,
}: {
  /** One entry per day, oldest first. Dates are "YYYY-MM-DD". */
  data: DayCount[];
  /** Accessible name and table caption, e.g. "Audit events per day". */
  label: string;
  unit?: string;
  height?: number;
}) {
  if (data.length === 0) return null;
  const total = data.reduce((sum, row) => sum + row.count, 0);
  const first = data[0].date;
  const last = data[data.length - 1].date;
  return (
    <figure className="m-0 text-ink">
      <div className="flex items-baseline justify-between gap-3 text-[12px] text-muted">
        <span>
          {formatDay(first)} to {formatDay(last)}
        </span>
        <span className="tabular-nums">
          {formatCount(total)} {total === 1 ? unit.replace(/s$/, "") : unit}
        </span>
      </div>
      <div aria-hidden className="mt-1 w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 6, right: 6, bottom: 2, left: 6 }} accessibilityLayer={false}>
            <XAxis dataKey="date" hide />
            <YAxis hide domain={[0, (max: number) => Math.max(1, max)]} allowDecimals={false} />
            <Tooltip
              cursor={{ stroke: "var(--text-muted)", strokeWidth: 1 }}
              isAnimationActive={false}
              content={({ active, payload }) => {
                const row = active ? (payload?.[0]?.payload as DayCount | undefined) : undefined;
                return row ? <TipBox title={formatDay(row.date)} value={`${formatCount(row.count)} ${row.count === 1 ? unit.replace(/s$/, "") : unit}`} /> : null;
              }}
            />
            <Line
              type="monotone"
              dataKey="count"
              stroke="currentColor"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, fill: "currentColor", stroke: "var(--bg-panel)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div aria-hidden className="h-px w-full bg-[var(--text-muted)] opacity-60" />
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Count</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.date}>
              <th scope="row">{formatDay(row.date)}</th>
              <td>{formatCount(row.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export function StatusPill({ state, label }: { state: "up" | "down"; label?: string }) {
  const up = state === "up";
  const word = up ? "Running" : "Down";
  return (
    <span
      className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border border-line px-2.5 text-[12px] font-medium text-ink"
      aria-label={label ? `${label}: ${word}` : undefined}
    >
      <span className={up ? "size-1.5 rounded-full bg-success" : "size-1.5 rounded-full bg-danger"} aria-hidden />
      {word}
    </span>
  );
}
