"use client";

import { CaretLeft, CaretRight, Plus } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useToast } from "@/components/providers";
import { useSpace } from "@/components/space-store";
import { addCitedDoc, addDroppedText, dropSlides, focusToReturn, moveSelectedSlides, reorderDrag } from "@/components/space/space-commands";
import { SlideThumb } from "@/components/space/space-thumb";
import { BOARD_FULL_NOTE, DRAG_SLOP, docFromDrag } from "@/components/space/space-utils";
import { usePointerDrag } from "@/components/space/use-pointer-drag";
import { Badge, Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { LibraryDocument } from "@/lib/domain";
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
export function reach(element: HTMLElement) {
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "nearest" });
}

const COARSE = "(pointer: coarse)";

function onPointerKind(change: () => void) {
  const media = window.matchMedia(COARSE);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

const MOVER = "pointer-events-auto inline-flex size-11 items-center justify-center rounded-lg border border-line bg-panel text-ink shadow-pop";

/**
 * Move earlier and Move later for a finger, which cannot drag a tile (that scrolls the grid) and has no Alt key. They lie on the
 * tile's picture but outside the listbox, which may hold only options, so their place is read from the tile.
 */
function TileMovers({ id, orderKey }: { id: string; orderKey: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    // Not `offsetParent`, which is null while another pane hides the grid: a slide picked there would never be followed.
    const sheet = box?.closest<HTMLElement>("[data-slide-sheet]");
    if (!box || !sheet) return;
    const tile = () => tilesIn(sheet).find((item) => item.dataset.slideId === id);
    const place = () => {
      const picture = tile()?.firstElementChild;
      if (!(picture instanceof HTMLElement)) return;
      Object.assign(box.style, { left: `${picture.offsetLeft}px`, top: `${picture.offsetTop}px`, width: `${picture.offsetWidth}px`, height: `${picture.offsetHeight}px` });
    };
    // A hidden grid has no sizes yet. The observer below places the buttons when it is shown.
    place();
    // The slide that was just moved by one of these buttons can have left the view.
    if (box.contains(document.activeElement)) tile()?.scrollIntoView({ block: "nearest" });
    const observer = new ResizeObserver(place);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [id, orderKey]);
  return (
    <div ref={ref} className="pointer-events-none absolute flex items-end justify-between p-1">
      <button className={MOVER} type="button" aria-label="Move earlier" title="Move earlier" onClick={() => moveSelectedSlides("earlier")}>
        <CaretLeft size={18} aria-hidden />
      </button>
      <button className={MOVER} type="button" aria-label="Move later" title="Move later" onClick={() => moveSelectedSlides("later")}>
        <CaretRight size={18} aria-hidden />
      </button>
    </div>
  );
}

/** Where a dragged slide would land: before the slide at `at` in the deck, shown by a bar in the grid's own pixels. */
type Drop = { at: number; bar: { left: number; top: number; width: number; height: number } };

/** In pixels: half the gap between two tiles (`gap-3`), where the drop bar is centered, and the bar's thickness. */
const HALF_GAP = 6;
const BAR = 4;

/**
 * The drop for a pointer over the grid, or null when it is outside the scrolling area. Reads the tiles' layout places,
 * so the tile that is being carried still counts where it started.
 */
function dropFor(root: HTMLElement, content: HTMLElement, x: number, y: number): Drop | null {
  const view = root.getBoundingClientRect();
  const tiles = tilesIn(root);
  const last = tiles.at(-1);
  if (!last || x < view.left || x > view.right || y < view.top || y > view.bottom) return null;
  const origin = content.getBoundingClientRect();
  const point = { x: x - origin.left, y: y - origin.top };
  // With one column the order runs down, so a slide is passed at its middle height. Otherwise it runs across, then down.
  const column = tiles.length < 2 || tiles[0]?.offsetTop !== tiles[1]?.offsetTop;
  const found = tiles.findIndex((tile) =>
    column
      ? point.y < tile.offsetTop + tile.offsetHeight / 2
      : point.y < tile.offsetTop - HALF_GAP || (point.y <= tile.offsetTop + tile.offsetHeight + HALF_GAP && point.x < tile.offsetLeft + tile.offsetWidth / 2),
  );
  const at = found < 0 ? tiles.length : found;
  const next = tiles[at];
  const previous = tiles[at - 1];
  // Past the end of a row the bar stays on that row, after its last slide.
  const after = !next || (!column && previous !== undefined && point.y < next.offsetTop - HALF_GAP);
  const tile = (after ? previous : next) ?? last;
  const edge = HALF_GAP + BAR / 2;
  const bar = column
    ? { left: tile.offsetLeft, top: after ? tile.offsetTop + tile.offsetHeight + HALF_GAP - BAR / 2 : tile.offsetTop - edge, width: tile.offsetWidth, height: BAR }
    : { left: after ? tile.offsetLeft + tile.offsetWidth + HALF_GAP - BAR / 2 : tile.offsetLeft - edge, top: tile.offsetTop, width: BAR, height: tile.offsetHeight };
  return { at, bar };
}

/**
 * Slides as a grid: one numbered tile per slide, in deck order, then Add slide. A click selects, Enter or a double-click opens.
 * The tiles are one tab stop: the arrows, Home and End move focus between them, and the selection stays until Space or a click.
 * A tile dragged past the slop lifts and follows the pointer, a bar shows where it will land, and letting go reorders in one step.
 * Esc, or letting go outside the grid, changes nothing. With a touch pointer the selected tile carries move buttons instead.
 * On a phone the board is view-only, so a tap opens and there is nothing to add.
 */
export function SpaceSlidesGrid({ documents, phone }: { documents: LibraryDocument[]; phone: boolean }) {
  const board = useSpace((state) => state.board);
  const saved = useSpace((state) => state.saved);
  const selectedIds = useSpace((state) => state.selectedIds);
  const select = useSpace((state) => state.select);
  const toggleSelect = useSpace((state) => state.toggleSelect);
  const openSlide = useSpace((state) => state.openSlide);
  const addSlide = useSpace((state) => state.addSlide);
  const say = useSpace((state) => state.say);
  const toast = useToast();
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const drag = usePointerDrag();
  /** The slide being carried, and where it would land. */
  const [carried, setCarried] = useState<{ id: string; drop: Drop | null } | null>(null);
  /** The press became a drag, so the click that ends it is not a click. */
  const wasDrag = useRef(false);
  /** The tile that last had focus: the grid's one tab stop. */
  const [focused, setFocused] = useState<string | null>(null);
  const deck = board ? slides(board.shapes) : [];
  const order = deck.map((slide) => slide.id);
  const stop = focused && order.includes(focused) ? focused : (order.find((id) => selectedIds.includes(id)) ?? order[0]);

  const orderKey = order.join("|");
  const coarse = useSyncExternalStore(onPointerKind, () => window.matchMedia(COARSE).matches, () => false);
  /** The tile with the move buttons: one of the selected, the one in hand when it is. A phone only looks. */
  const movable = coarse && !phone ? (stop && selectedIds.includes(stop) ? stop : order.find((id) => selectedIds.includes(id))) : undefined;

  // React keeps focus on a tile that a reorder moves, and keeps the scroll where it was: follow the tile.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.dataset.slideId) active.scrollIntoView({ block: "nearest" });
  }, [orderKey]);

  // Focus that sat on something this change removed (a deleted slide, the empty state's Add slide) is put back in the grid.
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

  /** Follows a press on a tile. Under the slop it stays a click; past it the tile is carried until it is let go. */
  function startDrag(event: React.PointerEvent<HTMLDivElement>, id: string) {
    const tile = event.currentTarget;
    const scroller = root.current;
    const sheet = content.current;
    // A finger scrolls the grid, and Shift picks slides.
    if (phone || event.button !== 0 || event.shiftKey || event.pointerType === "touch" || !scroller || !sheet) return;
    const origin = { x: event.clientX, y: event.clientY, scroll: scroller.scrollTop };
    let pointer = { x: origin.x, y: origin.y };
    let travelled = false;
    const follow = () => {
      // Scrolling with the wheel moves the grid under the pointer, so the tile makes up the difference.
      tile.style.transform = `translate(${pointer.x - origin.x}px, ${pointer.y - origin.y + scroller.scrollTop - origin.scroll}px)`;
      setCarried({ id, drop: dropFor(scroller, sheet, pointer.x, pointer.y) });
    };
    const clear = () => {
      scroller.removeEventListener("scroll", follow);
      reorderDrag.cancel = null;
      tile.style.transform = "";
      setCarried(null);
    };
    const cancel = drag(
      {
        onMove: (ev) => {
          pointer = { x: ev.clientX, y: ev.clientY };
          if (!travelled) {
            if (Math.hypot(pointer.x - origin.x, pointer.y - origin.y) < DRAG_SLOP) return;
            travelled = true;
            wasDrag.current = true;
            reorderDrag.cancel = cancel;
            scroller.addEventListener("scroll", follow);
          }
          follow();
        },
        onEnd: ({ released, event: up }) => {
          if (!travelled) return;
          const drop = released && up ? dropFor(scroller, sheet, up.clientX, up.clientY) : null;
          clear();
          if (drop) dropSlides(id, drop.at);
        },
        onCancel: clear,
        onLost: clear,
      },
      { element: tile, pointerId: event.pointerId },
    );
  }

  /** What is lifted: the carried slide, and the rest of the selection when it is one of them. */
  const lifting = carried ? (selectedIds.includes(carried.id) ? selectedIds : [carried.id]) : [];
  const swallow = (event: React.MouseEvent) => {
    // `detail` is 0 for a click made with the keyboard, which no drag ends in.
    if (wasDrag.current && event.detail > 0) event.stopPropagation();
  };

  return (
    <div
      ref={root}
      className="@container absolute inset-0 scroll-pt-4 scroll-pb-28 select-none overflow-x-hidden overflow-y-auto"
      onPointerDownCapture={() => {
        wasDrag.current = false;
      }}
      onClickCapture={swallow}
      onDoubleClickCapture={swallow}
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
      // A document dragged from the Library becomes a slide after the last. Other dropped words become a frame. A file adds nothing.
      onDrop={(event) => {
        event.preventDefault();
        if (phone) return;
        const doc = docFromDrag(event.dataTransfer, documents);
        if (doc) addCitedDoc(doc, toast.push);
        else if (!event.dataTransfer.types.includes("Files")) addDroppedText(event.dataTransfer.getData("text/plain"), toast.push);
      }}
    >
      {/* The bottom padding keeps the last row clear of the tool pill and the history buttons. */}
      <div ref={content} className="relative p-4 pb-32" data-slide-sheet>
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
                    data-lifted={carried?.id === slide.id || undefined}
                    className={cn(
                      "flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border bg-panel p-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
                      selected ? "border-ink ring-1 ring-ink" : "border-line hover:border-ink/30",
                      carried?.id === slide.id ? "relative z-10 cursor-grabbing shadow-pop" : lifting.includes(slide.id) && "opacity-50",
                    )}
                    onPointerDown={(event) => startDrag(event, slide.id)}
                    // The browser's own drag would take the pointer away.
                    onDragStart={(event) => event.preventDefault()}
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
            {movable ? <TileMovers id={movable} orderKey={orderKey} /> : null}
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
        {carried?.drop ? <div className="pointer-events-none absolute z-20 rounded-full bg-ink" style={carried.drop.bar} data-drop-bar aria-hidden="true" /> : null}
      </div>
    </div>
  );
}
