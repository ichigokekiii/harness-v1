"use client";

import { Archive, Check, Eye, Flag, Prohibit, TextT, UploadSimple, UserPlus, X } from "@phosphor-icons/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { call } from "@/api/client";
import { countPerDay, formatCount, RankedBars, Sparkline } from "@/components/charts";
import { useToast } from "@/components/providers";
import { Panel, Shell, StateMessage } from "@/components/shell";
import type { AuditEvent, LibraryDocument, PublicAccount, QueueItem, Ticket } from "@/lib/domain";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <Shell>
      {/* Restrained first-mount row entrance for admin lists. Scoped here (not globals.css,
          which another agent owns) and skipped entirely under prefers-reduced-motion. */}
      <style>{`
        @keyframes harness-row-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
        .harness-row-in { animation: harness-row-in 160ms ease-out both; }
        @media (prefers-reduced-motion: reduce) { .harness-row-in { animation: none; } }
      `}</style>
      {children}
    </Shell>
  );
}

/** Tracks which ids have already been rendered once, so refetches/polling don't replay the entrance. */
function useRowEntrance<T extends string>(ids: T[]) {
  const seen = useRef<Set<T>>(new Set());
  const isFirstSeen = (id: T) => !seen.current.has(id);
  useEffect(() => {
    ids.forEach((id) => seen.current.add(id));
  }, [ids]);
  return isFirstSeen;
}

const field = "mt-1.5 h-10 w-full rounded-lg border border-line bg-root px-3 text-14";
const labelClass = "block text-13 font-medium text-secondary";
const quietButton = "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-13 text-secondary hover:bg-soft hover:text-ink disabled:opacity-60";

const schoolName: Record<string, string> = {
  "inst-sample": "Sample Academy",
  "inst-north": "North Demo School",
};

const roleLabels: Record<string, string> = {
  faculty: "Faculty",
  institution_admin: "Institution admin",
  super_admin: "Super admin",
};

function roleLabel(role: string) {
  return roleLabels[role] ?? role;
}

function withRoleLabels(text: string) {
  return text.replace(/\b(institution_admin|super_admin|faculty)\b/g, (slug) => roleLabel(slug).toLowerCase());
}

const scopeLabels: Record<string, string> = { institution: "Institution", department: "Department", personal: "Personal", private: "Private" };

function plainLabel(value: string) {
  return scopeLabels[value] ?? value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");
}

const samplePages: Record<string, string> = {
  "queue-worksheet": "/samples/queue-worksheet.svg",
  "queue-share": "/samples/queue-share.svg",
};

function needsPerson(item: QueueItem) {
  return item.status === "needs_transcription" || item.handwritten || item.confidence < 70;
}

function queueStatus(item: QueueItem) {
  if (item.status === "approved") return "Approved";
  if (item.status === "rejected") return "Rejected";
  if (needsPerson(item)) return "Needs a person";
  return "Needs review";
}

function documentStatus(status: LibraryDocument["status"]) {
  if (status === "approved") return "Approved";
  if (status === "pending") return "Waiting";
  if (status === "rejected") return "Rejected";
  if (status === "superseded") return "Removed from search";
  return status;
}

export function AuditLine({ event, school }: { event: AuditEvent; school?: string }) {
  const when = new Date(event.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <li className="px-4 py-3.5 text-14 leading-6 text-secondary">
      <span className="font-medium text-ink">{event.actor}</span> · {event.action} · {withRoleLabels(event.detail)}
      <p className="mt-1 text-12 text-muted">{school ? `${school} · ${when}` : when}</p>
    </li>
  );
}

export function QueueScreen() {
  const query = useQuery({ queryKey: ["queue"], queryFn: () => call<{ items: QueueItem[] }>("/api/harness/queue") });
  const toast = useToast();
  const upload = useMutation({
    mutationFn: (file: File) => call("/api/harness/queue/upload", { method: "POST", body: { name: file.name, mime: file.type } }),
    onSuccess: (_result, file) => {
      toast.push(`Uploaded ${file.name}. It is waiting for review.`);
      void query.refetch();
    },
  });
  const items = [...(query.data?.items ?? [])].sort((a, b) => Number(needsPerson(b)) - Number(needsPerson(a)));
  const personCount = items.filter((item) => queueStatus(item) === "Needs a person").length;
  const reviewCount = items.filter((item) => queueStatus(item) === "Needs review").length;
  const isFirstSeen = useRowEntrance(items.map((item) => item.id));
  return (
    <Frame>
      <Panel
        title="OCR review"
        action={
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-ink">
            <UploadSimple size={16} />
            Upload document
            <input className="sr-only" aria-label="Upload document" type="file" disabled={upload.isPending} onChange={(event) => event.target.files?.[0] && upload.mutate(event.target.files[0])} />
          </label>
        }
      >
        <p className="mb-6 text-14 text-secondary">Scans wait here until you approve the reading. Open a row to compare the page and the text.</p>
        {upload.isError ? <p className="mb-4 text-14 text-danger" role="alert">{upload.error.message}</p> : null}
        {query.isLoading ? <p className="text-14 text-muted" role="status">Loading the queue</p> : null}
        {query.isError ? <StateMessage title="Queue unavailable" body="Try again." onRetry={() => void query.refetch()} /> : null}
        {!query.isLoading && !query.isError && items.length === 0 ? <StateMessage title="Nothing to review" body="New scans and faculty shares wait here until you approve the reading." /> : null}
        {items.length > 0 ? (
          <p className="mb-4 text-14 text-secondary tabular-nums">
            <span className="font-medium text-ink">{formatCount(personCount)}</span> need a person ·{" "}
            <span className="font-medium text-ink">{formatCount(reviewCount)}</span> ready for a quick review
          </p>
        ) : null}
        {items.length > 0 ? (
          <ul className="divide-y divide-line rounded-panel bg-panel shadow-resting md:hidden">
            {items.map((item, index) => (
              <li
                key={item.id}
                className={`flex items-center justify-between gap-3 px-4 py-3.5 transition-shadow hover:z-10 hover:rounded-lg hover:shadow-hover ${isFirstSeen(item.id) ? "harness-row-in" : ""}`}
                style={isFirstSeen(item.id) ? { animationDelay: `${Math.min(index * 25, 120)}ms` } : undefined}
              >
                <div className="min-w-0">
                  <Link className="text-14 font-medium" href={`/admin/queue/${item.id}`}>{item.title}</Link>
                  <p className="mt-1 text-13 text-muted">
                    {item.confidence}% · {item.handwritten ? "Handwritten" : "Typed"} · {queueStatus(item)}
                  </p>
                </div>
                <Link className="inline-flex h-8 shrink-0 items-center rounded-full bg-primary px-3 text-13 font-medium text-primary-ink" href={`/admin/queue/${item.id}`} aria-label={`Review ${item.title}`}>Review</Link>
              </li>
            ))}
          </ul>
        ) : null}
        {items.length > 0 ? (
          <div className="mt-6 hidden overflow-x-auto rounded-panel bg-panel shadow-resting md:block">
            <table className="w-full min-w-[720px] text-left text-14">
              <thead className="text-12 text-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">Document</th>
                  <th className="px-4 py-3 font-medium">Confidence</th>
                  <th className="px-4 py-3 font-medium">Handwritten</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Source</th>
                  <th className="px-4 py-3 font-medium"><span className="sr-only">Review</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, index) => (
                  <tr
                    key={item.id}
                    className={`border-t border-line transition-shadow hover:relative hover:z-10 hover:shadow-hover ${isFirstSeen(item.id) ? "harness-row-in" : ""}`}
                    style={isFirstSeen(item.id) ? { animationDelay: `${Math.min(index * 25, 120)}ms` } : undefined}
                  >
                    <td className="px-4 py-3.5">
                      <Link className="font-medium hover:underline" href={`/admin/queue/${item.id}`}>
                        {item.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3.5 tabular-nums">
                      <span className="mr-2">{item.confidence}%</span>
                      <span className="inline-block h-1 w-16 rounded-full bg-soft align-middle">
                        <span className="block h-1 rounded-full bg-ink" style={{ width: `${item.confidence}%` }} />
                      </span>
                    </td>
                    <td className="px-4 py-3.5">{item.handwritten ? "Handwritten" : "Typed"}</td>
                    <td className="px-4 py-3.5">{queueStatus(item)}</td>
                    <td className="px-4 py-3.5 text-secondary">{item.source === "faculty_share" ? "Faculty share" : "Upload"}</td>
                    <td className="px-4 py-3.5">
                      <Link className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-13 font-medium text-primary-ink" href={`/admin/queue/${item.id}`}>Review</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {items.length > 0 ? <p className="mt-3 text-12 text-muted">Confidence is a sample score until OCR runs on a real scan.</p> : null}
      </Panel>
    </Frame>
  );
}

const reviewSchema = z.object({
  subject: z.string().min(1),
  grade: z.string().min(1),
  type: z.string().min(1),
  department: z.string().min(1),
  visibility: z.enum(["department", "institution"]),
  ocrText: z.string(),
});

export function ReviewScreen({ id }: { id: string }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["queue", id], queryFn: () => call<{ item: QueueItem }>(`/api/harness/queue/${id}`) });
  const item = query.data?.item;
  const toast = useToast();
  const form = useForm<z.infer<typeof reviewSchema>>({
    resolver: zodResolver(reviewSchema),
    values: item
      ? { ...item.metadata, ocrText: item.ocrText && item.ocrText !== item.title ? item.ocrText : "" }
      : { subject: "", grade: "", type: "", department: "", visibility: "department", ocrText: "" },
  });
  const review = useMutation({
    mutationFn: (action: "approve" | "reject" | "needs_transcription") =>
      call(`/api/harness/queue/${id}/review`, {
        method: "POST",
        body: { action, ocrText: form.getValues("ocrText"), metadata: form.getValues() },
      }),
    onSuccess: async (_result, action) => {
      const title = item?.title ?? "the scan";
      toast.push(
        action === "approve" ? `Approved ${title}.` : action === "reject" ? `Rejected ${title}.` : `Marked ${title} as needing transcription.`,
      );
      await client.invalidateQueries({ queryKey: ["queue"] });
      await query.refetch();
    },
  });
  return (
    <Frame>
      <Panel title={item?.title ?? "OCR review"}>
        <Link className="mb-4 inline-flex text-14 text-secondary hover:text-ink" href="/admin/queue">Back to OCR review</Link>
        {query.isLoading ? <p className="text-14 text-muted" role="status">Loading the scan</p> : null}
        {query.isError ? <StateMessage title="Scan missing" body="It may have moved." /> : null}
        {item ? (
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <figure className="min-w-0 rounded-panel bg-panel p-3 shadow-resting">
              {/* eslint-disable-next-line @next/next/no-img-element -- static sample SVG, no optimisation needed */}
              <img
                className="block aspect-[17/22] w-full rounded-lg bg-soft object-contain"
                src={samplePages[item.id] ?? "/samples/page-generic.svg"}
                alt={
                  samplePages[item.id]
                    ? `Sample scan of page ${item.page}, ${item.handwritten ? "handwritten" : "typed"}: ${item.scanLines.join(". ")}`
                    : `Placeholder page for ${item.title}. No scan image is stored yet.`
                }
              />
              <figcaption className="mt-2 text-12 text-muted">
                Page image · page {item.page} of {item.pageCount} · {item.handwritten ? "Handwritten" : "Typed"} · {item.confidence}% sample score
              </figcaption>
            </figure>
            <form className="space-y-4 rounded-panel bg-panel p-5 shadow-resting" onSubmit={(event) => event.preventDefault()}>
              <p className="text-13 font-medium text-ink">OCR review · {queueStatus(item)}</p>
              <label className={labelClass}>
                Extracted text
                <textarea className="mt-1.5 min-h-40 w-full rounded-lg border border-line bg-root px-3 py-2.5 text-14 leading-6" placeholder="Not read yet" {...form.register("ocrText")} />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                {(["subject", "grade", "type", "department"] as const).map((name) => (
                  <label key={name} className={`${labelClass} capitalize`}>
                    {name}
                    <input className={field} placeholder="Not detected" {...form.register(name)} />
                  </label>
                ))}
              </div>
              <label className={labelClass}>
                Visibility
                <select className={field} {...form.register("visibility")}>
                  <option value="department">Department</option>
                  <option value="institution">Institution</option>
                </select>
              </label>
              <div className="flex flex-wrap gap-2 pt-1">
                <button className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-ink disabled:opacity-60" type="button" disabled={review.isPending} onClick={() => review.mutate("approve")}>
                  <Check size={16} />
                  Approve
                </button>
                <button className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-4 text-sm disabled:opacity-60" type="button" disabled={review.isPending} onClick={() => review.mutate("needs_transcription")}>
                  <TextT size={16} />
                  Needs transcription
                </button>
                <button className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-danger px-4 text-sm font-medium text-danger-ink disabled:opacity-60" type="button" disabled={review.isPending} onClick={() => review.mutate("reject")}>
                  <X size={16} />
                  Reject
                </button>
              </div>
              {review.isSuccess ? <p className="mt-3 text-sm" role="status">Status is now {query.data?.item.status.replaceAll("_", " ")}.</p> : null}
              {review.isError ? <p className="mt-3 text-sm text-danger">{review.error.message}</p> : null}
            </form>
          </div>
        ) : null}
      </Panel>
    </Frame>
  );
}

export function DocumentsScreen() {
  const query = useQuery({ queryKey: ["documents"], queryFn: () => call<{ documents: LibraryDocument[] }>("/api/harness/documents") });
  const toast = useToast();
  const update = useMutation({
    mutationFn: (body: { id: string; status?: string; visibility?: string }) =>
      call(`/api/harness/documents/${body.id}`, { method: "POST", body }),
    onSuccess: (_result, body) => {
      const title = query.data?.documents.find((doc) => doc.id === body.id)?.title ?? "the document";
      toast.push(body.status === "superseded" ? `Removed ${title} from search.` : `Made ${title} visible to the ${body.visibility === "institution" ? "institution" : "department"}.`);
      void query.refetch();
    },
    onError: () => toast.push("Couldn't update the document. Try again."),
  });
  const docs = query.data?.documents ?? [];
  const approvedCount = docs.filter((doc) => doc.status === "approved").length;
  const waitingCount = docs.filter((doc) => doc.status === "pending").length;
  const removedCount = docs.filter((doc) => doc.status === "superseded" || doc.status === "rejected").length;
  const isFirstSeen = useRowEntrance(docs.map((doc) => doc.id));
  return (
    <Frame>
      <Panel title="Documents">
        {query.isLoading ? <p className="text-14 text-muted" role="status">Loading documents</p> : null}
        {query.isError ? <StateMessage title="Documents unavailable" body="Try again." onRetry={() => void query.refetch()} /> : null}
        {!query.isLoading && !query.isError && docs.length === 0 ? <StateMessage title="No documents yet" body="Scans you approve in OCR review show up here." /> : null}
        {docs.length > 0 ? (
          <p className="mb-4 text-14 text-secondary tabular-nums">
            <span className="font-medium text-ink">{formatCount(approvedCount)}</span> approved ·{" "}
            <span className="font-medium text-ink">{formatCount(waitingCount)}</span> waiting ·{" "}
            <span className="font-medium text-ink">{formatCount(removedCount)}</span> removed from search
          </p>
        ) : null}
        {docs.some((doc) => doc.status === "approved") ? (
          <p className="mb-4 text-14 text-secondary" role="note">Approved documents are not searchable yet. Search turns on once the index is connected.</p>
        ) : null}
        {docs.length > 0 ? (
          <ul className="divide-y divide-line rounded-panel bg-panel shadow-resting">
            {docs.map((doc, index) => (
              <li
                id={doc.id}
                key={doc.id}
                className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3.5 transition-shadow hover:z-10 hover:rounded-lg hover:shadow-hover ${isFirstSeen(doc.id) ? "harness-row-in" : ""}`}
                style={isFirstSeen(doc.id) ? { animationDelay: `${Math.min(index * 25, 120)}ms` } : undefined}
              >
                <div className="min-w-0">
                  <p className="truncate text-14 font-medium">{doc.title}</p>
                  <p className="mt-0.5 text-12 text-muted">
                    Scope: {plainLabel(doc.scope)} · Visible to: {plainLabel(doc.visibility)} · {documentStatus(doc.status)} · v{doc.version}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button className={quietButton} type="button" disabled={update.isPending} onClick={() => update.mutate({ id: doc.id, visibility: doc.visibility === "institution" ? "department" : "institution" })}>
                    <Eye size={15} />
                    Toggle visibility
                  </button>
                  {doc.status === "superseded" ? null : (
                    <button className={quietButton} type="button" disabled={update.isPending} onClick={() => update.mutate({ id: doc.id, status: "superseded" })}>
                      <Flag size={15} />
                      Remove from search
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
    </Frame>
  );
}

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

export function TicketsScreen() {
  const query = useQuery({ queryKey: ["tickets"], queryFn: () => call<{ tickets: Ticket[] }>("/api/harness/tickets") });
  const toast = useToast();
  const resolve = useMutation({
    mutationFn: (body: { id: string; action: "approve" | "dismiss" }) => call(`/api/harness/tickets/${body.id}/resolve`, { method: "POST", body }),
    onSuccess: (_result, body) => {
      const ticket = query.data?.tickets.find((item) => item.id === body.id);
      toast.push(
        body.action === "approve"
          ? `Retired ${ticket?.title.replace(/^Retire /, "") ?? "the document"}.`
          : ticket?.kind === "retirement"
            ? "Dismissed the retirement request."
            : "Closed the ticket.",
      );
      void query.refetch();
    },
  });
  const tickets = query.data?.tickets ?? [];
  const openCount = tickets.filter((ticket) => ticket.status === "open").length;
  const resolvedCount = tickets.filter((ticket) => ticket.status !== "open").length;
  const isFirstSeen = useRowEntrance(tickets.map((ticket) => ticket.id));
  return (
    <Frame>
      <Panel title="Tickets">
        {query.isLoading ? <p className="text-14 text-muted" role="status">Loading tickets</p> : null}
        {query.isError ? <StateMessage title="Tickets unavailable" body="Try again." onRetry={() => void query.refetch()} /> : null}
        {!query.isLoading && !query.isError && tickets.length === 0 ? <StateMessage title="No open tickets" body="Missing-document reports and retirement requests from faculty show up here." /> : null}
        {resolve.isError ? <p className="mb-4 text-14 text-danger" role="alert">{resolve.error.message}</p> : null}
        {tickets.length > 0 ? (
          <p className="mb-4 text-14 text-secondary tabular-nums">
            <span className="font-medium text-ink">{formatCount(openCount)}</span> open ·{" "}
            <span className="font-medium text-ink">{formatCount(resolvedCount)}</span> resolved
          </p>
        ) : null}
        {tickets.length > 0 ? (
          <ul className="divide-y divide-line rounded-panel bg-panel shadow-resting">
            {tickets.map((ticket, index) => (
              <li
                key={ticket.id}
                className={`px-4 py-4 transition-shadow hover:z-10 hover:rounded-lg hover:shadow-hover ${isFirstSeen(ticket.id) ? "harness-row-in" : ""}`}
                style={isFirstSeen(ticket.id) ? { animationDelay: `${Math.min(index * 25, 120)}ms` } : undefined}
              >
                {ticket.documentId ? (
                  <Link className="text-14 font-medium hover:underline" href={`/admin/documents#${ticket.documentId}`}>{ticket.title}</Link>
                ) : (
                  <p className="text-14 font-medium">{ticket.title}</p>
                )}
                <p className="mt-1 text-14 leading-6 text-secondary">{ticket.detail}</p>
                <p className="mt-1 text-12 text-muted">
                  {ticket.kind === "retirement" ? "Retirement request" : "Missing document"} · {ticket.status === "open" ? "Open" : "Closed"} · from {ticket.openedBy}
                </p>
                {ticket.status === "open" && ticket.kind === "retirement" ? (
                  <div className="mt-3 flex gap-2">
                    <button className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 text-13 font-medium text-primary-ink disabled:opacity-60" type="button" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: ticket.id, action: "approve" })}>
                      <Archive size={15} />
                      Retire
                    </button>
                    <button className={quietButton} type="button" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: ticket.id, action: "dismiss" })}>
                      <X size={15} />
                      Dismiss
                    </button>
                  </div>
                ) : null}
                {ticket.status === "open" && ticket.kind === "missing_document" ? (
                  <div className="mt-3 flex gap-2">
                    <button className={quietButton} type="button" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: ticket.id, action: "dismiss" })}>
                      <X size={15} />
                      Close
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
    </Frame>
  );
}

export function ActivityScreen() {
  const query = useQuery({
    queryKey: ["activity"],
    queryFn: () => call<{ activity: { asked: { label: string; count: number }[]; opened: { title: string; count: number }[] }; recent: AuditEvent[] }>("/api/harness/activity"),
  });
  const data = query.data;
  return (
    <Frame>
      <Panel title="Activity">
        {query.isLoading ? <p className="text-14 text-muted" role="status">Loading activity</p> : null}
        {data ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-panel bg-panel p-6 shadow-resting">
              <h2 className="mb-5 text-lg font-semibold">Words people asked</h2>
              <RankedBars label="Words people asked" unit="asks" rows={data.activity.asked.map((item) => ({ label: item.label, value: item.count }))} />
            </section>
            <section className="rounded-panel bg-panel p-6 shadow-resting">
              <h2 className="text-lg font-semibold">Pages opened</h2>
              <p className="mb-5 mt-0.5 text-12 text-muted">Sample counts, not tracked yet</p>
              <RankedBars label="Pages opened (sample counts)" unit="opens" rows={data.activity.opened.map((item) => ({ label: item.title, value: item.count }))} />
            </section>
          </div>
        ) : null}
        {data && data.recent.length > 0 ? (
          <section className="mt-8 rounded-panel bg-panel p-6 shadow-resting">
            <h2 className="mb-5 text-lg font-semibold">Recent events, last 7 days</h2>
            <Sparkline label="Recent audit events per day, last 7 days" data={countPerDay(data.recent.map((item) => item.at))} />
          </section>
        ) : null}
        {data && data.recent.length > 0 ? (
          <ul className="mt-4 divide-y divide-line rounded-panel bg-panel shadow-resting">
            {data.recent.map((item) => (
              <AuditLine key={item.id} event={item} />
            ))}
          </ul>
        ) : null}
      </Panel>
    </Frame>
  );
}

export function AuditScreen({ scope }: { scope: "admin" | "super" }) {
  const [q, setQ] = useState("");
  const query = useQuery({
    queryKey: ["audit", scope, q],
    queryFn: () => call<{ events: AuditEvent[] }>(`/api/harness/audit?q=${encodeURIComponent(q)}`),
  });
  return (
    <Frame>
      <Panel title="Audit">
        <label className={`${labelClass} mb-6 max-w-md`}>
          Filter
          <input className={field} value={q} onChange={(event) => setQ(event.target.value)} />
        </label>
        {(query.data?.events.length ?? 0) === 0 && !query.isLoading ? <StateMessage title="No events" body="Try a different filter." /> : null}
        {(query.data?.events.length ?? 0) > 0 ? (
          <section className="mb-6 rounded-panel bg-panel p-6 shadow-resting">
            <h2 className="mb-5 text-lg font-semibold">{q ? "Matching events, last 7 days" : "Events, last 7 days"}</h2>
            <Sparkline label="Audit events per day, last 7 days" data={countPerDay((query.data?.events ?? []).map((event) => event.at))} />
          </section>
        ) : null}
        {(query.data?.events.length ?? 0) > 0 ? (
          <ul className="divide-y divide-line rounded-panel bg-panel shadow-resting">
            {query.data?.events.map((event) => (
              <AuditLine key={event.id} event={event} school={scope === "super" ? schoolName[event.institutionId] ?? event.institutionId : undefined} />
            ))}
          </ul>
        ) : null}
      </Panel>
    </Frame>
  );
}
