"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { call } from "@/api/client";
import { Frame, plainLabel } from "@/components/admin/frame";
import { useToast } from "@/components/providers";
import { Panel } from "@/components/shell";
import { Badge, Button, ConfirmDialog, DataTable, Field, inputClass, RowMenu, type Column } from "@/components/ui";
import type { LibraryDocument } from "@/lib/domain";

/* Plan §5.5 Documents and PR 3. Destructive actions confirm first; Remove from search offers Undo. */

type Doc = LibraryDocument & { cited: number };
type Change = { id: string; visibility?: "department" | "institution"; searchable?: boolean; supersededBy?: string };
type Pending = { kind: "remove" | "delete" | "supersede" | "bulk"; docs: Doc[]; clear?: () => void } | null;

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export function documentStatus(doc: LibraryDocument, titleOf: (id: string) => string | undefined) {
  if (doc.status === "superseded") return doc.supersededBy ? { label: "Superseded", tone: "neutral" as const, note: `by ${titleOf(doc.supersededBy) ?? "a newer version"}` } : { label: "Removed from search", tone: "warning" as const };
  if (doc.status === "approved") return { label: "Approved", tone: "success" as const };
  if (doc.status === "pending") return { label: "Waiting", tone: "info" as const };
  return { label: "Rejected", tone: "danger" as const };
}

export function DocumentsScreen({ focus }: { focus?: string }) {
  const client = useQueryClient();
  const toast = useToast();
  const query = useQuery({ queryKey: ["documents"], queryFn: () => call<{ documents: Doc[] }>("/api/harness/documents") });
  const docs = query.data?.documents ?? [];
  const titleOf = (id: string) => docs.find((doc) => doc.id === id)?.title;
  const [pending, setPending] = useState<Pending>(null);
  const [replacement, setReplacement] = useState("");

  async function refresh() {
    await Promise.all([client.invalidateQueries({ queryKey: ["documents"] }), client.invalidateQueries({ queryKey: ["admin-home"] })]);
  }

  const change = useMutation({
    mutationFn: async (changes: Change[]) => {
      for (const body of changes) await call(`/api/harness/documents/${body.id}`, { method: "POST", body });
    },
    onSuccess: async (_result, changes) => {
      const first = titleOf(changes[0].id) ?? "the document";
      const many = changes.length > 1 ? `${changes.length} documents` : first;
      const restore = () => change.mutate(changes.map((item) => ({ id: item.id, searchable: true })));
      if (changes[0].supersededBy) toast.push(`Superseded ${first} with ${titleOf(changes[0].supersededBy)}.`, { label: "Undo", onClick: restore });
      else if (changes[0].searchable === false) toast.push(`Removed ${many} from search.`, { label: "Undo", onClick: restore });
      else if (changes[0].searchable === true) toast.push(`Restored ${many} to search.`);
      else toast.push(`Made ${first} visible to the ${changes[0].visibility}.`);
      pending?.clear?.();
      setPending(null);
      await refresh();
    },
    onError: (error) => {
      setPending(null);
      toast.push(error.message);
    },
  });

  const remove = useMutation({
    mutationFn: (doc: Doc) => call(`/api/harness/documents/${doc.id}`, { method: "DELETE" }),
    onSuccess: async (_result, doc) => {
      toast.push(`Deleted ${doc.title} permanently.`);
      setPending(null);
      await Promise.all([refresh(), client.invalidateQueries({ queryKey: ["counts"] })]);
    },
    onError: (error) => {
      setPending(null);
      toast.push(error.message);
    },
  });

  const columns: Column<Doc>[] = [
    {
      key: "title",
      header: "Document",
      sortValue: (doc) => doc.title,
      cell: (doc) => (
        <div className="min-w-0 text-right md:text-left">
          <p className="font-medium">{doc.title}</p>
          <p className="mt-0.5 text-12 text-muted">
            {doc.subject} · {doc.grade} · v{doc.version}
          </p>
        </div>
      ),
    },
    { key: "visibility", header: "Visible to", sortValue: (doc) => doc.visibility, cell: (doc) => plainLabel(doc.visibility) },
    {
      key: "status",
      header: "Status",
      sortValue: (doc) => doc.status,
      cell: (doc) => {
        const status = documentStatus(doc, titleOf);
        return (
          <span className="inline-flex flex-col items-end gap-0.5 md:items-start">
            <Badge tone={status.tone}>{status.label}</Badge>
            {status.note ? <span className="text-12 text-muted">{status.note}</span> : null}
          </span>
        );
      },
    },
    {
      key: "approved",
      header: "Approved",
      sortValue: (doc) => doc.approvedAt ?? "",
      cell: (doc) => <span className="whitespace-nowrap text-secondary">{doc.approvedAt ? dateFormat.format(new Date(doc.approvedAt)) : "Not yet"}</span>,
    },
    { key: "cited", header: "Cited", sortValue: (doc) => doc.cited, cell: (doc) => <span className="tabular-nums">{doc.cited}</span>, className: "md:text-right" },
    {
      key: "menu",
      header: "Actions",
      cell: (doc) => (
        <RowMenu
          label={`More actions for ${doc.title}`}
          items={[
            { label: `Make visible to the ${doc.visibility === "institution" ? "department" : "institution"}`, onSelect: () => change.mutate([{ id: doc.id, visibility: doc.visibility === "institution" ? "department" : "institution" }]) },
            doc.status === "superseded"
              ? { label: "Restore to search", onSelect: () => change.mutate([{ id: doc.id, searchable: true }]) }
              : { label: "Remove from search", onSelect: () => setPending({ kind: "remove", docs: [doc] }) },
            ...(doc.status === "superseded"
              ? []
              : [
                  {
                    label: "Supersede with…",
                    onSelect: () => {
                      setReplacement("");
                      setPending({ kind: "supersede", docs: [doc] });
                    },
                  },
                ]),
            { label: "Delete permanently", tone: "danger" as const, onSelect: () => setPending({ kind: "delete", docs: [doc] }) },
          ]}
        />
      ),
    },
  ];

  const target = pending?.docs[0];
  const candidates = docs.filter((doc) => doc.status === "approved" && doc.id !== target?.id);
  const focused = focus ? docs.find((doc) => doc.id === focus)?.title : undefined;

  return (
    <Frame>
      <Panel title="Documents" description="The institution library. Approved documents are what Chat may cite.">
        {docs.some((doc) => doc.status === "approved") ? (
          <p className="mb-4 text-14 text-secondary" role="note">
            Approved documents are not searchable yet. Search turns on once the index is connected.
          </p>
        ) : null}
        <DataTable
          key={focused ?? "all"}
          label="Institution documents"
          rows={docs}
          columns={columns}
          rowKey={(doc) => doc.id}
          rowLabel={(doc) => doc.title}
          loading={query.isLoading}
          error={query.isError}
          onRetry={() => void query.refetch()}
          initialQuery={focused}
          defaultSort={{ key: "title", dir: 1 }}
          search={{ placeholder: "Search documents", text: (doc) => `${doc.title} ${doc.subject} ${doc.department}` }}
          filters={[
            { label: "Approved", test: (doc) => doc.status === "approved" },
            { label: "Removed or superseded", test: (doc) => doc.status === "superseded" },
          ]}
          canSelect={(doc) => doc.status === "approved"}
          bulkActions={(selected, clear) => (
            <Button size="sm" variant="secondary" onClick={() => setPending({ kind: "bulk", docs: selected, clear })}>
              Remove {selected.length} from search
            </Button>
          )}
          empty={{ title: "No documents yet", body: "Scans you approve in OCR review show up here." }}
        />

        <ConfirmDialog
          open={pending?.kind === "remove" || pending?.kind === "bulk"}
          title={pending?.kind === "bulk" ? `Remove ${pending.docs.length} documents from search?` : `Remove ${target?.title} from search?`}
          body="Chat stops citing them. They stay listed here, so you can restore them."
          confirmLabel="Remove from search"
          loading={change.isPending}
          onCancel={() => setPending(null)}
          onConfirm={() => pending && change.mutate(pending.docs.map((doc) => ({ id: doc.id, searchable: false })))}
        />
        <ConfirmDialog
          open={pending?.kind === "supersede"}
          tone="primary"
          title={`Supersede ${target?.title}?`}
          body="Chat cites the newer document instead. This one stays listed, marked Superseded."
          confirmLabel="Supersede"
          confirmDisabled={!replacement}
          loading={change.isPending}
          onCancel={() => setPending(null)}
          onConfirm={() => target && change.mutate([{ id: target.id, supersededBy: replacement }])}
        >
          <Field label="Replaced by">
            {(props) => (
              <select {...props} className={inputClass} value={replacement} onChange={(event) => setReplacement(event.target.value)}>
                <option value="">Choose a document</option>
                {candidates.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </ConfirmDialog>
        <ConfirmDialog
          open={pending?.kind === "delete"}
          title={`Delete ${target?.title} permanently?`}
          body={
            <>
              This removes the file, its search entries and the cached answers that cite it{target?.cited ? ` (${target.cited} questions)` : ""}. Use Remove from search to keep it for the audit trail.{" "}
              <strong className="font-medium text-ink">This can&apos;t be undone.</strong>
            </>
          }
          confirmLabel="Delete permanently"
          loading={remove.isPending}
          onCancel={() => setPending(null)}
          onConfirm={() => target && remove.mutate(target)}
        />
      </Panel>
    </Frame>
  );
}
