"use client";

import { ArrowUp, CaretRight, Check } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";
import { FileCard } from "@/components/file-card";
import { useToast } from "@/components/providers";
import { type PanelTab, useSpace } from "@/components/space-store";
import { LayerTree } from "@/components/space/space-layers";
import { addCitedDoc } from "@/components/space/space-commands";
import { SPACE_DOC_TYPE, approvedDocs } from "@/components/space/space-utils";
import { cn } from "@/lib/cn";
import type { LibraryDocument, StepItem } from "@/lib/domain";
import { MAX_TEXT } from "@/lib/space-limits";
import { slides } from "@/lib/space-slides";
import { LOCAL_MODEL } from "@/lib/model";

const ITEM = "block w-full truncate rounded-md px-1 py-0.5 text-left leading-5 text-secondary";

/** Selects a shape the log names. In Slides a slide is also opened, so it is the thing on screen. */
function showShape(id: string) {
  const { board, openSlide, select } = useSpace.getState();
  if (board?.mode === "slides" && slides(board.shapes).some((slide) => slide.id === id)) openSlide(id);
  else select([id]);
}

/** One line under a log step: a link to a page, a way to a shape, or, once that shape is gone, only its words. */
function LogItem({ item: { text, href, shapeId } }: { item: StepItem }) {
  const onBoard = useSpace((state) => state.board?.shapes.some((shape) => shape.id === shapeId) ?? false);
  const live = cn(ITEM, "hover:bg-soft hover:text-ink");
  // A new tab, like the chip on the board: the board stays open.
  if (href) {
    return (
      <a className={cn(live, "underline")} href={href} target="_blank" rel="noopener" title={text}>
        {text}
      </a>
    );
  }
  if (shapeId && onBoard) {
    return (
      <button className={live} type="button" title={text} onClick={() => showShape(shapeId)}>
        {text}
      </button>
    );
  }
  return <span className={ITEM}>{text}</span>;
}

/** One step of the agent log. A step with items opens to the frames and sources it names. */
function LogStep({ label, items }: { label: string; items?: readonly StepItem[] }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (!items?.length) {
    return (
      <li className="flex items-center gap-2 px-1 text-13 text-muted">
        <Check size={13} />
        {label}
      </li>
    );
  }
  return (
    <li className="text-13 text-muted">
      <button className="flex min-h-6 w-full items-center gap-2 rounded-md px-1 text-left hover:text-ink" type="button" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(!open)}>
        <Check size={13} />
        {label}
        <CaretRight size={12} className={cn(open && "rotate-90")} />
      </button>
      {open ? (
        <ul id={listId} className="pl-5 pt-1">
          {items.map((item, index) => (
            <li key={index}>
              <LogItem item={item} />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function SpaceSidePanel({
  documents,
  phone,
  hidden,
  prompt,
  onPromptChange,
  onDraft,
}: {
  documents: LibraryDocument[];
  phone: boolean;
  hidden: boolean;
  prompt: string;
  onPromptChange: (value: string) => void;
  onDraft: () => void;
}) {
  const board = useSpace((state) => state.board)!;
  const selectedIds = useSpace((state) => state.selectedIds);
  const select = useSpace((state) => state.select);
  const toggleSelect = useSpace((state) => state.toggleSelect);
  const toggleLayerFlag = useSpace((state) => state.toggleLayerFlag);
  const toast = useToast();
  const approved = approvedDocs(documents);
  const tab = useSpace((state) => state.panelTab);
  const setTab = useSpace((state) => state.setPanelTab);
  const agentFocus = useSpace((state) => state.agentFocus);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  // `focusAgent()` bumps the counter; the Agent tab is open and the pane shown by the time this runs.
  const handled = useRef(agentFocus);
  useEffect(() => {
    if (agentFocus === handled.current) return;
    handled.current = agentFocus;
    promptRef.current?.focus();
  }, [agentFocus]);
  return (
    <section className={cn("flex min-h-0 min-w-0 flex-col border-r border-line bg-sidebar", hidden && "hidden")}>
      <div className="flex gap-0.5 px-2 pt-2" role="tablist" aria-label="Side panel">
        {(
          [
            ["agent", "Agent"],
            ["library", "Library"],
            ["layers", "Layers"],
          ] as const satisfies readonly (readonly [PanelTab, string])[]
        ).map(([id, label]) => (
          <button
            key={id}
            className={cn("h-8 rounded-md px-2.5 text-13", tab === id ? "bg-soft font-medium text-ink" : "text-secondary hover:text-ink")}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "agent" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <ol className="flex-1 space-y-2.5 overflow-auto px-3 py-3">
            {board.log.map((entry) =>
              entry.kind === "user" ? (
                <li key={entry.id} className="rounded-lg border border-line bg-root px-3 py-2 text-13 leading-5">
                  {entry.text}
                </li>
              ) : entry.kind === "step" ? (
                <LogStep key={entry.id} label={entry.label} items={entry.items} />
              ) : (
                <li key={entry.id} className="px-1 text-13 leading-5">
                  {entry.text}
                </li>
              ),
            )}
          </ol>
          <form
            className="p-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              onDraft();
            }}
          >
            <div className="rounded-xl border border-line bg-panel px-2.5 pb-2 pt-2.5 focus-within:border-ink/25">
              <label className="sr-only" htmlFor="agent-prompt">Agent prompt</label>
              <textarea
                ref={promptRef}
                id="agent-prompt"
                rows={2}
                maxLength={MAX_TEXT}
                className="block max-h-40 w-full resize-none bg-transparent text-13 leading-5 [field-sizing:content] focus-visible:outline-none"
                placeholder="Plan, draft, or revise a section"
                value={prompt}
                onChange={(event) => onPromptChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className="mt-1.5 flex items-center gap-1.5">
                <span className="rounded-full bg-soft px-2 py-0.5 text-11 text-secondary">Agent</span>
                <span className="text-11 text-muted">{LOCAL_MODEL}</span>
                <button
                  className="ml-auto inline-flex size-7 items-center justify-center rounded-full bg-primary text-primary-ink hover:bg-primary-hover disabled:bg-soft disabled:text-muted"
                  type="submit"
                  aria-label="Draft section"
                >
                  <ArrowUp size={14} weight="bold" />
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}
      {tab === "library" ? (
        approved.length ? (
          <ul className="space-y-3 overflow-auto p-3">
            {approved.map((doc) => (
              <li key={doc.id}>
                <button
                  className="w-full cursor-grab text-left active:cursor-grabbing"
                  type="button"
                  draggable={!phone}
                  title="Drag onto the canvas or click to add"
                  onDragStart={(event) => {
                    event.dataTransfer.setData(SPACE_DOC_TYPE, JSON.stringify({ id: doc.id, title: doc.title }));
                    event.dataTransfer.setData("text/plain", doc.title);
                  }}
                  onClick={() => addCitedDoc(doc, toast.push)}
                >
                  <FileCard title={doc.title} preview={doc.firstPage || doc.title} paper compact />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-3 text-13 text-muted">No approved documents yet.</p>
        )
      ) : null}
      {tab === "layers" ? <LayerTree shapes={board.shapes} selectedIds={selectedIds} onSelect={(id, additive) => (additive ? toggleSelect(id) : select([id]))} onToggle={toggleLayerFlag} /> : null}
    </section>
  );
}
