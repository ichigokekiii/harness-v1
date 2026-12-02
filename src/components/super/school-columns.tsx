"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Sparkline } from "@/components/charts";
import { Badge, type Column } from "@/components/ui";
import { flagLabel } from "@/lib/school-status";
import type { SchoolRow } from "@/server/super-overview";

/* The school columns the Overview and Institutions share, so the two tables cannot disagree. */

/** The table renders a phone card and a table row for every school and hides one with CSS. A chart in the hidden one has no width, so mount it only when it can be seen. */
function WhenVisible({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const watch = new ResizeObserver(() => setShown(element.offsetWidth > 0));
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={box} className="min-h-8 min-w-24">
      {shown ? children : null}
    </div>
  );
}

function seen(at: string | null, now: string) {
  if (!at) return "Never";
  const hours = Math.floor((Date.parse(now) - Date.parse(at)) / 3_600_000);
  if (hours < 1) return "Just now";
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function schoolColumns({ now, withCity }: { now: string; withCity: boolean }): Column<SchoolRow>[] {
  return [
    {
      key: "school",
      header: "School",
      sortValue: (row) => row.name,
      cell: (row) => (
        <div className="min-w-0 text-right md:text-left">
          <Link className="font-medium underline-offset-4 hover:underline" href={`/super-admin/institutions/${row.id}`}>
            {row.name}
          </Link>
          {withCity ? <p className="mt-0.5 text-12 text-muted">{row.city}</p> : null}
        </div>
      ),
    },
    {
      key: "waiting",
      header: "Waiting",
      sortValue: (row) => row.waiting.total,
      cell: (row) => (
        <span className={row.flags.some((flag) => flag.kind === "oldest_page") ? "text-danger" : undefined}>
          <span className="font-medium tabular-nums">{row.waiting.total}</span>
          {row.waiting.oldestDays !== null ? <span className="text-12 text-muted"> (oldest {row.waiting.oldestDays} {row.waiting.oldestDays === 1 ? "day" : "days"})</span> : null}
        </span>
      ),
    },
    {
      key: "answered",
      header: "Answered",
      sortValue: (row) => row.answered.percent ?? -1,
      cell: (row) => (
        <span className={row.flags.some((flag) => flag.kind === "answer_rate_low") ? "text-danger" : undefined}>
          {row.answered.percent === null ? "None yet" : `${row.answered.percent}%`}
        </span>
      ),
    },
    { key: "teachers", header: "Active teachers", sortValue: (row) => row.teachers.active, cell: (row) => <span className="tabular-nums">{row.teachers.active} of {row.teachers.total}</span> },
    { key: "tickets", header: "Open tickets", sortValue: (row) => row.openTickets, cell: (row) => <span className="tabular-nums">{row.openTickets}</span> },
    {
      key: "admin",
      header: "Admin last seen",
      sortValue: (row) => row.adminLastSeen ?? "",
      cell: (row) => <span className={row.flags.some((flag) => flag.kind === "admin_inactive") ? "text-danger" : undefined}>{seen(row.adminLastSeen, now)}</span>,
    },
    {
      key: "questions",
      header: "Questions, 8 weeks",
      cell: (row) => (
        <WhenVisible>
          <Sparkline data={row.questionsWeekly} unit="questions" tone="neutral" height={32} label={`${row.name}: questions per week`} />
        </WhenVisible>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <span className="inline-flex flex-wrap justify-end gap-1.5 md:justify-start">
          {row.flags.length ? row.flags.map((flag) => <Badge key={flag.kind} tone="danger">{flagLabel(flag)}</Badge>) : <Badge tone="success">OK</Badge>}
        </span>
      ),
    },
  ];
}
