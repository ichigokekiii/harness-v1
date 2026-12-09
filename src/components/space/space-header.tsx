"use client";

import { Export, FilePdf, FloppyDisk, Play } from "@phosphor-icons/react";
import { useState } from "react";
import { selectUnsaved, selectUnsynced, useSpace } from "@/components/space-store";
import { startPresent } from "@/components/space/space-commands";
import { hintFor } from "@/components/space/space-shortcuts";
import type { BoardSync } from "@/components/space/use-board-sync";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { MAX_TEXT } from "@/lib/space-limits";
import { deckSlides, slides } from "@/lib/space-slides";

/** Exports carry a sample label: Space does not read the teacher's file yet (FR-19, gap F8). */
const SAMPLE_NOTE = "Sample deck from Space. No source file was read. Check every slide before class.";

export function SpaceHeader({ sync }: { sync: BoardSync }) {
  const board = useSpace((state) => state.board)!;
  const updateBoard = useSpace((state) => state.updateBoard);
  const closeEdit = useSpace((state) => state.closeEdit);
  const unsaved = useSpace(selectUnsaved);
  const unsynced = useSpace(selectUnsynced);
  const empty = slides(board.shapes).length === 0;
  // A board always has a title, so a blank field is only what the teacher is typing. It never reaches the store, and leaving the field puts the last title back.
  // `base` is the stored title when the teacher last typed: once the store holds another one (Undo, Redo, Discard), the field shows the store.
  const [typing, setTyping] = useState<{ text: string; base: string } | null>(null);

  async function exportPptx() {
    const { default: PptxGenJS } = await import("pptxgenjs");
    const pptx = new PptxGenJS();
    for (const { body } of deckSlides(board.shapes)) {
      const slide = pptx.addSlide();
      slide.background = { color: "F7F7F5" };
      slide.addText(body, { x: 0.5, y: 1.4, w: 9, h: 2, fontSize: 28, color: "002D62", fontFace: "Arial" });
      slide.addText("Sample draft", { x: 0.5, y: 5, w: 9, h: 0.4, fontSize: 10, color: "6B6A63", fontFace: "Arial" });
    }
    await pptx.writeFile({ fileName: `${board.title} (sample).pptx` });
  }

  return (
    <>
      <header className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-3 py-1.5">
        <input
          className="h-8 min-w-0 flex-1 rounded-md bg-transparent px-2 text-14 font-medium hover:bg-soft/70 focus:bg-soft/70 md:min-w-48"
          aria-label="Board title"
          maxLength={MAX_TEXT}
          value={typing && typing.base === board.title ? typing.text : board.title}
          onChange={(event) => {
            const text = event.target.value;
            const stored = text.trim() ? text : board.title;
            setTyping({ text, base: stored });
            if (text.trim()) updateBoard({ title: text }, { key: "title" });
          }}
          onBlur={() => {
            setTyping(null);
            closeEdit();
          }}
        />
        <span className="hidden rounded-full bg-soft px-2 py-0.5 text-11 text-secondary sm:inline" title={SAMPLE_NOTE}>
          Sample frames
        </span>
        <div className="hidden items-center rounded-lg bg-soft p-0.5 sm:flex" role="group" aria-label="Board mode">
          {(["freeform", "slides"] as const).map((mode) => (
            <button
              key={mode}
              className={cn("h-7 rounded-md px-2.5 text-13 capitalize", board.mode === mode ? "bg-panel text-ink shadow-[0_1px_2px_rgb(0_0_0/8%)]" : "text-secondary hover:text-ink")}
              type="button"
              aria-pressed={board.mode === mode}
              onClick={() => updateBoard({ mode })}
            >
              {mode}
            </button>
          ))}
        </div>
        {/* "Saved" is spoken. "Saving" shows only while a request runs, and not on a phone, where it would move the canvas. */}
        <p className={cn("sr-only", sync.saving && "sm:not-sr-only sm:text-12 sm:text-muted")} role="status">
          {sync.saving ? "Saving" : sync.failed && unsynced ? "Not saved" : "Saved"}
        </p>
        {unsaved ? (
          <span className="hidden sm:inline-flex">
            <Badge>Edits since last save</Badge>
          </span>
        ) : null}
        {/* From 768 to 1023 the actions take a row of their own, so the title is not cut and an edit's badge does not move the canvas. */}
        <div className="flex items-center gap-1.5 md:max-lg:w-full md:max-lg:justify-end">
          <button
            className="inline-flex h-11 items-center gap-1.5 rounded-lg px-2.5 text-13 text-secondary hover:bg-soft hover:text-ink disabled:pointer-events-none disabled:opacity-50 sm:h-8"
            type="button"
            disabled={!unsaved || sync.saving}
            onClick={sync.save}
          >
            <FloppyDisk size={16} /> <span className="hidden sm:inline">Save</span>
          </button>
          {/* A disabled button keeps the pointer, so its title can say why. */}
          <button
            className="inline-flex h-11 items-center gap-1.5 rounded-lg px-2.5 text-13 text-secondary enabled:hover:bg-soft enabled:hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 sm:h-8"
            type="button"
            aria-label="Present"
            title={empty ? "No slides to present" : hintFor("Present", "present")}
            disabled={empty}
            onClick={startPresent}
          >
            <Play size={16} /> <span className="hidden sm:inline">Present</span>
          </button>
          <button className="inline-flex h-11 items-center gap-1.5 rounded-lg px-2.5 text-13 text-secondary hover:bg-soft hover:text-ink sm:h-8" type="button" aria-label="Print sample deck as PDF" title={SAMPLE_NOTE} onClick={() => window.print()}>
            <FilePdf size={16} /> <span className="hidden sm:inline">PDF</span>
          </button>
          <button className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-primary px-3 text-13 font-medium text-primary-ink hover:bg-primary-hover sm:h-8" type="button" aria-label="Export sample deck as PPTX" title={SAMPLE_NOTE} onClick={() => void exportPptx()}>
            <Export size={16} /> <span className="hidden sm:inline">PPTX</span>
          </button>
        </div>
      </header>
    </>
  );
}

export function PrintDeck() {
  const shapes = useSpace((state) => state.board?.shapes ?? []);
  return (
    <div className="print-root">
      <p className="mb-4 px-8 pt-8 text-sm text-[#6b6a63]">{SAMPLE_NOTE}</p>
      {deckSlides(shapes).map(({ id, body }) => (
        <article key={id} className="mb-6 p-8">
          <h1 className="whitespace-pre-line text-3xl text-[#002d62]">{body}</h1>
        </article>
      ))}
    </div>
  );
}
