"use client";

import Link from "next/link";
import { Bar, BarChart, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/*
 * Charts default to ink (currentColor), which is today's look. A `tone` colors by meaning only
 * (plan §5.2 chart rules): bad = needs a person, warn = quick check, good = answered/helpful,
 * neutral = plain volume. Tones read the --chart-* tokens, so light and dark follow the CSS.
 * Animations are off for everyone. Each chart is aria-hidden; a visually hidden table carries the numbers.
 */

export type ChartTone = "ink" | "neutral" | "good" | "warn" | "bad";

export const toneColor: Record<ChartTone, string> = {
  ink: "currentColor",
  neutral: "var(--chart-1)",
  good: "var(--chart-3)",
  warn: "var(--chart-6)",
  bad: "var(--chart-7)",
};

const numberFormat = new Intl.NumberFormat("en-US");
export const formatCount = (value: number) => numberFormat.format(value);

const dayFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const formatDay = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

function TipBox({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-elevated px-2.5 py-1.5 text-12 text-ink shadow-[var(--shadow)]">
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
  tone = "ink",
  layout = "axis",
}: {
  rows: RankedRow[];
  /** Color by meaning; ranked lists of plain counts use "neutral" or the default ink. */
  tone?: ChartTone;
  /** What the chart counts, used for the accessible name and table caption. */
  label: string;
  /** Word after the number in the tooltip and hidden table, e.g. "asks". */
  unit?: string;
  /** Show at most this many rows, highest first. */
  limit?: number;
  /** "axis" puts labels on a y-axis (today's look). "list" puts each full label above its bar, for long titles. */
  layout?: "axis" | "list";
}) {
  const data = [...rows].sort((a, b) => b.value - a.value).slice(0, limit);
  if (data.length === 0) return <p className="text-14 text-muted">Nothing to show yet.</p>;
  const suffix = unit ? ` ${unit}` : "";
  if (layout === "list") {
    const max = Math.max(1, ...data.map((row) => row.value));
    return (
      <figure className="m-0">
        <ul aria-hidden className="space-y-3">
          {data.map((row) => (
            <li key={row.label} title={`${row.label}: ${formatCount(row.value)}${suffix}`}>
              <div className="flex items-baseline justify-between gap-3 text-13">
                <span className="min-w-0 truncate text-secondary">{row.label}</span>
                <span className="font-semibold tabular-nums text-ink">{formatCount(row.value)}</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-[4px] bg-soft">
                <div className="h-full rounded-[4px]" style={{ width: `${(row.value / max) * 100}%`, background: toneColor[tone] }} />
              </div>
            </li>
          ))}
        </ul>
        <div className="sr-only">
        <table>
          <caption>{label}</caption>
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
        </div>
      </figure>
    );
  }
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
            <Bar dataKey="value" fill={toneColor[tone]} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false}>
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
      <div className="sr-only">
        <table>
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
        </div>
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
  tone = "ink",
  kind = "flow",
  format,
  min,
}: {
  /** One entry per day, oldest first. Dates are "YYYY-MM-DD". */
  data: DayCount[];
  /** Accessible name and table caption, e.g. "Audit events per day". */
  label: string;
  unit?: string;
  height?: number;
  tone?: ChartTone;
  /**
   * "flow" counts things that happened each day (events), so the header shows the period total.
   * "level" is a snapshot each day (pages waiting), where a total is meaningless; the header shows the latest value.
   */
  kind?: "flow" | "level";
  /** Show values as something other than a count, e.g. (n) => `${n}%` for a weekly rate. Replaces `unit`. */
  format?: (value: number) => string;
  /** Start the value axis here instead of 0, e.g. 80 for a rate that lives between 80 and 100. Captioned. */
  min?: number;
}) {
  if (data.length === 0) return null;
  const total = kind === "flow" ? data.reduce((sum, row) => sum + row.count, 0) : data[data.length - 1].count;
  const show = (value: number) => (format ? format(value) : `${formatCount(value)} ${value === 1 ? unit.replace(/s$/, "") : unit}`);
  const first = data[0].date;
  const last = data[data.length - 1].date;
  return (
    <figure className="m-0 text-ink">
      <div className="flex items-baseline justify-between gap-3 text-12 text-muted">
        <span>
          {formatDay(first)} to {formatDay(last)}
        </span>
        <span className="tabular-nums">
          {kind === "level" ? "now " : ""}
          {show(total)}
        </span>
      </div>
      <div aria-hidden className="mt-1 w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 6, right: 6, bottom: 2, left: 6 }} accessibilityLayer={false}>
            <XAxis dataKey="date" hide />
            <YAxis hide domain={[min ?? 0, (max: number) => Math.max((min ?? 0) + 1, max)]} allowDecimals={false} />
            <Tooltip
              cursor={{ stroke: "var(--text-muted)", strokeWidth: 1 }}
              isAnimationActive={false}
              content={({ active, payload }) => {
                const row = active ? (payload?.[0]?.payload as DayCount | undefined) : undefined;
                return row ? <TipBox title={formatDay(row.date)} value={show(row.count)} /> : null;
              }}
            />
            <Line
              type="monotone"
              dataKey="count"
              stroke={toneColor[tone]}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, fill: "currentColor", stroke: "var(--bg-panel)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div aria-hidden className="h-px w-full bg-[var(--text-muted)] opacity-60" />
      {min !== undefined ? <p className="mt-1 text-11 text-muted">Scale starts at {show(min)}</p> : null}
      <div className="sr-only">
        <table>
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
              <td>{show(row.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
        </div>
    </figure>
  );
}

export function StatusPill({ state, label }: { state: "up" | "down"; label?: string }) {
  const up = state === "up";
  const word = up ? "Running" : "Down";
  return (
    <span
      className="inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full border border-line px-2.5 text-12 font-medium text-ink"
      aria-label={label ? `${label}: ${word}` : undefined}
    >
      <span className={up ? "size-1.5 rounded-full bg-success" : "size-1.5 rounded-full bg-danger"} aria-hidden />
      {word}
    </span>
  );
}

export type UptimeHour = "up" | "mixed" | "down" | "none";

const hourStyle: Record<UptimeHour, { bg: string; word: string }> = {
  up: { bg: "var(--chart-3)", word: "Up" },
  mixed: { bg: "var(--chart-6)", word: "Restarted" },
  down: { bg: "var(--chart-7)", word: "Down" },
  none: { bg: "var(--bg-soft)", word: "No check" },
};

/** 24 hourly cells, oldest first. Color carries meaning only; the legend and a hidden table carry the words. */
export function UptimeStrip({ hours, label }: { hours: UptimeHour[]; label: string }) {
  const used = (["up", "mixed", "down", "none"] as const).filter((state) => hours.includes(state));
  return (
    <div>
      <div aria-hidden className="flex h-5 gap-0.5">
        {hours.map((hour, index) => (
          <span key={index} className="min-w-0 flex-1 rounded-[3px]" style={{ background: hourStyle[hour].bg }} />
        ))}
      </div>
      <div aria-hidden className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-12 text-muted">
        <span>24 hours ago</span>
        <span className="ml-auto flex flex-wrap gap-x-3">
          {used.map((state) => (
            <span key={state} className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-[2px]" style={{ background: hourStyle[state].bg }} />
              {hourStyle[state].word}
            </span>
          ))}
        </span>
        <span>Now</span>
      </div>
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th>Hours ago</th>
              <th>State</th>
            </tr>
          </thead>
          <tbody>
            {hours.map((hour, index) => (
              <tr key={index}>
                <td>{24 - index}</td>
                <td>{hourStyle[hour].word}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export type StackSeries = { label: string; tone: ChartTone };
/** `href` makes the row label a link to that row's detail (e.g. the queue filtered to one age). */
export type StackRow = { label: string; values: number[]; href?: string };

/**
 * Horizontal stacked bars, one row per category (e.g. the review queue by age). Each segment is labelled
 * with its number and the legend names every series, so color is never the only signal.
 */
export function StackedBars({ rows, series, label, unit = "" }: { rows: StackRow[]; series: StackSeries[]; label: string; unit?: string }) {
  const max = Math.max(1, ...rows.map((row) => row.values.reduce((sum, value) => sum + value, 0)));
  const suffix = unit ? ` ${unit}` : "";
  return (
    <figure className="m-0">
      <div className="space-y-2.5">
        {rows.map((row) => {
          const total = row.values.reduce((sum, value) => sum + value, 0);
          return (
            <div key={row.label} className="grid grid-cols-[88px_1fr_32px] items-center gap-3 text-13">
              {row.href ? (
                <Link className="truncate text-secondary hover:text-ink hover:underline" href={row.href}>
                  {row.label}
                  <span className="sr-only">
                    , {formatCount(total)}
                    {suffix}
                  </span>
                </Link>
              ) : (
                <span aria-hidden className="truncate text-secondary">
                  {row.label}
                </span>
              )}
              {/* 2px surface gap between segments so adjacent fills never touch. */}
              <span aria-hidden className="flex h-5 gap-[2px] overflow-hidden rounded-[4px] bg-soft">
                {row.values.map((value, index) =>
                  value > 0 ? (
                    <span
                      key={series[index]?.label ?? index}
                      className="flex items-center justify-center text-12 font-semibold"
                      style={{
                        width: `${(value / max) * 100}%`,
                        background: toneColor[series[index]?.tone ?? "ink"],
                        // Measured: only indigo in light mode carries white text; every other segment needs near-black.
                        color: series[index]?.tone === "neutral" ? "var(--chart-1-ink)" : "var(--chart-label)",
                      }}
                    >
                      {value}
                    </span>
                  ) : null,
                )}
              </span>
              <span aria-hidden className="text-right font-medium tabular-nums">
                {total}
              </span>
            </div>
          );
        })}
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-12 text-secondary">
        {series.map((item) => (
          <span key={item.label} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: toneColor[item.tone] }} aria-hidden />
            {item.label}
          </span>
        ))}
      </figcaption>
      <div className="sr-only">
        <table>
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Row</th>
            {series.map((item) => (
              <th key={item.label} scope="col">
                {item.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              {row.values.map((value, index) => (
                <td key={series[index]?.label ?? index}>
                  {formatCount(value)}
                  {suffix}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
        </div>
    </figure>
  );
}
