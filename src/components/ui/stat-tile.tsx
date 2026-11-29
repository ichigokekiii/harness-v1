import Link from "next/link";
import { cn } from "@/lib/cn";

export type Delta = {
  /** e.g. "3 pages" or "3 pts" */
  text: string;
  direction: "up" | "down";
  /** Whether this change is good news. Colors follow good/bad, not up/down (plan §5.2 chart rules). */
  good: boolean;
  /** e.g. "vs last week" */
  context?: string;
};

/** KPI tile: label, value, a delta that is never color alone, an optional sparkline, and the whole tile links to its detail. */
export function StatTile({
  label,
  value,
  unit,
  delta,
  note,
  href,
  children,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  delta?: Delta;
  note?: React.ReactNode;
  href?: string;
  children?: React.ReactNode;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-13 text-secondary">{label}</p>
        {href ? <span className="text-13 text-muted" aria-hidden>→</span> : null}
      </div>
      <p className="mt-2 text-xl font-semibold tabular-nums">
        {value}
        {unit ? <span className="ml-1 text-14 font-normal text-secondary">{unit}</span> : null}
      </p>
      {delta ? (
        <p className={cn("mt-1 text-12 font-medium tabular-nums", delta.good ? "text-success" : "text-danger")}>
          {delta.direction === "up" ? "▲" : "▼"} {delta.text}, {delta.good ? "better" : "worse"}
          {delta.context ? <span className="font-normal text-muted"> {delta.context}</span> : null}
        </p>
      ) : null}
      {note ? <p className="mt-1 text-12 text-muted">{note}</p> : null}
      {children ? <div className="mt-3">{children}</div> : null}
    </>
  );
  const className = "block min-w-0 rounded-panel bg-panel p-5 shadow-resting";
  return href ? (
    <Link href={href} className={cn(className, "transition-shadow hover:shadow-hover")}>
      {body}
    </Link>
  ) : (
    <section className={className}>{body}</section>
  );
}
