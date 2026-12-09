"use client";

import { CaretLeft, CaretRight, X } from "@phosphor-icons/react";
import { type RefObject, useEffect, useId, useLayoutEffect, useRef } from "react";
import { useSpace } from "@/components/space-store";
import { exitPresent } from "@/components/space/space-commands";
import { SlideFit } from "@/components/space/space-thumb";
import { REVIEW_NOTE } from "@/lib/space-log";
import { type PresentEvent, readout, shown } from "@/lib/space-present";
import { needsReview, slideTitle } from "@/lib/space-slides";

/** The keys that move through the deck. A presenter's clicker sends PageDown and PageUp. */
const MOVES: Partial<Record<string, PresentEvent>> = {
  ArrowRight: { type: "next" },
  " ": { type: "next" },
  ArrowLeft: { type: "prev" },
  PageDown: { type: "next" },
  PageUp: { type: "prev" },
  Home: { type: "first" },
  End: { type: "last" },
};

/** 44 px, and a white focus ring: the theme's ring is dark ink, which does not show on black. */
const CONTROL = "inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg text-14 hover:bg-white/15 focus-visible:outline-white aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent";

/**
 * Present mode. Nothing while idle. When it ends, the slide that was on screen is scrolled into view in the grid, and focus goes back
 * to what had it: a tile or shape means the tile or shape of that slide.
 */
export function SpacePresent() {
  const presentation = useSpace((state) => state.presentation);
  const fromRef = useRef<HTMLElement | null>(null);
  const last = useRef<string | null>(null);

  useEffect(() => {
    const now = shown(presentation);
    const id = last.current;
    last.current = now;
    if (now !== null || id === null) return;
    const stage = document.querySelector<HTMLElement>('section[aria-label="Canvas"]');
    const tile = stage?.querySelector<HTMLElement>(`[data-slide-id="${CSS.escape(id)}"]`);
    // Only a tile: scrolling to a shape on the canvas would move the canvas under its camera.
    tile?.scrollIntoView({ block: "nearest" });
    const before = fromRef.current;
    const control = before?.isConnected && before !== document.body && !before.matches("[data-slide-id], [data-shape-id]") ? before : null;
    (control ?? tile ?? stage?.querySelector<HTMLElement>(`[data-shape-id="${CSS.escape(id)}"]`) ?? stage)?.focus({ preventScroll: true });
  }, [presentation]);

  // Leaving the board must not leave Present on for the next look at it.
  useEffect(() => () => useSpace.getState().dispatchPresent({ type: "exit" }), []);

  return presentation.kind === "presenting" ? <Overlay fromRef={fromRef} /> : null;
}

/**
 * A native modal dialog (the page behind it is inert) with one slide on black. The surface inside it is what goes full screen,
 * because a dialog itself cannot. Full screen is best effort: where it is refused, Present still fills the window.
 */
function Overlay({ fromRef }: { fromRef: RefObject<HTMLElement | null> }) {
  const board = useSpace((state) => state.board);
  const saved = useSpace((state) => state.saved);
  const presentation = useSpace((state) => state.presentation);
  const dispatch = useSpace((state) => state.dispatchPresent);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const heard = useId();

  // A layout effect, so the full screen request still counts as part of the click or key that started Present.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const surface = surfaceRef.current;
    if (!dialog || !surface) return;
    fromRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    surface.focus({ preventScroll: true });
    // The browser takes Esc for itself in full screen, so leaving full screen is an exit too.
    const onFullscreen = () => {
      if (!document.fullscreenElement) exitPresent();
    };
    const onKey = (event: KeyboardEvent) => {
      // No key reaches the page behind: the shell's own chords would open the palette or start a chat. "Immediate", because the
      // editor adds its window listener again when the width crosses the phone size, and then it would run after this one.
      event.stopImmediatePropagation();
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape") {
        event.preventDefault();
        exitPresent();
        return;
      }
      // Space on a focused button is that button's own key.
      if (event.key === " " && event.target instanceof Element && event.target.closest("button")) return;
      const move = MOVES[event.key];
      if (!move) return;
      event.preventDefault();
      useSpace.getState().dispatchPresent(move);
    };
    document.addEventListener("fullscreenchange", onFullscreen);
    window.addEventListener("keydown", onKey, true);
    surface.requestFullscreen?.().catch(() => undefined);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      window.removeEventListener("keydown", onKey, true);
      if (document.fullscreenElement === surface) document.exitFullscreen().catch(() => undefined);
      dialog.close();
    };
  }, [fromRef]);

  const id = shown(presentation);
  const text = board
    ? readout(presentation, (slideId) => {
        const frame = board.shapes.find((shape) => shape.id === slideId);
        return frame ? slideTitle(board.shapes, frame) : "";
      })
    : null;
  const atStart = presentation.kind === "presenting" && presentation.index === 0;
  const atEnd = presentation.kind === "presenting" && presentation.index === presentation.ids.length - 1;

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Present"
      aria-describedby={heard}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-black p-0 text-white"
      // A close request that is not the Esc key (a back gesture).
      onCancel={(event) => {
        event.preventDefault();
        exitPresent();
      }}
    >
      <div ref={surfaceRef} tabIndex={-1} className="flex h-full w-full flex-col bg-black focus:outline-none">
        {board && id !== null ? (
          <SlideFit shapes={board.shapes} frameId={id} className="relative min-h-0 flex-1 overflow-hidden" data-present-slide>
            {needsReview(board.shapes, saved?.shapes ?? null, id) ? (
              <div className="absolute inset-x-2 bottom-2 flex justify-end">
                <p className="rounded-md bg-black/75 px-2 py-1 text-13 font-medium text-white">{REVIEW_NOTE}</p>
              </div>
            ) : null}
          </SlideFit>
        ) : null}
        <div className="h-1 shrink-0 bg-white/20" aria-hidden>
          <div className="h-full bg-white" style={{ width: `${text?.percent ?? 0}%` }} data-present-progress />
        </div>
        <div className="flex shrink-0 items-center justify-center gap-1 px-2 py-1.5">
          <span className="min-w-11 flex-1" />
          <button className={CONTROL} type="button" aria-label="Previous slide" aria-disabled={atStart} onClick={() => dispatch({ type: "prev" })}>
            <CaretLeft size={20} aria-hidden />
          </button>
          <span className="min-w-16 text-center text-14 tabular-nums" data-present-counter>
            {text?.label}
          </span>
          <button className={CONTROL} type="button" aria-label="Next slide" aria-disabled={atEnd} onClick={() => dispatch({ type: "next" })}>
            <CaretRight size={20} aria-hidden />
          </button>
          <span className="flex min-w-11 flex-1 justify-end">
            <button className={`${CONTROL} px-3`} type="button" onClick={exitPresent}>
              <X size={16} aria-hidden /> Exit
            </button>
          </span>
        </div>
        <p id={heard} className="sr-only" aria-live="polite" aria-atomic="true">
          {text?.announcement}
        </p>
      </div>
    </dialog>
  );
}
