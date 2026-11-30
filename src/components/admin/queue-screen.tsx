"use client";

import Link from "next/link";
import { UploadSimple } from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { call } from "@/api/client";
import { formatCount } from "@/components/charts";
import { useToast } from "@/components/providers";
import { Panel, StateMessage } from "@/components/shell";
import type { QueueItem } from "@/lib/domain";
import { Frame, useRowEntrance, needsPerson, queueStatus } from "@/components/admin/frame";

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
