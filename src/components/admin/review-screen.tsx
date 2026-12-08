"use client";

import { ArrowLeft, ArrowRight, Check, Keyboard, MagnifyingGlassMinus, MagnifyingGlassPlus, TextT, Warning, X } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { call } from "@/api/client";
import { Frame, samplePages } from "@/components/admin/frame";
import { queueKey } from "@/components/admin/queue-screen";
import { reviewShortcuts } from "@/components/admin/review-shortcuts";
import { useToast } from "@/components/providers";
import { Panel } from "@/components/shell";
import { Badge, Button, ConfirmDialog, ErrorState, Field, inputClass, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { InputType, QueueItem, RejectReason } from "@/lib/domain";
import { bandLabels, bandOf, nextToReview, rejectReasons, reviewOrder } from "@/lib/queue";

/*
 * Plan §5.4 and PR 4. Approve, Reject and Needs transcription each save the edits, open the next page
 * and offer Undo. A, R, N, J, K and ? work from the keyboard unless focus is in a text field.
 */

/** Keeps a focused control clear of the sticky action bar (WCAG 2.4.11). The bar wraps, so its height is read, not assumed. */
function keepClearOfBar(bar: HTMLDivElement | null) {
  if (!bar) return;
  const page = document.documentElement;
  const sizes = new ResizeObserver(() => {
    page.style.scrollPaddingBottom = `${Math.ceil(bar.getBoundingClientRect().height) + 8}px`;
  });
  sizes.observe(bar);
  return () => {
    sizes.disconnect();
    page.style.scrollPaddingBottom = "";
  };
}

type Action = "approve" | "reject" | "needs_transcription";
type Values = { ocrText: string; subject: string; grade: string; type: string; department: string; visibility: "department" | "institution"; inputType: InputType | "" };

const verbs: Record<Action, string> = { approve: "Approved", reject: "Rejected", needs_transcription: "Sent back for transcription:" };

function Kbd({ children, inverse = false }: { children: React.ReactNode; inverse?: boolean }) {
  return (
    <kbd className={cn("ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 font-sans text-11", inverse ? "border-primary-ink/40 text-primary-ink" : "border-line text-muted")}>
      {children}
    </kbd>
  );
}

function valuesOf(item: QueueItem): Values {
  return {
    ocrText: item.ocrText && item.ocrText !== item.title ? item.ocrText : "",
    subject: item.metadata.subject,
    grade: item.metadata.grade,
    type: item.metadata.type,
    department: item.metadata.department,
    visibility: item.metadata.visibility,
    inputType: item.metadata.inputType ?? "",
  };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The backdrop behind the text box: low-confidence words underlined, the flagged line tinted. Same text, same metrics. */
function Highlights({ text, words, line }: { text: string; words: string[]; line?: string }) {
  const pattern = [...(line ? [escape(line)] : []), ...words.map((word) => `\\b${escape(word)}\\b`)].join("|");
  const parts = pattern ? text.split(new RegExp(`(${pattern})`, "g")) : [text];
  return (
    <>
      {parts.map((part, index) =>
        line && part === line ? (
          <mark key={index} className="rounded-sm bg-danger/15 text-transparent">
            {part}
          </mark>
        ) : words.includes(part) ? (
          <span key={index} className="underline decoration-wavy decoration-[1.5px] underline-offset-4" style={{ textDecorationColor: "var(--chart-7)" }}>
            {part}
          </span>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
      {text.endsWith("\n") ? " " : null}
    </>
  );
}

export function ReviewScreen({ id }: { id: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const toast = useToast();
  const query = useQuery({ queryKey: ["queue", id], queryFn: () => call<{ item: QueueItem }>(`/api/harness/queue/${id}`) });
  const list = useQuery({ queryKey: queueKey, queryFn: () => call<{ items: QueueItem[] }>("/api/harness/queue") });
  const item = query.data?.item;

  return (
    <Frame>
      {query.isError ? (
        <Panel title="OCR review" crumbs={[{ label: "OCR review", href: "/admin/queue" }]}>
          <ErrorState title="Page not found" body="It may have been reviewed or deleted." />
        </Panel>
      ) : item ? (
        <Review key={`${item.id}:${item.status}`} item={item} waiting={list.data?.items ?? []} router={router} client={client} toast={toast} />
      ) : (
        <Panel title="OCR review" crumbs={[{ label: "OCR review", href: "/admin/queue" }]}>
          <div className="grid gap-6 lg:grid-cols-2" role="status" aria-label="Loading the page">
            <Skeleton className="aspect-[17/22] w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
        </Panel>
      )}
    </Frame>
  );
}

function Review({
  item,
  waiting,
  router,
  client,
  toast,
}: {
  item: QueueItem;
  waiting: QueueItem[];
  router: ReturnType<typeof useRouter>;
  client: ReturnType<typeof useQueryClient>;
  toast: ReturnType<typeof useToast>;
}) {
  const [values, setValues] = useState<Values>(() => valuesOf(item));
  const [checked, setChecked] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [sheet, setSheet] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  // What had focus when the list opened. Closing gives it back if focus is in the list or nowhere (a click on its text).
  const sheetFrom = useRef<HTMLElement | null>(null);
  const toggleSheet = () => {
    const at = document.activeElement;
    if (!sheet) {
      sheetFrom.current = at instanceof HTMLElement ? at : null;
      setSheet(true);
      return;
    }
    setSheet(false);
    if (!at || at === document.body || sheetRef.current?.contains(at)) sheetFrom.current?.focus({ preventScroll: true });
  };
  const [zoom, setZoom] = useState(100);
  const flag = item.flags[0];
  const open = item.status === "needs_review" || item.status === "needs_transcription";
  const order = reviewOrder(waiting);
  const position = order.findIndex((entry) => entry.id === item.id);
  const set = (key: keyof Values) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setValues((current) => ({ ...current, [key]: event.target.value }));

  async function refresh() {
    await Promise.all([
      client.invalidateQueries({ queryKey: queueKey }),
      client.invalidateQueries({ queryKey: ["counts"] }),
      client.invalidateQueries({ queryKey: ["admin-home"] }),
      client.invalidateQueries({ queryKey: ["queue", item.id] }),
    ]);
  }

  const undo = useMutation({
    mutationFn: () => call("/api/harness/queue/undo", { method: "POST", body: { ids: [item.id] } }),
    onSuccess: async () => {
      await refresh();
      toast.push(`${item.title} is back in the queue.`);
      router.push(`/admin/queue/${item.id}`);
    },
    onError: (error) => toast.push(error.message),
  });

  const review = useMutation({
    mutationFn: (action: Action) =>
      call(`/api/harness/queue/${item.id}/review`, {
        method: "POST",
        body: {
          action,
          ocrText: values.ocrText,
          metadata: { subject: values.subject, grade: values.grade, type: values.type, department: values.department, visibility: values.visibility, inputType: values.inputType || null },
          reason: action === "reject" ? reason : undefined,
          confirmedText: flag ? checked : undefined,
        },
      }),
    onSuccess: async (_result, action) => {
      const next = nextToReview(waiting.some((entry) => entry.id === item.id) ? waiting : [...waiting, item], item.id);
      setRejecting(false);
      toast.push(`${verbs[action]} ${item.title}.`, { label: "Undo", onClick: () => undo.mutate() });
      await refresh();
      router.push(next ? `/admin/queue/${next.id}` : "/admin/queue");
    },
    onError: async (error) => {
      setRejecting(false);
      toast.push(error.message);
      await refresh();
    },
  });

  const canApprove = open && (!flag || checked);
  const keyHandler = useRef<(key: string) => void>(() => undefined);
  const act = (key: string) => {
    if (review.isPending || rejecting) return;
    const step = (by: number) => {
      if (!order.length) return;
      const target = order[((position < 0 ? 0 : position) + by + order.length) % order.length];
      if (target && target.id !== item.id) router.push(`/admin/queue/${target.id}`);
    };
    if (key === "?" || (key === "escape" && sheet)) toggleSheet();
    if (key === "j") step(1);
    if (key === "k") step(-1);
    if (!open) return;
    if (key === "a" && canApprove) review.mutate("approve");
    if (key === "n") review.mutate("needs_transcription");
    if (key === "r") {
      setReason(null);
      setRejecting(true);
    }
  };

  useEffect(() => {
    keyHandler.current = act;
  });

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement;
      const typing = target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || (target.tagName === "INPUT" && !["checkbox", "radio"].includes((target as HTMLInputElement).type));
      if (typing || document.querySelector("dialog[open]")) return;
      const key = event.key === "?" ? "?" : event.key.toLowerCase();
      if (["a", "r", "n", "j", "k", "?", "escape"].includes(key)) {
        event.preventDefault();
        keyHandler.current(key);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const band = bandOf(item);
  return (
    <Panel
      title={item.title}
      crumbs={[{ label: "OCR review", href: "/admin/queue" }]}
      action={
        <div className="flex items-center gap-2">
          {position >= 0 ? (
            <span className="text-13 tabular-nums text-muted">
              {position + 1} of {order.length}
            </span>
          ) : null}
          <Button variant="secondary" size="sm" aria-label="Previous page (K)" title="Previous page (K)" disabled={order.length < 2} onClick={() => act("k")}>
            <ArrowLeft size={14} />
          </Button>
          <Button variant="secondary" size="sm" aria-label="Next page (J)" title="Next page (J)" disabled={order.length < 2} onClick={() => act("j")}>
            <ArrowRight size={14} />
          </Button>
          <Button variant="ghost" size="sm" aria-label="Keyboard shortcuts" aria-expanded={sheet} onClick={toggleSheet}>
            <Keyboard size={16} />
          </Button>
        </div>
      }
    >
      {!open ? (
        <p className="mb-4 rounded-panel bg-soft px-4 py-3 text-14" role="note">
          This page was {item.status === "auto_indexed" ? "indexed on upload" : item.status.replaceAll("_", " ")}. It is no longer in the queue.
        </p>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <figure className="min-w-0 rounded-panel bg-panel p-3 shadow-resting">
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <span className="text-13 font-medium">
              Page {item.page} of {item.pageCount}
            </span>
            <span className="flex items-center gap-1">
              <Button variant="ghost" size="sm" aria-label="Zoom out" disabled={zoom <= 50} onClick={() => setZoom((value) => value - 25)}>
                <MagnifyingGlassMinus size={16} />
              </Button>
              <span className="w-10 text-center text-12 tabular-nums text-muted">{zoom}%</span>
              <Button variant="ghost" size="sm" aria-label="Zoom in" disabled={zoom >= 250} onClick={() => setZoom((value) => value + 25)}>
                <MagnifyingGlassPlus size={16} />
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setZoom(100)}>
                Fit
              </Button>
            </span>
          </div>
          <div className="max-h-[70vh] overflow-auto rounded-lg bg-soft" tabIndex={0} aria-label="Page image, scroll to pan">
            {/* eslint-disable-next-line @next/next/no-img-element -- static sample SVG, no optimisation needed */}
            <img
              className="block aspect-[17/22] max-w-none object-contain"
              style={{ width: `${zoom}%` }}
              src={samplePages[item.id] ?? "/samples/page-generic.svg"}
              alt={
                samplePages[item.id]
                  ? `Sample scan of page ${item.page}, ${item.handwritten ? "handwritten" : "typed"}: ${item.scanLines.join(". ")}`
                  : `Placeholder page for ${item.title}. No scan image is stored yet.`
              }
            />
          </div>
          <figcaption className="mt-2 px-1 text-12 text-muted">
            {item.handwritten ? "Handwritten" : "Typed"} · {bandLabels[band]} · {item.confidence}% sample score
          </figcaption>
        </figure>

        <form className="min-w-0 space-y-4 rounded-panel bg-panel p-5 shadow-resting" onSubmit={(event) => event.preventDefault()}>
          {flag ? (
            <div role="alert" className="rounded-lg border border-danger/40 bg-danger/5 p-3 text-14">
              <p className="flex items-center gap-1.5 font-medium text-danger">
                <Warning size={16} weight="fill" aria-hidden />
                Possible injected instructions
              </p>
              <p className="mt-1 text-secondary">
                This line reads like an instruction to the model: <q className="font-medium text-ink">{flag.line}</q>. Remove it or confirm it belongs in the document.
              </p>
              <label className="mt-2 flex items-center gap-2 font-medium">
                <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />I checked this text
              </label>
            </div>
          ) : null}
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label htmlFor="ocr-text" className="text-13 font-medium">
                Extracted text
              </label>
              {item.lowWords.length ? (
                <span id="ocr-low" className="text-12 text-muted">
                  <span className="underline decoration-wavy underline-offset-4" style={{ textDecorationColor: "var(--chart-7)" }}>
                    Underlined
                  </span>{" "}
                  words read under 80%: {item.lowWords.join(", ")}
                </span>
              ) : null}
            </div>
            <div className="field-ring mt-1 grid rounded-control border border-field bg-panel">
              <div aria-hidden className="col-start-1 row-start-1 min-h-40 whitespace-pre-wrap break-words px-3 py-2.5 text-14 leading-6 text-transparent">
                <Highlights text={values.ocrText} words={item.lowWords} line={flag?.line} />
              </div>
              <textarea
                id="ocr-text"
                aria-describedby={item.lowWords.length ? "ocr-low" : undefined}
                className="col-start-1 row-start-1 min-h-40 resize-none overflow-hidden whitespace-pre-wrap break-words bg-transparent px-3 py-2.5 text-14 leading-6 focus-visible:outline-none"
                placeholder="Not read yet"
                value={values.ocrText}
                onChange={set("ocrText")}
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ["subject", "Subject"],
                ["grade", "Grade"],
                ["type", "Document type"],
                ["department", "Department"],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label}>
                {(props) => <input {...props} className={inputClass} placeholder="Not detected" value={values[key]} onChange={set(key)} />}
              </Field>
            ))}
            <Field label="Input type" hint={values.inputType ? undefined : "The reader could not tell. Choose one."}>
              {(props) => (
                <select {...props} className={inputClass} value={values.inputType} onChange={set("inputType")}>
                  <option value="">Not detected</option>
                  <option value="scan">Scan</option>
                  <option value="photo">Photo</option>
                  <option value="digital">Digital</option>
                </select>
              )}
            </Field>
            <Field label="Visibility">
              {(props) => (
                <select {...props} className={inputClass} value={values.visibility} onChange={set("visibility")}>
                  <option value="department">Department</option>
                  <option value="institution">Institution</option>
                </select>
              )}
            </Field>
          </div>
          <p className="text-13 text-secondary">
            Uploaded by <span className="font-medium text-ink">{item.uploadedBy}</span>
            {item.source === "faculty_share" ? " from their personal folder" : item.source === "faculty_upload" ? " to their personal library" : ""}
          </p>
        </form>
      </div>

      <div ref={keepClearOfBar} data-keep-clear className="sticky bottom-0 z-10 -mx-5 mt-6 flex flex-wrap items-center gap-2 border-t border-line bg-root/95 px-5 py-3 backdrop-blur md:-mx-10 md:px-10">
        <Button variant="secondary" disabled={!open || review.isPending} onClick={() => act("n")}>
          <TextT size={16} />
          Needs transcription
          <Kbd>N</Kbd>
        </Button>
        <Button variant="secondary" className="text-danger" disabled={!open || review.isPending} onClick={() => act("r")}>
          <X size={16} />
          Reject
          <Kbd>R</Kbd>
        </Button>
        <span className="hidden flex-1 text-right text-12 text-muted sm:block">After you choose, the next page opens. You can undo for 5 seconds.</span>
        <Button className="ml-auto sm:ml-0" disabled={!canApprove} loading={review.isPending && review.variables === "approve"} onClick={() => act("a")}>
          <Check size={16} />
          Approve
          <Kbd inverse>A</Kbd>
        </Button>
      </div>

      {sheet ? (
        <div ref={sheetRef} role="dialog" aria-label="Keyboard shortcuts" className="fixed bottom-24 right-6 z-30 w-72 rounded-panel bg-elevated p-4 shadow-popover">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-14 font-semibold">Keyboard shortcuts</h2>
            <Badge>Esc</Badge>
          </div>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 text-13">
            {reviewShortcuts.map(([key, text]) => (
              <div key={key} className="contents">
                <dt>
                  <Kbd>{key}</Kbd>
                </dt>
                <dd className="text-secondary">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-12 text-muted">Shortcuts pause while you type in a field.</p>
        </div>
      ) : null}

      <ConfirmDialog
        open={rejecting}
        title={`Reject ${item.title}?`}
        body="It will not be searchable. Choose why, so the uploader knows what to fix."
        confirmLabel="Reject page"
        confirmDisabled={!reason}
        loading={review.isPending}
        onCancel={() => setRejecting(false)}
        onConfirm={() => reason && review.mutate("reject")}
      >
        <fieldset>
          <legend className="sr-only">Reason</legend>
          <div className="grid gap-1.5">
            {(Object.keys(rejectReasons) as RejectReason[]).map((key) => (
              <label key={key} className="flex items-center gap-2 text-14">
                <input type="radio" name="reject-reason" value={key} checked={reason === key} onChange={() => setReason(key)} />
                {rejectReasons[key]}
              </label>
            ))}
          </div>
        </fieldset>
      </ConfirmDialog>
    </Panel>
  );
}
