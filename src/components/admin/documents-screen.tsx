"use client";

import { Eye, Flag } from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { call } from "@/api/client";
import { formatCount } from "@/components/charts";
import { useToast } from "@/components/providers";
import { Panel, StateMessage } from "@/components/shell";
import type { LibraryDocument } from "@/lib/domain";
import { Frame, useRowEntrance, quietButton, plainLabel, documentStatus } from "@/components/admin/frame";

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
