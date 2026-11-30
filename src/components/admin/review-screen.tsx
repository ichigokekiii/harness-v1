"use client";

import Link from "next/link";
import { Check, TextT, X } from "@phosphor-icons/react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { call } from "@/api/client";
import { useToast } from "@/components/providers";
import { Panel, StateMessage } from "@/components/shell";
import type { QueueItem } from "@/lib/domain";
import { Frame, field, labelClass, samplePages, queueStatus } from "@/components/admin/frame";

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
        body: { action, ocrText: form.getValues("ocrText"), metadata: form.getValues(), reason: action === "reject" ? "other" : undefined },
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
