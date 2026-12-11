"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { call } from "@/api/client";
import { useToast } from "@/components/providers";
import { Panel, Shell } from "@/components/shell";
import { Badge, Button, ConfirmDialog, DataTable, Drawer, Field, inputClass, RowMenu, Tabs, type Column } from "@/components/ui";
import type { PublicAccount } from "@/lib/domain";

/* Plan §6.3 and D8: the super admin can decide any school's sign-up, and is the only one who sees a sign-up with no school. */

type Role = "faculty" | "institution_admin";
type Tab = "none" | "all";
type School = { id: string; name: string };
type Choice = { account: PublicAccount; mode: "approve" | "move" };

function asked(at: string | undefined, now: number) {
  if (!at) return "Unknown";
  const hours = Math.floor((now - Date.parse(at)) / 3_600_000);
  if (hours < 1) return "Just now";
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function AccountsScreen() {
  const client = useQueryClient();
  const toast = useToast();
  const query = useQuery({
    queryKey: ["accounts"],
    queryFn: () => call<{ accounts: PublicAccount[]; schools: School[] }>("/api/harness/accounts"),
  });
  const [tab, setTab] = useState<Tab>("none");
  const [choice, setChoice] = useState<Choice | null>(null);
  const [school, setSchool] = useState("");
  const [role, setRole] = useState<Role>("faculty");
  const [decline, setDecline] = useState<PublicAccount | null>(null);
  const [reason, setReason] = useState("");
  const accounts = query.data?.accounts ?? [];
  const schools = query.data?.schools ?? [];
  const nameOfSchool = (id: string | null) => (id ? (schools.find((item) => item.id === id)?.name ?? "Unknown school") : null);
  const groups: Record<Tab, PublicAccount[]> = { none: accounts.filter((row) => row.institutionId === null), all: accounts };
  const now = query.dataUpdatedAt;

  async function refresh() {
    await Promise.all([client.invalidateQueries({ queryKey: ["accounts"] }), client.invalidateQueries({ queryKey: ["counts"] }), client.invalidateQueries({ queryKey: ["overview"] })]);
  }

  const decide = useMutation({
    mutationFn: (body: { id: string; action: "approve" | "decline" | "move"; institutionId?: string; role?: Role; reason?: string }) =>
      call(`/api/harness/accounts/${body.id}/${body.action}`, { method: "POST", body }),
    onSuccess: async (_result, body) => {
      const person = accounts.find((row) => row.id === body.id)?.name ?? "the sign-up";
      const place = nameOfSchool(body.institutionId ?? null) ?? "the school";
      toast.push(body.action === "approve" ? `Approved ${person} for ${place}.` : body.action === "move" ? `Moved ${person} to ${place}.` : `Declined ${person}'s sign-up.`);
      setChoice(null);
      setDecline(null);
      await refresh();
    },
    onError: async (error) => {
      setChoice(null);
      setDecline(null);
      toast.push(error.message);
      await refresh();
    },
  });

  function open(account: PublicAccount, mode: Choice["mode"]) {
    setSchool(account.institutionId ?? "");
    setRole(account.role === "institution_admin" ? "institution_admin" : "faculty");
    setChoice({ account, mode });
  }

  const columns: Column<PublicAccount>[] = [
    {
      key: "person",
      header: "Person",
      sortValue: (row) => row.name,
      cell: (row) => (
        <div className="min-w-0 text-right md:text-left">
          <p className="font-medium">{row.name}</p>
          <p className="mt-0.5 truncate text-12 text-muted">{row.email}</p>
        </div>
      ),
    },
    {
      key: "school",
      header: "School",
      sortValue: (row) => nameOfSchool(row.institutionId) ?? "",
      cell: (row) => (row.institutionId ? <Badge tone="neutral">{nameOfSchool(row.institutionId)}</Badge> : <Badge tone="warning">No school</Badge>),
    },
    { key: "role", header: "Asked to join as", cell: (row) => (row.role === "institution_admin" ? "Institution admin" : "Faculty") },
    { key: "asked", header: "Asked", sortValue: (row) => row.requestedAt ?? "", cell: (row) => <span className="whitespace-nowrap text-secondary">{asked(row.requestedAt, now)}</span> },
    {
      key: "decision",
      header: "Decision",
      cell: (row) => (
        <span className="inline-flex items-center gap-2">
          <Button
            size="sm"
            disabled={decide.isPending}
            onClick={() => (row.institutionId ? decide.mutate({ id: row.id, action: "approve", institutionId: row.institutionId, role: row.role === "institution_admin" ? "institution_admin" : "faculty" }) : open(row, "approve"))}
          >
            Approve<span className="sr-only"> {row.name}</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={decide.isPending}
            onClick={() => {
              setReason("");
              setDecline(row);
            }}
          >
            Decline<span className="sr-only"> {row.name}</span>
          </Button>
          <RowMenu label={`More for ${row.name}`} items={[{ label: "Change school or role", onSelect: () => open(row, "move") }]} />
        </span>
      ),
    },
  ];

  return (
    <Shell>
      <Panel title="Accounts" description="Sign-ups wait here until a school admin or you decide them.">
        <Tabs
          label="Accounts"
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "none", label: "No school", count: groups.none.length, urgent: true },
            { key: "all", label: "All pending", count: groups.all.length },
          ]}
        >
          <DataTable
            key={tab}
            label={tab === "none" ? "Sign-ups with no school" : "All pending sign-ups"}
            rows={groups[tab]}
            columns={columns}
            rowKey={(row) => row.id}
            loading={query.isLoading}
            error={query.isError}
            onRetry={() => void query.refetch()}
            search={{ placeholder: "Search sign-ups", text: (row) => `${row.name} ${row.email}` }}
            empty={{ title: "No one is waiting", body: "Sign-ups show up here until a school admin or you decide them." }}
          />

        </Tabs>
        <Drawer open={Boolean(choice)} title={choice?.mode === "move" ? "Change school or role" : `Approve ${choice?.account.name ?? ""}`} onClose={() => setChoice(null)}>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (choice) decide.mutate({ id: choice.account.id, action: choice.mode, institutionId: school, role });
            }}
          >
            <Field label="School" hint={choice?.mode === "move" ? "The sign-up stays pending and goes to that school's admin." : "They can sign in at this school once approved."}>
              {(props) => (
                <select {...props} className={inputClass} value={school} onChange={(event) => setSchool(event.target.value)}>
                  <option value="">Choose a school</option>
                  {schools.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Role">
              {(props) => (
                <select {...props} className={inputClass} value={role} onChange={(event) => setRole(event.target.value as Role)}>
                  <option value="faculty">Faculty</option>
                  <option value="institution_admin">Institution admin</option>
                </select>
              )}
            </Field>
            <Button type="submit" className="w-fit" loading={decide.isPending} disabled={!school}>
              {choice?.mode === "move" ? "Save" : "Approve"}
            </Button>
          </form>
        </Drawer>

        <ConfirmDialog
          open={Boolean(decline)}
          title={`Decline ${decline?.name}'s sign-up?`}
          body="They can't sign in, and the request leaves this list."
          confirmLabel="Decline sign-up"
          loading={decide.isPending}
          onCancel={() => setDecline(null)}
          onConfirm={() => decline && decide.mutate({ id: decline.id, action: "decline", reason })}
        >
          <Field label="Reason (optional)" hint="For example: please use your school email.">
            {(props) => <textarea {...props} className={`${inputClass} min-h-20 py-2`} value={reason} onChange={(event) => setReason(event.target.value)} />}
          </Field>
        </ConfirmDialog>
      </Panel>
    </Shell>
  );
}
