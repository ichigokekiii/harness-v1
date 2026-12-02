"use client";

import { Check } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { call } from "@/api/client";
import { useToast } from "@/components/providers";
import { Panel, Shell, StateMessage } from "@/components/shell";
import type { PublicAccount } from "@/lib/domain";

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

