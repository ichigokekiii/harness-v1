"use client";

import { Check, Prohibit, UserPlus } from "@phosphor-icons/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { call } from "@/api/client";
import { formatCount } from "@/components/charts";
import { useToast } from "@/components/providers";
import { Panel } from "@/components/shell";
import type { PublicAccount } from "@/lib/domain";
import { Frame, field, labelClass, quietButton, roleLabel } from "@/components/admin/frame";

const inviteSchema = z.object({
  name: z.string().min(1, "Enter a name."),
  email: z.string().email("Enter an email."),
  role: z.enum(["faculty", "institution_admin"]),
  department: z.string().min(1, "Enter a department."),
});

export function PeopleScreen() {
  const query = useQuery({ queryKey: ["people"], queryFn: () => call<{ people: PublicAccount[] }>("/api/harness/people") });
  const client = useQueryClient();
  const form = useForm<z.infer<typeof inviteSchema>>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { name: "", email: "", role: "faculty", department: "Science" },
  });
  const toast = useToast();
  const invite = useMutation({
    mutationFn: (values: z.infer<typeof inviteSchema>) => call("/api/harness/people", { method: "POST", body: values }),
    onSuccess: async (_result, values) => {
      toast.push(`Invited ${values.name}.`);
      form.reset();
      await client.invalidateQueries({ queryKey: ["people"] });
    },
    onError: () => toast.push("Couldn't send the invite. Try again."),
  });
  const status = useMutation({
    mutationFn: (body: { id: string; status: "active" | "disabled" }) => call(`/api/harness/people/${body.id}/status`, { method: "POST", body }),
    onSuccess: (_result, body) => {
      const name = query.data?.people.find((person) => person.id === body.id)?.name ?? "the account";
      toast.push(`${body.status === "disabled" ? "Disabled" : "Enabled"} ${name}.`);
      void query.refetch();
    },
    onError: () => toast.push("Couldn't change access. Try again."),
  });
  const people = query.data?.people ?? [];
  const activeCount = people.filter((person) => person.status === "active").length;
  const disabledCount = people.filter((person) => person.status === "disabled").length;
  return (
    <Frame>
      <Panel title="People">
        {people.length > 0 ? (
          <p className="mb-4 text-14 text-secondary tabular-nums">
            <span className="font-medium text-ink">{formatCount(activeCount)}</span> active ·{" "}
            <span className="font-medium text-ink">{formatCount(disabledCount)}</span> disabled
          </p>
        ) : null}
        <form className="mb-6 grid gap-4 rounded-panel bg-panel p-5 shadow-resting sm:grid-cols-2" onSubmit={form.handleSubmit((values) => invite.mutate(values))}>
          <label className={labelClass}>Name<input className={field} {...form.register("name")} /></label>
          <label className={labelClass}>Email<input className={field} {...form.register("email")} /></label>
          <label className={labelClass}>Department<input className={field} {...form.register("department")} /></label>
          <label className={labelClass}>
            Role
            <select className={field} {...form.register("role")}>
              <option value="faculty">Faculty</option>
              <option value="institution_admin">Institution admin</option>
            </select>
          </label>
          {form.formState.errors.email ? <p className="text-13 text-danger sm:col-span-2">{form.formState.errors.email.message}</p> : null}
          <button className="inline-flex h-9 w-fit items-center gap-1.5 rounded-full bg-primary px-4 text-14 font-medium text-primary-ink disabled:opacity-60 sm:col-span-2" type="submit" disabled={invite.isPending}>
            <UserPlus size={16} />
            Invite
          </button>
        </form>
        <ul className="divide-y divide-line rounded-panel bg-panel shadow-resting">
          {people.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-shadow hover:z-10 hover:rounded-lg hover:shadow-hover">
              <div className="min-w-0">
                <p className="text-14 font-medium">{person.name}</p>
                <p className="mt-0.5 text-12 text-muted">
                  {roleLabel(person.role)} · {person.department} · {person.status === "pending" ? "Waiting" : person.status === "active" ? "On" : "Off"}
                </p>
              </div>
              {person.status === "pending" ? (
                <p className="text-13 text-muted">Waiting for approval</p>
              ) : (
                <button
                  className={quietButton}
                  type="button"
                  disabled={status.isPending}
                  onClick={() => status.mutate({ id: person.id, status: person.status === "active" ? "disabled" : "active" })}
                >
                  {person.status === "active" ? <Prohibit size={16} /> : <Check size={16} />}
                  {person.status === "active" ? "Disable" : "Enable"}
                </button>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </Frame>
  );
}
