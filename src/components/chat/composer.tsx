"use client";

import { ArrowUp, At, CaretDown, Check, FileText, Plus, Stop, X } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { call } from "@/api/client";
import { useToast } from "@/components/providers";
import { LOCAL_MODEL } from "@/lib/model";
import { cn } from "@/lib/cn";

/** What the "+" says after a file went up. A page waits for the school's review (D12), so chat cannot cite it yet. */
const WAITING = "Waiting for your school's review. I can cite it once it's approved.";

/** The server's own sentences read fine. Anything that looks like a network or code error does not. */
function friendly(message: string) {
  return /^(failed to fetch|load failed|networkerror|network request failed)/i.test(message.trim()) || !message.trim() ? "The upload did not go through." : message;
}

type Upload = { name: string; state: "uploading" | "pending" | "saved" | "error"; text: string; docId?: string };

export function Composer({
  streaming,
  busy,
  modelDown,
  onToggleModel,
  onSubmit,
  onStop,
  onEditLast,
  autoFocus,
}: {
  /** An answer is being written: the send button becomes Stop, and Esc stops it. */
  streaming: boolean;
  /** No new question until the last turn is settled. */
  busy: boolean;
  modelDown: boolean;
  onToggleModel: () => void;
  onSubmit: (value: string) => void;
  onStop: () => void;
  /** Up arrow in an empty composer opens the last question for editing. */
  onEditLast: () => void;
  autoFocus: boolean;
}) {
  const [text, setText] = useState("");
  const [upload, setUpload] = useState<Upload | null>(null);
  const client = useQueryClient();
  const toast = useToast();
  const send = useMutation({
    mutationFn: (file: File) => call<{ documentId: string; message: string; status: "pending" | "approved" }>("/api/harness/library/upload", { method: "POST", body: { name: file.name, mime: file.type } }),
    onMutate: (file) => setUpload({ name: file.name, state: "uploading", text: "Uploading" }),
    onSuccess: async (result, file) => {
      setUpload({ name: file.name, state: result.status === "pending" ? "pending" : "saved", text: result.status === "pending" ? WAITING : result.message, docId: result.documentId });
      toast.push(result.status === "pending" ? `Uploaded ${file.name}. It is waiting for your school's review.` : `Uploaded ${file.name}.`);
      await client.invalidateQueries({ queryKey: ["library"] });
    },
    onError: (error, file) => {
      // The chip keeps the reason. The toast is friendly: a dropped connection says "Failed to fetch", which helps no one.
      setUpload({ name: file.name, state: "error", text: friendly(error.message) });
      toast.push("Couldn't upload. Try again.");
    },
  });
  const [modelOpen, setModelOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const ready = text.trim().length > 0 && !busy;

  useEffect(() => {
    if (!modelOpen) return;
    function onDown(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setModelOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setModelOpen(false);
    }
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [modelOpen]);

  useEffect(() => {
    if (!streaming) return;
    function onKey(event: KeyboardEvent) {
      // An open dialog, source sheet, source preview or menu takes the first Esc; the next one stops the answer. A row menu (a popover) is
      // always in the page, so only one that is open counts. The preview is in the page only while it shows.
      // Esc in some other text box (renaming a chat in the sidebar) belongs to that box.
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === "Escape" && !document.querySelector("dialog[open], [role=dialog], [role=tooltip], [role=menu]:not([popover]), [role=menu]:popover-open")) onStop();
    }
    // Capture: read the page before the sheet's own Esc handler has closed it.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [streaming, onStop]);

  return (
    <>
      <form
        className="field-ring rounded-composer bg-panel px-2.5 pb-2 pt-3 shadow-composer"
        data-mp-def="composer"
        data-mp-id="composer"
        data-keep-clear
        onSubmit={(event) => {
          event.preventDefault();
          const value = text.trim();
          if (!value || busy) return;
          onSubmit(value);
          setText("");
        }}
      >
        {upload ? (
          <div className="mb-2 ml-1.5 flex max-w-full items-start gap-2 rounded-xl border border-line py-1.5 pl-2.5 pr-1.5 text-13" role={upload.state === "error" ? "alert" : "status"}>
            <FileText size={16} className="mt-0.5 shrink-0 text-secondary" />
            {upload.state === "pending" || upload.state === "saved" ? (
              <Link className="min-w-0 flex-1 hover:underline" href={upload.docId ? `/library/${upload.docId}` : "/library?tab=personal"}>
                <span className="block truncate font-medium">{upload.name}</span>
                <span className="block text-12 text-secondary">{upload.text}</span>
              </Link>
            ) : (
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{upload.name}</span>
                <span className={cn("block text-12", upload.state === "error" ? "text-danger" : "text-secondary")}>{upload.text}</span>
              </span>
            )}
            <button className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-soft hover:text-ink" type="button" aria-label="Dismiss" onClick={() => setUpload(null)}>
              <X size={12} />
            </button>
          </div>
        ) : null}
        <label className="sr-only" htmlFor="composer">
          Message
        </label>
        <textarea
          id="composer"
          autoFocus={autoFocus}
          rows={1}
          className="block max-h-52 min-h-7 w-full resize-none bg-transparent px-1.5 text-16 leading-7 [field-sizing:content] focus-visible:outline-none"
          placeholder="Ask about a page in the library"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp" && text === "" && !busy && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onEditLast();
              return;
            }
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="mt-2 flex items-center gap-0.5">
          <label className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-secondary hover:bg-soft hover:text-ink focus-within:ring-2 focus-within:ring-focus" title="Attach a file">
            <Plus size={18} />
            <span className="sr-only">Attach a file</span>
            <input
              className="sr-only"
              type="file"
              disabled={send.isPending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) send.mutate(file);
              }}
            />
          </label>
          <button className="inline-flex size-9 items-center justify-center rounded-full text-secondary hover:bg-soft hover:text-ink" type="button" aria-label="Mention a source" title="Mention a source" onClick={() => setText((value) => `${value}${value && !value.endsWith(" ") ? " " : ""}@`)}>
            <At size={18} />
          </button>
          <div ref={menuRef} className="relative ml-1">
            <button
              className="inline-flex h-8 items-center gap-1 rounded-lg px-1.5 text-13 text-secondary hover:bg-soft hover:text-ink"
              type="button"
              aria-haspopup="menu"
              aria-expanded={modelOpen}
              onClick={() => setModelOpen((value) => !value)}
            >
              {modelDown ? "Search only" : LOCAL_MODEL}
              <CaretDown size={12} />
            </button>
            {modelOpen ? (
              <div className="absolute bottom-[calc(100%+6px)] left-0 z-20 w-[264px] rounded-xl bg-elevated p-1.5 shadow-pop" role="menu">
                <ModelOption
                  title={LOCAL_MODEL}
                  body="Runs on this machine"
                  selected={!modelDown}
                  onSelect={() => {
                    if (modelDown) onToggleModel();
                    setModelOpen(false);
                  }}
                />
                <ModelOption
                  title="Search only"
                  body="Returns pages without writing an answer"
                  selected={modelDown}
                  onSelect={() => {
                    if (!modelDown) onToggleModel();
                    setModelOpen(false);
                  }}
                />
              </div>
            ) : null}
          </div>
          {streaming ? (
            <button
              key="stop"
              className="ml-auto inline-flex size-9 items-center justify-center rounded-full bg-primary text-primary-ink transition-colors hover:bg-primary-hover"
              type="button"
              aria-label="Stop"
              onClick={onStop}
            >
              <Stop size={14} weight="fill" />
            </button>
          ) : (
            <button
              key="send"
              className={cn(
                "ml-auto inline-flex size-9 items-center justify-center rounded-full transition-colors",
                ready ? "bg-primary text-primary-ink hover:bg-primary-hover" : "bg-soft text-muted",
              )}
              type="submit"
              aria-label="Send"
              disabled={!ready}
            >
              <ArrowUp size={18} weight="bold" />
            </button>
          )}
        </div>
      </form>
      <p className="mt-2 text-center text-12 text-muted">{"Runs on your school's server"}</p>
    </>
  );
}

function ModelOption({ title, body, selected, onSelect }: { title: string; body: string; selected: boolean; onSelect: () => void }) {
  return (
    <button className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-soft" type="button" role="menuitemradio" aria-checked={selected} onClick={onSelect}>
      <span className="min-w-0 flex-1">
        <span className="block text-14">{title}</span>
        <span className="block text-12 text-muted">{body}</span>
      </span>
      {selected ? <Check size={16} className="mt-0.5" /> : null}
    </button>
  );
}
