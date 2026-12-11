"use client";

import { UserPlus } from "@phosphor-icons/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { call } from "@/api/client";
import { Frame, roleLabel } from "@/components/admin/frame";
import { useToast } from "@/components/providers";
import { Panel, useMe } from "@/components/shell";
import { Badge, Button, ConfirmDialog, DataTable, Drawer, Field, inputClass, Tabs, type Column } from "@/components/ui";
import type { PublicAccount } from "@/lib/domain";

/* Plan §5.5 People and D8: the school admin approves or declines their own school's sign-ups. */

type Tab = "active" | "pending" | "disabled";
type AdminRole = "faculty" | "institution_admin";

const inviteSchema = z.object({
  name: z.string().min(1, "Enter a name."),
  email: z.string().email("Enter an email."),
  role: z.enum(["faculty", "institution_admin"]),
  department: z.string().min(1, "Enter a department."),
});

function requested(at: string | undefined, now: number) {
  if (!at) return "Unknown";
  const hours = Math.floor((now - Date.parse(at)) / 3_600_000);
  if (hours < 1) return "Just now";
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

const person: Column<PublicAccount> = {
  key: "person",
  header: "Person",
  sortValue: (row) => row.name,
  cell: (row) => (
    <div className="min-w-0 text-right md:text-left">
      <p className="font-medium">{row.name}</p>
      <p className="mt-0.5 truncate text-12 text-muted">{row.email}</p>
    </div>
  ),
};

export function PeopleScreen({ initialTab }: { initialTab?: string }) {
  const query = useQuery({ queryKey: ["people"], queryFn: () => call<{ people: PublicAccount[] }>("/api/harness/people") });
  const client = useQueryClient();
  const toast = useToast();
  const me = useMe();
  const [tab, setTab] = useState<Tab>(initialTab === "pending" || initialTab === "disabled" ? initialTab : "active");
  const [roles, setRoles] = useState<Record<string, AdminRole>>({});
  const [decline, setDecline] = useState<PublicAccount | null>(null);
  const [disable, setDisable] = useState<PublicAccount | null>(null);
  const [reason, setReason] = useState("");
  const [inviting, setInviting] = useState(false);
  const now = query.dataUpdatedAt;
  const people = query.data?.people ?? [];
  const groups: Record<Tab, PublicAccount[]> = {
    active: people.filter((row) => row.status === "active"),
    pending: people.filter((row) => row.status === "pending"),
    disabled: people.filter((row) => row.status === "disabled" || row.status === "declined"),
  };
  const nameOf = (id: string) => people.find((row) => row.id === id)?.name ?? "the account";

  async function refresh() {
    await Promise.all([client.invalidateQueries({ queryKey: ["people"] }), client.invalidateQueries({ queryKey: ["counts"] }), client.invalidateQueries({ queryKey: ["admin-home"] })]);
  }

  const form = useForm<z.infer<typeof inviteSchema>>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { name: "", email: "", role: "faculty", department: "Science" },
  });
  const invite = useMutation({
    mutationFn: (values: z.infer<typeof inviteSchema>) => call("/api/harness/people", { method: "POST", body: values }),
    onSuccess: async (_result, values) => {
      toast.push(`Invited ${values.name}.`);
      form.reset();
      setInviting(false);
      await refresh();
    },
    onError: () => toast.push("Couldn't send the invite. Try again."),
  });

  const decide = useMutation({
    mutationFn: (body: { id: string; action: "approve" | "decline"; role?: AdminRole; reason?: string }) => call(`/api/harness/people/${body.id}/${body.action}`, { method: "POST", body }),
    onSuccess: async (_result, body) => {
      toast.push(body.action === "approve" ? `Approved ${nameOf(body.id)} as ${roleLabel(body.role ?? "faculty").toLowerCase()}.` : `Declined ${nameOf(body.id)}'s sign-up.`);
      setDecline(null);
      await refresh();
    },
    onError: (error) => {
      setDecline(null);
      toast.push(error.message);
    },
  });

  const status = useMutation({
    mutationFn: (body: { id: string; status: "active" | "disabled" }) => call(`/api/harness/people/${body.id}/status`, { method: "POST", body }),
    onSuccess: async (_result, body) => {
      toast.push(`${body.status === "disabled" ? "Disabled" : "Enabled"} ${nameOf(body.id)}.`);
      setDisable(null);
      await refresh();
    },
    onError: (error) => {
      setDisable(null);
      toast.push(error.message);
    },
  });

  const columns: Record<Tab, Column<PublicAccount>[]> = {
    active: [
      person,
      { key: "role", header: "Role", sortValue: (row) => row.role, cell: (row) => roleLabel(row.role) },
      { key: "department", header: "Department", sortValue: (row) => row.department, cell: (row) => row.department },
      {
        key: "action",
        header: "Access",
        cell: (row) =>
          row.id === me.data?.userId ? (
            <span className="text-12 text-muted">You</span>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setDisable(row)}>
              Disable<span className="sr-only"> {row.name}</span>
            </Button>
          ),
      },
    ],
    pending: [
      person,
      { key: "requested", header: "Requested", sortValue: (row) => row.requestedAt ?? "", cell: (row) => <span className="whitespace-nowrap text-secondary">{requested(row.requestedAt, now)}</span> },
      {
        key: "role",
        header: "Role",
        cell: (row) => (
          <select
            className={inputClass.replace("w-full", "w-44")}
            aria-label={`Role for ${row.name}`}
            value={roles[row.id] ?? "faculty"}
            onChange={(event) => setRoles((current) => ({ ...current, [row.id]: event.target.value as AdminRole }))}
          >
            <option value="faculty">Faculty</option>
            <option value="institution_admin">Institution admin</option>
          </select>
        ),
      },
      {
        key: "decision",
        header: "Decision",
        cell: (row) => (
          <span className="inline-flex gap-2">
            <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: row.id, action: "approve", role: roles[row.id] ?? "faculty" })}>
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
          </span>
        ),
      },
    ],
    disabled: [
      person,
      { key: "role", header: "Role", cell: (row) => roleLabel(row.role) },
      { key: "status", header: "Status", cell: (row) => <Badge tone={row.status === "declined" ? "danger" : "neutral"}>{row.status === "declined" ? "Sign-up declined" : "Disabled"}</Badge> },
      {
        key: "action",
        header: "Access",
        cell: (row) =>
          row.status === "disabled" ? (
            <Button variant="secondary" size="sm" disabled={status.isPending} onClick={() => status.mutate({ id: row.id, status: "active" })}>
              Enable<span className="sr-only"> {row.name}</span>
            </Button>
          ) : null,
      },
    ],
  };

  return (
    <Frame>
      <Panel
        title="People"
        description="Approve sign-ups and manage who can use Tabi at your school."
        action={
          <Button variant="secondary" onClick={() => setInviting(true)}>
            <UserPlus size={16} />
            Invite person
          </Button>
        }
      >
        <Tabs
          label="People"
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "active", label: "Active", count: groups.active.length },
            { key: "pending", label: "Pending", count: groups.pending.length, urgent: true },
            { key: "disabled", label: "Disabled", count: groups.disabled.length },
          ]}
        >
          <DataTable
            key={tab}
            label={`${tab[0].toUpperCase()}${tab.slice(1)} people`}
            rows={groups[tab]}
            columns={columns[tab]}
            rowKey={(row) => row.id}
            loading={query.isLoading}
            error={query.isError}
            onRetry={() => void query.refetch()}
            search={{ placeholder: "Search people", text: (row) => `${row.name} ${row.email} ${row.department}` }}
            empty={
              tab === "pending"
                ? { title: "No one is waiting", body: "New sign-ups for your school appear here." }
                : { title: tab === "active" ? "No one yet" : "No disabled accounts", body: tab === "active" ? "Invite your first teacher." : undefined }
            }
          />
        </Tabs>
        <p className="mt-3 text-12 text-muted">Only people at your school appear here. Other schools and super admins never show in this list.</p>

        <Drawer open={inviting} title="Invite person" onClose={() => setInviting(false)}>
          <form className="grid gap-4" onSubmit={form.handleSubmit((values) => invite.mutate(values))}>
            <Field label="Name" error={form.formState.errors.name?.message}>
              {(props) => <input {...props} {...form.register("name")} />}
            </Field>
            <Field label="Email" error={form.formState.errors.email?.message}>
              {(props) => <input {...props} type="email" {...form.register("email")} />}
            </Field>
            <Field label="Department" error={form.formState.errors.department?.message}>
              {(props) => <input {...props} {...form.register("department")} />}
            </Field>
            <Field label="Role">
              {(props) => (
                <select {...props} {...form.register("role")}>
                  <option value="faculty">Faculty</option>
                  <option value="institution_admin">Institution admin</option>
                </select>
              )}
            </Field>
            <Button type="submit" className="w-fit" loading={invite.isPending}>
              <UserPlus size={16} />
              Send invite
            </Button>
          </form>
        </Drawer>

        <ConfirmDialog
          open={Boolean(decline)}
          title={`Decline ${decline?.name}'s sign-up?`}
          body="They can't sign in, and the request moves to Disabled."
          confirmLabel="Decline sign-up"
          loading={decide.isPending}
          onCancel={() => setDecline(null)}
          onConfirm={() => decline && decide.mutate({ id: decline.id, action: "decline", reason })}
        >
          <Field label="Reason (optional)" hint="For example: please use your school email.">
            {(props) => <textarea {...props} className={`${inputClass} min-h-20 py-2`} value={reason} onChange={(event) => setReason(event.target.value)} />}
          </Field>
        </ConfirmDialog>
        <ConfirmDialog
          open={Boolean(disable)}
          title={`Disable ${disable?.name}?`}
          body="They can't sign in until you enable the account again. Their chats and boards stay."
          confirmLabel="Disable account"
          loading={status.isPending}
          onCancel={() => setDisable(null)}
          onConfirm={() => disable && status.mutate({ id: disable.id, status: "disabled" })}
        />
      </Panel>
    </Frame>
  );
}
