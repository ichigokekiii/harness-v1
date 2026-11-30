"use client";

import Link from "next/link";
import { Archive, X } from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { call } from "@/api/client";
import { formatCount } from "@/components/charts";
import { useToast } from "@/components/providers";
import { Panel, StateMessage } from "@/components/shell";
import type { Ticket } from "@/lib/domain";
import { Frame, useRowEntrance, quietButton } from "@/components/admin/frame";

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
