"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { call } from "@/api/client";
import { Bento, RangeSwitch, type HomeLinks } from "@/components/admin/home-screen";
import { Panel, Shell } from "@/components/shell";
import { ErrorState, Skeleton } from "@/components/ui";
import type { AdminHome, HomeRange } from "@/server/admin-home";
import type { SchoolRow } from "@/server/super-overview";

/** A school's detail is its own admin Home, read only. Audit links go to the super admin's Audit, filtered to this school. */
export function schoolLinks(id: string): HomeLinks {
  const audit = `/super-admin/audit?school=${id}`;
  return { actions: false, unanswered: `${audit}&show=unanswered`, notHelpful: `${audit}&show=not-helpful`, asked: `${audit}&action=ask`, opened: `${audit}&action=source_opened`, audit };
}

export function SchoolScreen({ id }: { id: string }) {
  const [days, setDays] = useState<HomeRange>(7);
  const query = useQuery({
    queryKey: ["institution", id, days],
    queryFn: () => call<{ school: SchoolRow; home: AdminHome }>(`/api/harness/institutions/${id}?days=${days}`),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  return (
    <Shell>
      <Panel
        title={data?.school.name ?? "School"}
        crumbs={[{ label: "Institutions", href: "/super-admin/institutions" }]}
        description={data ? `${data.school.city}. Read only: this is what the school's admin sees.` : undefined}
        action={<RangeSwitch value={days} onChange={setDays} />}
      >
        {query.isError ? <ErrorState title="School not found" onRetry={() => void query.refetch()} /> : null}
        {query.isLoading ? <Skeleton className="h-40 w-full" /> : null}
        {data ? <Bento data={data.home} links={schoolLinks(id)} /> : null}
      </Panel>
    </Shell>
  );
}
