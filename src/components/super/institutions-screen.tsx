"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { call } from "@/api/client";
import { Panel, Shell } from "@/components/shell";
import { schoolColumns } from "@/components/super/school-columns";
import { DataTable } from "@/components/ui";
import type { SchoolRow } from "@/server/super-overview";

export function InstitutionsScreen() {
  const router = useRouter();
  const query = useQuery({ queryKey: ["institutions"], queryFn: () => call<{ institutions: SchoolRow[] }>("/api/harness/institutions") });
  const now = query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toISOString() : new Date(0).toISOString();
  return (
    <Shell>
      <Panel title="Institutions" description="Every school on the platform. Open one to see what its admin sees.">
        <DataTable
          label="Institutions"
          rows={query.data?.institutions ?? []}
          columns={schoolColumns({ now, withCity: true })}
          rowKey={(row) => row.id}
          rowLabel={(row) => row.name}
          loading={query.isLoading}
          error={query.isError}
          onRetry={() => void query.refetch()}
          onRowOpen={(row) => router.push(`/super-admin/institutions/${row.id}`)}
          search={{ placeholder: "Search schools", text: (row) => `${row.name} ${row.city}` }}
          empty={{ title: "No schools yet", body: "Schools appear here once they are set up." }}
        />
      </Panel>
    </Shell>
  );
}
