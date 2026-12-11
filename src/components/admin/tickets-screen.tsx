"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { call } from "@/api/client";
import { Frame } from "@/components/admin/frame";
import { useToast } from "@/components/providers";
import { Panel } from "@/components/shell";
import { Badge, Button, buttonClass, ConfirmDialog, DataTable, Tabs, type Column } from "@/components/ui";
import type { Ticket } from "@/lib/domain";

/* Plan §5.5 Tickets: the ticket's kind decides its actions, and each ticket links to what started it. */

type Action = "approve" | "dismiss" | "close";

function age(at: string, now: number) {
  const days = Math.floor((now - Date.parse(at)) / 86_400_000);
  if (days < 1) return "today";
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function TicketsScreen({ kind }: { kind?: string }) {
  const client = useQueryClient();
  const toast = useToast();
  const query = useQuery({ queryKey: ["tickets"], queryFn: () => call<{ tickets: Ticket[] }>("/api/harness/tickets") });
  const [tab, setTab] = useState<"open" | "done">("open");
  const [retiring, setRetiring] = useState<Ticket | null>(null);
  const tickets = query.data?.tickets ?? [];
  const now = query.dataUpdatedAt;
  const groups = { open: tickets.filter((ticket) => ticket.status === "open"), done: tickets.filter((ticket) => ticket.status !== "open") };

  const resolve = useMutation({
    mutationFn: (body: { ticket: Ticket; action: Action }) => call(`/api/harness/tickets/${body.ticket.id}/resolve`, { method: "POST", body: { action: body.action } }),
    onSuccess: async (_result, { ticket, action }) => {
      toast.push(
        action === "approve"
          ? `Retired ${ticket.title.replace(/^Retire /, "")}. It is out of search and still listed in Documents.`
          : action === "dismiss"
            ? "Dismissed the retirement request."
            : `Closed ${ticket.title}.`,
      );
      setRetiring(null);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["tickets"] }),
        client.invalidateQueries({ queryKey: ["counts"] }),
        client.invalidateQueries({ queryKey: ["admin-home"] }),
        client.invalidateQueries({ queryKey: ["documents"] }),
      ]);
    },
    onError: (error) => {
      setRetiring(null);
      toast.push(error.message);
    },
  });

  const columns: Column<Ticket>[] = [
    {
      key: "ticket",
      header: "Ticket",
      sortValue: (ticket) => ticket.title,
      cell: (ticket) => (
        <div className="min-w-0 max-w-md text-right md:text-left">
          <p className="font-medium">{ticket.title}</p>
          <p className="mt-0.5 text-13 text-secondary">{ticket.detail}</p>
          {ticket.documentId ? (
            <Link className="mt-1 inline-block text-12 text-secondary hover:text-ink hover:underline" href={`/admin/documents?doc=${ticket.documentId}`}>
              Open the document →
            </Link>
          ) : ticket.question ? (
            <Link className="mt-1 inline-block text-12 text-secondary hover:text-ink hover:underline" href={`/admin/audit?q=${encodeURIComponent(ticket.question)}`}>
              See the question: {ticket.question} →
            </Link>
          ) : null}
        </div>
      ),
    },
    { key: "kind", header: "Kind", sortValue: (ticket) => ticket.kind, cell: (ticket) => <Badge tone={ticket.kind === "retirement" ? "warning" : "info"}>{ticket.kind === "retirement" ? "Retirement request" : "Missing document"}</Badge> },
    { key: "from", header: "From", sortValue: (ticket) => ticket.createdAt, cell: (ticket) => <span className="whitespace-nowrap text-secondary">{ticket.openedBy}, {age(ticket.createdAt, now)}</span> },
    {
      key: "actions",
      header: "Actions",
      cell: (ticket) =>
        ticket.status !== "open" ? (
          <Badge>Closed</Badge>
        ) : ticket.kind === "retirement" ? (
          <span className="inline-flex gap-2">
            <Button size="sm" onClick={() => setRetiring(ticket)}>
              Retire<span className="sr-only"> for {ticket.title}</span>
            </Button>
            <Button size="sm" variant="ghost" disabled={resolve.isPending} onClick={() => resolve.mutate({ ticket, action: "dismiss" })}>
              Dismiss<span className="sr-only"> {ticket.title}</span>
            </Button>
          </span>
        ) : (
          <span className="inline-flex gap-2">
            <Link className={buttonClass("secondary", "sm")} href={`/admin/queue?for=${ticket.id}`}>
              Upload document<span className="sr-only"> for {ticket.title}</span>
            </Link>
            <Button size="sm" variant="ghost" disabled={resolve.isPending} onClick={() => resolve.mutate({ ticket, action: "close" })}>
              Close<span className="sr-only"> {ticket.title}</span>
            </Button>
          </span>
        ),
    },
  ];

  return (
    <Frame>
      <Panel title="Tickets" description="Missing-document reports and retirement requests from faculty.">
        <Tabs
          label="Tickets"
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "open", label: "Open", count: groups.open.length, urgent: true },
            { key: "done", label: "Resolved", count: groups.done.length },
          ]}
        >
          <DataTable
            key={tab}
            label={tab === "open" ? "Open tickets" : "Resolved tickets"}
            rows={groups[tab]}
            columns={columns}
            rowKey={(ticket) => ticket.id}
            loading={query.isLoading}
            error={query.isError}
            onRetry={() => void query.refetch()}
            defaultSort={{ key: "from", dir: -1 }}
            search={{ placeholder: "Search tickets", text: (ticket) => `${ticket.title} ${ticket.detail} ${ticket.openedBy}` }}
            filters={[
              { label: "Missing document", test: (ticket) => ticket.kind === "missing_document" },
              { label: "Retirement request", test: (ticket) => ticket.kind === "retirement" },
            ]}
            initialFilter={kind === "retirement" ? "Retirement request" : kind === "missing_document" ? "Missing document" : undefined}
            empty={tab === "open" ? { title: "No open tickets", body: "Missing-document reports and retirement requests from faculty show up here." } : { title: "Nothing resolved yet" }}
          />
        </Tabs>
        <ConfirmDialog
          open={Boolean(retiring)}
          title={`${retiring?.title ?? "Retire the document"}?`}
          body="The document is removed from search. It stays listed in Documents, marked Removed from search, for the audit trail."
          confirmLabel="Retire document"
          loading={resolve.isPending}
          onCancel={() => setRetiring(null)}
          onConfirm={() => retiring && resolve.mutate({ ticket: retiring, action: "approve" })}
        />
      </Panel>
    </Frame>
  );
}
