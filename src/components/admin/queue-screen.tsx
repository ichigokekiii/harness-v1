"use client";

import { UploadSimple, Warning, X } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { call } from "@/api/client";
import { Frame } from "@/components/admin/frame";
import { useToast } from "@/components/providers";
import { Panel } from "@/components/shell";
import { Badge, Button, buttonClass, ConfirmDialog, DataTable, Tabs, type Column } from "@/components/ui";
import type { InputType, QueueItem, Ticket } from "@/lib/domain";
import { ageBucket, ageLabels, bandLabels, bandOf, canBulkApprove, reviewOrder, type AgeBucket, type Band } from "@/lib/queue";

/* Plan §5.3: the OCR review queue as a DataTable, lowest confidence first, with bulk approve for quick checks. */

const bandTone: Record<Band, "danger" | "warning" | "success"> = { person: "danger", quick: "warning", indexed: "success" };
const bandDot: Record<Band, string> = { person: "var(--chart-7)", quick: "var(--chart-6)", indexed: "var(--chart-3)" };
const inputLabels: Record<InputType, string> = { scan: "Scan", photo: "Photo", digital: "Digital" };

export const queueKey = ["queue"] as const;
type QueueList = { items: QueueItem[]; passed: QueueItem[] };

function age(createdAt: string, now: number) {
  const hours = Math.floor((now - Date.parse(createdAt)) / 3_600_000);
  if (hours < 1) return "Just now";
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

function BandBadge({ item }: { item: QueueItem }) {
  const band = bandOf(item);
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <Badge tone={bandTone[band]}>
        <span aria-hidden className="size-2 rounded-full" style={{ background: bandDot[band] }} />
        {bandLabels[band]}
      </Badge>
      <span className="text-13 tabular-nums text-muted">{item.confidence}%</span>
    </span>
  );
}

function sourceLine(item: QueueItem) {
  switch (item.source) {
    case "faculty_share":
      return `Faculty share from ${item.uploadedBy}`;
    case "faculty_upload":
      return `Uploaded by ${item.uploadedBy} to their personal library`;
    case "upload":
      return `Uploaded by ${item.uploadedBy}`;
    default: {
      const unreachable: never = item.source;
      return unreachable;
    }
  }
}

function columns(now: number, passed: boolean): Column<QueueItem>[] {
  return [
    {
      key: "document",
      header: "Document",
      sortValue: (item) => item.title,
      cell: (item) => (
        <div className="min-w-0 text-right md:text-left">
          {passed ? (
            <span className="font-medium">{item.title}</span>
          ) : (
            <Link className="font-medium hover:underline" href={`/admin/queue/${item.id}`}>
              {item.title}
            </Link>
          )}
          <p className="mt-0.5 text-12 text-muted">{sourceLine(item)}</p>
          {item.flags.length || item.status === "needs_transcription" ? (
            <div className="mt-1 flex flex-wrap justify-end gap-1 md:justify-start">
              {item.flags.length ? (
                <Badge tone="danger">
                  <Warning size={12} weight="fill" aria-hidden />
                  Possible injected instructions
                </Badge>
              ) : null}
              {item.status === "needs_transcription" ? <Badge tone="warning">Needs transcription</Badge> : null}
            </div>
          ) : null}
        </div>
      ),
    },
    { key: "page", header: "Page", cell: (item) => <span className="whitespace-nowrap tabular-nums">{item.pageCount > 1 ? `${item.page} of ${item.pageCount}` : "1"}</span> },
    { key: "confidence", header: "Confidence", sortValue: (item) => item.confidence, cell: (item) => <BandBadge item={item} /> },
    {
      key: "input",
      header: "Input type",
      cell: (item) => (
        <span className="whitespace-nowrap">
          {item.handwritten ? "Handwritten" : "Typed"}, {item.metadata.inputType ? inputLabels[item.metadata.inputType].toLowerCase() : <span className="text-muted">not detected</span>}
        </span>
      ),
    },
    { key: "uploaded", header: "Uploaded", sortValue: (item) => -Date.parse(item.createdAt), cell: (item) => <span className="whitespace-nowrap text-secondary">{age(item.createdAt, now)}</span> },
    ...(passed
      ? []
      : [
          {
            key: "review",
            header: "Open",
            cell: (item: QueueItem) => (
              <Link className={buttonClass("primary", "sm")} href={`/admin/queue/${item.id}`} aria-label={`Review ${item.title}`}>
                Review
              </Link>
            ),
          },
        ]),
  ];
}

export function QueueScreen({ band, ageFilter, forTicket }: { band?: string; ageFilter?: string; forTicket?: string }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: queueKey, queryFn: () => call<QueueList>("/api/harness/queue") });
  const tickets = useQuery({ queryKey: ["tickets"], enabled: Boolean(forTicket), queryFn: () => call<{ tickets: Ticket[] }>("/api/harness/tickets") });
  const ticket = tickets.data?.tickets.find((item) => item.id === forTicket);
  const toast = useToast();
  const [tab, setTab] = useState<"review" | "passed">("review");
  const [reading, setReading] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<{ items: QueueItem[]; clear: () => void } | null>(null);
  const now = query.dataUpdatedAt;

  async function refresh() {
    await Promise.all([client.invalidateQueries({ queryKey: queueKey }), client.invalidateQueries({ queryKey: ["counts"] }), client.invalidateQueries({ queryKey: ["admin-home"] })]);
  }

  const upload = useMutation({
    mutationFn: (file: File) => call("/api/harness/queue/upload", { method: "POST", body: { name: file.name, mime: file.type } }),
    onMutate: (file) => setReading((names) => [...names, file.name]),
    onSettled: (_result, _error, file) => setReading((names) => names.filter((name) => name !== file.name)),
    onSuccess: async (_result, file) => {
      toast.push(`Uploaded ${file.name}. It is waiting for review.`);
      await refresh();
    },
    onError: (error, file) => toast.push(`${file.name}: ${error.message}`),
  });

  const undo = useMutation({
    mutationFn: (ids: string[]) => call("/api/harness/queue/undo", { method: "POST", body: { ids } }),
    onSuccess: async (_result, ids) => {
      toast.push(`Moved ${ids.length} ${ids.length === 1 ? "page" : "pages"} back to the queue.`);
      await refresh();
    },
    onError: (error) => toast.push(error.message),
  });

  const approve = useMutation({
    mutationFn: (items: QueueItem[]) => call("/api/harness/queue/approve", { method: "POST", body: { ids: items.map((item) => item.id) } }),
    onSuccess: async (_result, items) => {
      const ids = items.map((item) => item.id);
      toast.push(`Approved ${items.length} ${items.length === 1 ? "page" : "pages"}.`, { label: "Undo", onClick: () => undo.mutate(ids) });
      confirm?.clear();
      setConfirm(null);
      await refresh();
    },
    onError: (error) => {
      setConfirm(null);
      toast.push(error.message);
    },
  });

  const waiting = reviewOrder(query.data?.items ?? []);
  const shown = ageFilter && ageFilter in ageLabels ? waiting.filter((item) => ageBucket(item.createdAt, now) === ageFilter) : waiting;
  const passed = query.data?.passed ?? [];

  return (
    <Frame>
      <Panel
        title="OCR review"
        action={
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
            <UploadSimple size={16} />
            Upload document
            <input
              className="sr-only"
              aria-label="Upload document"
              type="file"
              multiple
              onChange={(event) => {
                for (const file of event.target.files ?? []) upload.mutate(file);
                event.target.value = "";
              }}
            />
          </label>
        }
      >
        <p className="mb-6 text-14 text-secondary">Scans wait here until you approve the reading. Open a row to compare the page and the text.</p>
        {forTicket ? (
          <p className="mb-4 rounded-panel bg-soft px-4 py-3 text-14" role="note">
            Uploading for: <span className="font-medium">{ticket?.topic ?? ticket?.title ?? "a missing-document ticket"}</span>. Close the ticket once the page is approved.
          </p>
        ) : null}
        {reading.length ? (
          <ul className="mb-4 divide-y divide-line rounded-panel bg-panel shadow-resting" aria-label="Uploading">
            {reading.map((name) => (
              <li key={name} className="flex items-center gap-3 px-4 py-3 text-14" role="status">
                <span className="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent text-muted motion-reduce:animate-none" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                <Badge tone="info">Reading</Badge>
              </li>
            ))}
          </ul>
        ) : null}
        <Tabs
          label="Queue"
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "review", label: "Needs review", count: waiting.length, urgent: true },
            { key: "passed", label: "Passed", count: passed.length },
          ]}
        >
          {tab === "review" ? (
            <DataTable
              key={`review-${band ?? ""}`}
              label="Pages waiting for review"
              rows={shown}
              columns={columns(now, false)}
              rowKey={(item) => item.id}
              rowLabel={(item) => item.title}
              loading={query.isLoading}
              error={query.isError}
              onRetry={() => void query.refetch()}
              search={{ placeholder: "Search documents", text: (item) => `${item.title} ${item.uploadedBy}` }}
              filters={[
                { label: "Needs a person", test: (item) => bandOf(item) === "person" },
                { label: "Quick check", test: (item) => bandOf(item) === "quick" },
                { label: "Flagged", test: (item) => item.flags.length > 0 },
              ]}
              initialFilter={band === "person" ? "Needs a person" : band === "quick" ? "Quick check" : undefined}
              toolbar={
                ageFilter && ageFilter in ageLabels ? (
                  <Link className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink bg-primary px-3 text-13 text-primary-ink" href="/admin/queue">
                    {ageLabels[ageFilter as AgeBucket]}
                    <X size={12} aria-hidden />
                    <span className="sr-only">Clear the age filter</span>
                  </Link>
                ) : null
              }
              canSelect={canBulkApprove}
              bulkActions={(selected, clear) => (
                <Button size="sm" variant="secondary" onClick={() => setConfirm({ items: selected, clear })}>
                  Approve {selected.length}
                </Button>
              )}
              empty={{
                title: waiting.length ? "Nothing this old" : "Nothing to review",
                body: waiting.length ? "No page in this age range is waiting." : "Pages at 95% or more are indexed on upload. Lower scores wait here for a person.",
                action: waiting.length ? undefined : (
                  <div className="text-13">
                    <p className="font-medium">Upload your first document</p>
                    <p className="mt-1 text-secondary">
                      Use the button above. No file to hand?{" "}
                      <a className="underline hover:text-ink" href="/lesson/leave.pdf" download>
                        Download a sample file
                      </a>
                    </p>
                  </div>
                ),
              }}
            />
          ) : (
            <DataTable
              key="passed"
              label="Pages indexed on upload"
              rows={passed}
              columns={columns(now, true)}
              rowKey={(item) => item.id}
              loading={query.isLoading}
              search={{ placeholder: "Search documents", text: (item) => item.title }}
              empty={{ title: "Nothing passed yet", body: "Pages read at 95% or more are indexed on upload and listed here." }}
            />
          )}
        </Tabs>
        <p className="mt-3 text-12 text-muted">Confidence is a sample score until OCR runs on a real scan. Bulk approve is for quick-check pages; flagged and low pages open one at a time.</p>
        <ConfirmDialog
          open={Boolean(confirm)}
          tone="primary"
          title={`Approve ${confirm?.items.length ?? 0} ${confirm?.items.length === 1 ? "page" : "pages"}?`}
          body={
            <>
              <p>They become part of the institution library.</p>
              <ul className="mt-2 list-disc pl-5">
                {confirm?.items.map((item) => (
                  <li key={item.id}>{item.title}</li>
                ))}
              </ul>
            </>
          }
          confirmLabel={`Approve ${confirm?.items.length ?? 0} ${confirm?.items.length === 1 ? "page" : "pages"}`}
          loading={approve.isPending}
          onCancel={() => setConfirm(null)}
          onConfirm={() => confirm && approve.mutate(confirm.items)}
        />
      </Panel>
    </Frame>
  );
}
