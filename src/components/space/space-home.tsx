"use client";

import { FileText, Paperclip, Plus, X } from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { call } from "@/api/client";
import { useToast } from "@/components/providers";
import { Skeleton } from "@/components/ui";
import { Panel, Shell, StateMessage } from "@/components/shell";
import { SpaceBoardCard } from "@/components/space/space-board-card";
import { ATTACH_REFUSED_NOTE } from "@/components/space/space-utils";
import { type Board, type TemplateId, templateIds } from "@/lib/domain";
import { LOCAL_MODEL } from "@/lib/model";
import { MAX_TEXT } from "@/lib/space-limits";
import { DEFAULT_BOARD_TITLE } from "@/lib/space-log";
import { templates } from "@/lib/space-templates";

const SUGGESTIONS = ["Plan a 45-minute lesson on figurative language", "Slides for a syllabus overview", "Exit ticket on a short reading", "Rubric for a persuasive essay"];

const MB = 1024 * 1024;
const MAX_ATTACHMENT = 20 * MB;
const RECENT_MAX = 12;

/** All that is kept of a picked file: it is never opened, uploaded or stored. */
type Attachment = Pick<File, "name" | "size">;

function fileSize(bytes: number) {
  return bytes < MB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / MB).toFixed(1)} MB`;
}

type NewBoard = { templateId: TemplateId } | { title: string; prompt: string; attached?: true };

const pillClass = "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line px-3 text-left text-13 text-secondary hover:bg-soft hover:text-ink";
const headingClass = "mb-3 text-13 font-medium text-muted";

export function SpaceHome() {
  const router = useRouter();
  const toast = useToast();
  const boards = useQuery({ queryKey: ["boards"], queryFn: () => call<{ boards: Board[] }>("/api/harness/boards") });
  const [prompt, setPrompt] = useState("");
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [refused, setRefused] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const attachButton = useRef<HTMLButtonElement>(null);
  const create = useMutation({
    mutationFn: (body: NewBoard) => call<{ boardId: string }>("/api/harness/boards", { method: "POST", body }),
    onSuccess: (result) => router.push(`/space/${result.boardId}`),
    onError: () => toast.push("Couldn't make the board. Try again."),
  });
  // Success counts as busy too: the new board is still opening, and a second press would make a second one.
  const busy = create.isPending || create.isSuccess;
  const recent = [...(boards.data?.boards ?? [])].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, RECENT_MAX);
  const readAt = new Date(boards.dataUpdatedAt).toISOString();

  function pick(file: File) {
    const accepted = /\.(pdf|docx)$/i.test(file.name) && file.size < MAX_ATTACHMENT;
    setRefused(!accepted);
    if (accepted) setAttachment({ name: file.name, size: file.size });
  }

  return (
    <Shell>
      <Panel title="Space">
        <form
          className="field-ring rounded-composer bg-panel px-3 pb-2.5 pt-3.5 shadow-composer"
          onSubmit={(event) => {
            event.preventDefault();
            if (!prompt.trim() || busy) return;
            create.mutate({ title: prompt.trim().slice(0, 48) || DEFAULT_BOARD_TITLE, prompt, ...(attachment ? { attached: true } : {}) });
          }}
        >
          {attachment ? (
            <div className="mb-2 ml-1.5 flex w-fit max-w-full items-start gap-2 rounded-xl border border-line py-1.5 pl-2.5 pr-1.5 text-13" role="status">
              <FileText size={16} className="mt-0.5 shrink-0 text-secondary" />
              <span className="min-w-0">
                <span className="flex items-baseline gap-2">
                  <span className="truncate font-medium">{attachment.name}</span>
                  <span className="shrink-0 text-12 tabular-nums text-muted">{fileSize(attachment.size)}</span>
                </span>
                <span className="block text-12 text-secondary">Not read. This version drafts a sample.</span>
              </span>
              <button
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-soft hover:text-ink"
                type="button"
                aria-label="Remove attachment"
                onClick={() => {
                  setAttachment(null);
                  setRefused(false);
                  attachButton.current?.focus();
                }}
              >
                <X size={12} />
              </button>
            </div>
          ) : null}
          <label className="sr-only" htmlFor="space-prompt">
            What should the board hold?
          </label>
          <textarea
            ref={box}
            id="space-prompt"
            rows={2}
            maxLength={MAX_TEXT}
            aria-describedby="space-prompt-note"
            className="block w-full resize-none bg-transparent px-1.5 text-16 leading-7 [field-sizing:content] focus-visible:outline-none"
            placeholder="What should the board hold?"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button ref={attachButton} className={pillClass} type="button" onClick={() => picker.current?.click()}>
              <Paperclip size={16} />
              Attach PDF or DOCX
            </button>
            <input
              ref={picker}
              type="file"
              accept=".pdf,.docx"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                // Cleared, so the same file can be picked again.
                event.target.value = "";
                if (file) pick(file);
              }}
            />
            <span className="px-1.5 text-13 text-muted">{LOCAL_MODEL}</span>
            <button className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-14 font-medium text-primary-ink hover:bg-primary-hover disabled:bg-soft disabled:text-muted" type="submit" disabled={!prompt.trim() || busy}>
              <Plus size={16} />
              Make a board
            </button>
          </div>
        </form>
        {refused ? (
          <p className="mt-2 px-1 text-13 text-danger" role="alert">
            {ATTACH_REFUSED_NOTE}
          </p>
        ) : null}
        <p id="space-prompt-note" className="mt-2 px-1 text-13 text-muted">
          New boards start from sample frames. No file is read yet, so check every frame before class.
        </p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Suggestions">
          {SUGGESTIONS.map((text) => (
            <button
              key={text}
              className={pillClass}
              type="button"
              onClick={() => {
                setPrompt(text);
                box.current?.focus();
              }}
            >
              {text}
            </button>
          ))}
        </div>

        <section className="mt-10" aria-labelledby="space-templates">
          <h2 id="space-templates" className={headingClass}>
            Start from a template
          </h2>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {templateIds.map((id) => (
              <button key={id} className="flex flex-col rounded-panel border border-line bg-panel px-3.5 py-3 text-left transition-colors hover:border-ink/20 disabled:opacity-60" type="button" disabled={busy} onClick={() => create.mutate({ templateId: id })}>
                <span className="text-14 font-medium">{templates[id].name}</span>
                <span className="mt-0.5 text-12 text-muted">{templates[id].blurb}</span>
              </button>
            ))}
          </div>
          <p className="mt-2 px-1 text-12 text-muted">Frame sizes: 16:9, A4, Letter</p>
        </section>

        <section className="mt-10" aria-labelledby="space-recent">
          <h2 id="space-recent" className={headingClass}>
            Recent boards
          </h2>
          {boards.isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="status">
              <span className="sr-only">Loading boards</span>
              {[0, 1, 2].map((card) => (
                <div key={card} className="overflow-hidden rounded-panel border border-line bg-panel">
                  <Skeleton className="aspect-video w-full rounded-none" />
                  <div className="px-3.5 py-3">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="mt-2 h-3 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          {boards.isError ? <StateMessage title="Boards unavailable" body="Try again." onRetry={() => void boards.refetch()} /> : null}
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((board) => (
              <li key={board.id} className="min-w-0">
                <SpaceBoardCard board={board} now={readAt} />
              </li>
            ))}
          </ul>
          {boards.data?.boards.length === 0 ? <StateMessage title="No boards yet" body="Start with a prompt." /> : null}
        </section>
      </Panel>
    </Shell>
  );
}
