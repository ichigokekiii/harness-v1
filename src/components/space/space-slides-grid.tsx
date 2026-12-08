"use client";

import { Plus } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/providers";
import { useSpace } from "@/components/space-store";
import { focusToReturn } from "@/components/space/space-commands";
import { SlideThumb } from "@/components/space/space-thumb";
import { BOARD_FULL_NOTE, newShape } from "@/components/space/space-utils";
import { Badge, Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { isLocked } from "@/lib/space-ops";
import { needsReview, slideTitle, slides } from "@/lib/space-slides";

/** The slide whose tile an event came from, or null for the empty grid. */
function tileId(target: EventTarget): string | null {
  return target instanceof Element ? (target.closest("[data-slide-id]")?.getAttribute("data-slide-id") ?? null) : null;
}

/** The tiles in deck order, which is also their order in the page. */
function tilesIn(grid: HTMLElement | null) {
  return Array.from(grid?.querySelectorAll<HTMLElement>("[data-slide-id]") ?? []);
}

/** Focuses a tile or the Add slide button and scrolls it clear of the tool pill, which covers the bottom of the grid. */
function reach(element: HTMLElement) {
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "nearest" });
}

/**
 * Slides as a grid: one numbered tile per slide, in deck order, then Add slide. A click selects, Enter or a double-click opens.
 * The tiles are one tab stop: the arrows, Home and End move focus between them, and the selection stays until Space or a click.
 * On a phone the board is view-only, so a tap opens and there is nothing to add.
 */
export function SpaceSlidesGrid({ phone }: { phone: boolean }) {
  const board = useSpace((state) => state.board);
  const saved = useSpace((state) => state.saved);
  const selectedIds = useSpace((state) => state.selectedIds);
  const select = useSpace((state) => state.select);
  const toggleSelect = useSpace((state) => state.toggleSelect);
  const openSlide = useSpace((state) => state.openSlide);
  const addSlide = useSpace((state) => state.addSlide);
  const addShape = useSpace((state) => state.addShape);
  const say = useSpace((state) => state.say);
  const toast = useToast();
  const root = useRef<HTMLDivElement>(null);
  /** The tile that last had focus: the grid's one tab stop. */
  const [focused, setFocused] = useState<string | null>(null);
  const deck = board ? slides(board.shapes) : [];
  const order = deck.map((slide) => slide.id);
  const stop = focused && order.includes(focused) ? focused : (order.find((id) => selectedIds.includes(id)) ?? order[0]);

  // Focus that sat on something this change removed (a deleted slide, the empty state's Add slide) is put back in the grid.
  const orderKey = order.join("|");
  const seen = useRef(orderKey);
  useEffect(() => {
    // Only a change moves focus: opening a board takes none.
    if (seen.current === orderKey) return;
    const before = seen.current ? seen.current.split("|") : [];
    seen.current = orderKey;
    const now = new Set(orderKey.split("|"));
    const gone = before.findIndex((id) => !now.has(id));
    if (gone < 0 && before.length > 0) return;
    const active = document.activeElement;
    // Nowhere, or still in the menu that did the deleting. A control that has focus keeps it.
    if (active && active !== document.body && !active.closest('[role="menu"]')) return;
    const left = tilesIn(root.current);
    const next = (gone < 0 ? undefined : left[Math.min(gone, left.length - 1)]) ?? root.current?.querySelector<HTMLElement>("[data-add-slide]");
    if (next) reach(next);
  }, [orderKey]);

  if (!board) return null;

  function add() {
    const result = addSlide();
    if (result === "full") toast.push(BOARD_FULL_NOTE);
    if (result !== "done") return;
    setFocused(useSpace.getState().selectedIds[0] ?? null);
    say(`Slide ${deck.length + 1} added`);
  }

  return (
    <div
      ref={root}
      className="@container absolute inset-0 scroll-pt-4 scroll-pb-28 select-none overflow-y-auto"
      onClick={(event) => {
        // A plain click on the empty grid clears the selection, as on the canvas.
        if (event.shiftKey || (event.target instanceof Element && event.target.closest('[role="option"], button'))) return;
        select([]);
      }}
      onContextMenu={(event) => {
        if (phone) return;
        event.preventDefault();
        const { selectedIds: current, openContextMenu } = useSpace.getState();
        const hit = tileId(event.target);
        let onShape = false;
        if (hit && current.includes(hit)) onShape = true;
        else if (hit && !isLocked(board.shapes, hit)) {
          select([hit]);
          onShape = true;
        }
        openContextMenu({ x: event.clientX, y: event.clientY, from: focusToReturn(), onShape });
      }}
      onDragOver={(event) => event.preventDefault()}
      // A document dragged from the Library becomes a slide, as it does on the canvas.
      onDrop={(event) => {
        event.preventDefault();
        if (!phone) addShape(newShape("frame", 140, 160, event.dataTransfer.getData("text/plain") || "Source"));
      }}
    >
      {/* The bottom padding keeps the last row clear of the tool pill and the history buttons. */}
      <div className="p-4 pb-32">
        {deck.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-4 py-16 text-center">
            <p className="text-14 font-medium text-ink">No slides yet.</p>
            <p className="text-13 text-muted">Add a slide, or start from a template on Space home.</p>
            {phone ? null : (
              <Button className="mt-3" size="sm" variant="secondary" data-add-slide onClick={add}>
                <Plus size={14} aria-hidden /> Add slide
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2 @3xl:grid-cols-3">
            {/* `contents` puts the tiles and Add slide in one grid, while the listbox holds only options. */}
            <div className="contents" role="listbox" aria-label="Slides" aria-multiselectable="true">
              {deck.map((slide, index) => {
                const selected = selectedIds.includes(slide.id);
                return (
                  <div
                    key={slide.id}
                    role="option"
                    aria-selected={selected}
                    tabIndex={slide.id === stop ? 0 : -1}
                    data-slide-id={slide.id}
                    className={cn(
                      "flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border bg-panel p-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                      selected ? "border-ink ring-1 ring-ink" : "border-line hover:border-ink/30",
                    )}
                    onClick={(event) => {
                      if (phone) openSlide(slide.id);
                      else if (event.shiftKey) toggleSelect(slide.id);
                      else select([slide.id]);
                    }}
                    onDoubleClick={() => openSlide(slide.id)}
                    onFocus={() => setFocused(slide.id)}
                    onKeyDown={(event) => {
                      if (event.ctrlKey || event.metaKey || event.altKey) return;
                      // Reading order: Right and Down go on, Left and Up go back, and the ends stop.
                      const moves: Record<string, number> = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: deck.length - 1 };
                      const to = moves[event.key];
                      if (to !== undefined) {
                        const next = tilesIn(root.current)[to];
                        if (next) reach(next);
                      } else if (event.key === "Enter") openSlide(slide.id);
                      else if (event.key === " ") {
                        if (event.shiftKey) toggleSelect(slide.id);
                        else select([slide.id]);
                      } else return;
                      event.preventDefault();
                    }}
                  >
                    <div className="overflow-hidden rounded-md border border-line">
                      <SlideThumb shapes={board.shapes} frameId={slide.id} />
                    </div>
                    <div className="flex min-w-0 items-center gap-1.5 px-0.5 text-12">
                      <span className="shrink-0 tabular-nums text-muted">{index + 1}</span>{" "}
                      <span className="min-w-0 flex-1 truncate text-ink">{slideTitle(board.shapes, slide)}</span>
                      {needsReview(board.shapes, saved?.shapes ?? null, slide.id) ? <Badge>Draft-AI</Badge> : null}
                    </div>
                  </div>
                );
              })}
            </div>
            {phone ? null : (
              <button
                data-add-slide
                className="flex min-h-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line text-13 text-secondary hover:border-ink/30 hover:bg-soft hover:text-ink"
                type="button"
                onClick={add}
              >
                <Plus size={18} aria-hidden />
                Add slide
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
