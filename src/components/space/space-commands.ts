"use client";

import type { useToast } from "@/components/providers";
import { type ClipResult, copySelection, cutSelection, duplicateSelection, pasteClipboard } from "@/components/space-clipboard";
import { type Draft, selectLayout, selectOpenSlide, selectionRoots, useSpace } from "@/components/space-store";
import type { ShortcutId } from "@/components/space/space-shortcuts";
import { BOARD_FULL_NOTE, type CitedDoc, FIRST_SLIDE_NOTE, FRAMES_TOP_NOTE, FRAME_IN_SLIDE_NOTE, FREEFORM_ONLY_NOTE, GRID_TOOLS_NOTE, LAST_SLIDE_NOTE, LOCKED_NOTE, citedShape, creationKind, newShape } from "@/components/space/space-utils";
import type { Shape, Tool } from "@/lib/domain";
import { type CanvasLayout, fitSelectionBounds, toLocal, toWorld } from "@/lib/space-geometry";
import { MAX_SHAPES } from "@/lib/space-limits";
import { isLocked } from "@/lib/space-ops";
import { splitFrame } from "@/lib/space-parts";
import { shown } from "@/lib/space-present";
import { type SlideMove, slides } from "@/lib/space-slides";

/**
 * The edits that a key chord and the right-click menu both run. One function per command, so the two cannot differ: the shortcut id dispatches
 * the key, and the menu item calls the same `runCommand` with the same id.
 */
export type CommandId = Extract<
  ShortcutId,
  "copy" | "cut" | "paste" | "duplicate" | "delete" | "group" | "ungroup" | "bring-forward" | "send-backward" | "bring-to-front" | "send-to-back" | "lock" | "hide" | "select-all"
>;

/** What Copy, Cut and Paste say when they worked. The other commands show their result on the canvas. */
export const DONE_NOTE = { copy: "Copied", cut: "Cut", paste: "Pasted" } as const satisfies Partial<Record<CommandId, string>>;

/** Runs a command on the current selection. `nothing` had nothing to act on; `slides` was refused because Slides is not Freeform. */
export function runCommand(id: CommandId): ClipResult {
  const state = useSpace.getState();
  switch (id) {
    case "copy":
      return copySelection();
    case "cut":
      return cutSelection();
    case "paste":
      return pasteClipboard();
    case "duplicate":
      return duplicateSelection();
    case "delete":
      if (!state.selectedIds.length) return "nothing";
      state.removeSelected();
      return "done";
    case "group":
      return state.groupSelected();
    case "ungroup":
      return state.ungroupSelected();
    case "bring-forward":
      return state.arrange("forward");
    case "send-backward":
      return state.arrange("backward");
    case "bring-to-front":
      return state.arrange("front");
    case "send-to-back":
      return state.arrange("back");
    case "lock":
      return state.toggleLock();
    case "hide":
      return state.toggleHide();
    case "select-all":
      state.selectAll();
      return "done";
    default: {
      const unhandled: never = id;
      throw new Error(`No command ${String(unhandled)}`);
    }
  }
}

/** The toast: a line, and an action when the line can be taken back. */
export type Notify = ReturnType<typeof useToast>["push"];

/** Delete, for the key and the menu. In Slides, the slides that went are counted in a toast that can bring them back. */
export function deleteSelection(notify: Notify): void {
  const { board, epoch } = useSpace.getState();
  runCommand("delete");
  const { board: after, past } = useSpace.getState();
  const left = after?.shapes;
  if (!board || board.mode !== "slides" || !left) return;
  const step = past.at(-1);
  const kept = new Set(left.map((shape) => shape.id));
  const count = slides(board.shapes).filter((slide) => !kept.has(slide.id)).length;
  if (!count) return;
  notify(count === 1 ? "Slide deleted" : `${count} slides deleted`, { label: "Undo", onClick: () => bringBack(board.shapes, left, step, epoch) });
}

/**
 * The toast's Undo. With the delete still the latest change it is a plain undo. After other edits it puts back only what the delete took,
 * by its old position in the list, so it never takes back something else. Another board is left alone.
 */
function bringBack(before: Shape[], left: Shape[], step: Draft | undefined, epoch: number): void {
  const state = useSpace.getState();
  if (!state.board || state.epoch !== epoch) return;
  if (state.past.at(-1) === step) {
    state.undo();
    return;
  }
  const kept = new Set(left.map((shape) => shape.id));
  state.commit((draft) => {
    const have = new Set(draft.shapes.map((shape) => shape.id));
    const shapes = [...draft.shapes];
    before.forEach((shape, index) => {
      if (!kept.has(shape.id) && !have.has(shape.id)) shapes.splice(index, 0, shape);
    });
    return shapes.length === draft.shapes.length ? draft : { ...draft, shapes };
  });
}

/** The reorder drag in the grid, while there is one. The key handler hears Esc before the grid could, so the drag leaves its cancel here. */
export const reorderDrag: { cancel: (() => void) | null } = { cancel: null };

/** Moves the selected slides in the deck as one step, and says where they went or why they could not. */
export function moveSelectedSlides(to: SlideMove): void {
  const { board, moveSlides, say } = useSpace.getState();
  if (!board) return;
  const before = slides(board.shapes);
  const result = moveSlides(to);
  switch (result) {
    case "done": {
      const { board: after, selectedIds } = useSpace.getState();
      const deck = slides(after?.shapes ?? []);
      // Of the selected slides, the first one that changed place.
      const at = deck.findIndex((slide, index) => selectedIds.includes(slide.id) && before[index]?.id !== slide.id);
      say(`Slide moved to position ${at + 1} of ${deck.length}`);
      return;
    }
    case "first":
      say(FIRST_SLIDE_NOTE);
      return;
    case "last":
      say(LAST_SLIDE_NOTE);
      return;
    case "nothing":
      return;
    default:
      result satisfies never;
  }
}

/** Alt+Up and Alt+Down. The slide with focus is the one that moves: one outside the selection becomes the selection first. */
export function moveSlidesByKey(to: "earlier" | "later", target: EventTarget | null): void {
  const tile = typeof Element !== "undefined" && target instanceof Element ? target.closest("[data-slide-id]")?.getAttribute("data-slide-id") : null;
  const { selectedIds, select } = useSpace.getState();
  if (tile && !selectedIds.includes(tile)) select([tile]);
  moveSelectedSlides(to);
}

/**
 * A dragged slide let go before the slide at `at` in the deck as it was (the deck's length: after the last one).
 * A dragged slide outside the selection becomes the selection; a selected one takes the others with it.
 */
export function dropSlides(id: string, at: number): void {
  const { selectedIds, select } = useSpace.getState();
  if (!selectedIds.includes(id)) select([id]);
  const { board, selectedIds: moved } = useSpace.getState();
  if (!board) return;
  // `moveSlides` counts the place among the slides that stay.
  const index = slides(board.shapes).slice(0, at).filter((slide) => !moved.includes(slide.id)).length;
  moveSelectedSlides({ index });
}

/** Why a command was refused: Slides is not Freeform, a slide cannot go into a group, or the board is full. Null for a result that is not a refusal. */
export function refusalNote(result: ClipResult): string | null {
  if (result === "slides") return FREEFORM_ONLY_NOTE;
  if (result === "frame") return FRAMES_TOP_NOTE;
  if (result === "full") return BOARD_FULL_NOTE;
  return null;
}

/** What to tell the person after a command: why it was refused, or the short confirmation of Copy, Cut and Paste. */
export function noteFor(id: CommandId, result: ClipResult): string | null {
  const refusal = refusalNote(result);
  if (refusal) return refusal;
  if (result !== "done") return null;
  return id === "copy" || id === "cut" || id === "paste" ? DONE_NOTE[id] : null;
}

/**
 * Why a tool is off here, or null when it can be used. The grid has nothing to draw on, an open slide takes no frame,
 * and a locked slide takes nothing new. Move and Hand are always on.
 */
export function toolRefusal(tool: Tool, layout: CanvasLayout, slideLocked: boolean): string | null {
  const adds = creationKind(tool) !== null;
  switch (layout) {
    case "free":
      return null;
    case "grid":
      return adds || tool === "draw" ? GRID_TOOLS_NOTE : null;
    case "slide":
      if (tool === "frame") return FRAME_IN_SLIDE_NOTE;
      return adds && slideLocked ? LOCKED_NOTE : null;
    default:
      return layout satisfies never;
  }
}

/** `toolRefusal` for the board as it is now. */
export function toolRefusalNow(tool: Tool): string | null {
  const state = useSpace.getState();
  const openId = selectOpenSlide(state);
  return toolRefusal(tool, selectLayout(state), Boolean(openId && state.board && isLocked(state.board.shapes, openId)));
}

/**
 * Adds a shape a tool made at its place on the canvas, selects it and hands the tool back to Move. In an open slide the shape belongs
 * to that slide, in the slide's own coordinates: a loose shape would not be drawn there. False when the tool is off here.
 */
export function placeShape(made: Shape): boolean {
  const state = useSpace.getState();
  if (!state.board || toolRefusalNow(state.tool)) return false;
  const openId = selectOpenSlide(state);
  state.addShape(openId ? inSlide(state.board.shapes, openId, made) : made);
  state.setTool("select");
  return true;
}

/** A shape placed in board coordinates, as a part of the slide: where it looks the same, in the slide's own coordinates. */
function inSlide(shapes: Shape[], slideId: string, made: Shape): Shape {
  const { rotation, x, y } = toLocal(toWorld(shapes, slideId), { cx: made.x + made.w / 2, cy: made.y + made.h / 2, w: made.w, h: made.h, rot: 0 }, made);
  return { ...made, parentId: slideId, x, y, ...(rotation ? { rotation } : {}) };
}

/**
 * A library document put on the board, as one step. A drop gives `at`, in board coordinates. A click gives none: in Freeform the
 * shape lands at the usual place, in an open slide in the middle of it. On the grid it is a new slide after the last one either way.
 */
export function addCitedDoc(doc: CitedDoc, notify: Notify, at?: { x: number; y: number }): void {
  const state = useSpace.getState();
  const { board } = state;
  if (!board) return;
  const layout = selectLayout(state);
  const openId = selectOpenSlide(state);
  if (openId && isLocked(board.shapes, openId)) {
    notify(LOCKED_NOTE);
    return;
  }
  const deck = slides(board.shapes);
  const made = citedShape(doc, layout, state.framePreset);
  let shape = at ? { ...made, ...at } : made;
  if (layout === "grid") {
    // Beside the last slide, as Add slide does, so Freeform does not stack them.
    const last = deck.at(-1);
    shape = { ...made, x: last ? last.x + last.w + 40 : 96, y: last?.y ?? 96 };
  } else if (openId) {
    const slide = board.shapes.find((item) => item.id === openId);
    if (at) shape = inSlide(board.shapes, openId, shape);
    else if (slide) shape = { ...made, parentId: openId, x: (slide.w - made.w) / 2, y: (slide.h - made.h) / 2 };
  }
  // A frame splits into itself and its text, and the server refuses a board over the limit.
  if (board.shapes.length + splitFrame(shape).length > MAX_SHAPES) {
    notify(BOARD_FULL_NOTE);
    return;
  }
  state.addShape(shape);
  if (layout === "grid") state.say(`Slide ${deck.length + 1} added`);
}

/** Words dropped on the slides grid become a frame, as on the canvas. A drag with no words (a file, say) adds nothing. */
export function addDroppedText(words: string, notify: Notify): void {
  const state = useSpace.getState();
  if (!state.board || !words.trim()) return;
  const shape = newShape("frame", 140, 160, words);
  if (state.board.shapes.length + splitFrame(shape).length > MAX_SHAPES) {
    notify(BOARD_FULL_NOTE);
    return;
  }
  state.addShape(shape);
}

/** The element that gets focus back when the menu closes: what has focus now, else the primary selected shape or tile, else the canvas. */
export function focusToReturn(): HTMLElement | null {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) return active;
  const primary = useSpace.getState().selectedIds[0];
  const shape = primary ? Array.from(document.querySelectorAll<HTMLElement>("[data-shape-id], [data-slide-id]")).find((el) => (el.dataset.shapeId ?? el.dataset.slideId) === primary) : undefined;
  return shape ?? document.querySelector<HTMLElement>('section[aria-label="Canvas"]');
}

/** The center, on screen, of the selected tile (on the grid) or of the selection's box (on the canvas), or null when there is none. */
function selectionCenter(stage: HTMLElement, rect: DOMRect): { x: number; y: number } | null {
  const state = useSpace.getState();
  if (!state.board) return null;
  const roots = selectionRoots(state.board.shapes, state.selectedIds);
  if (selectLayout(state) === "grid") {
    const tile = Array.from(stage.querySelectorAll<HTMLElement>("[data-slide-id]")).find((el) => el.dataset.slideId === roots[0]);
    if (!tile) return null;
    const box = tile.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  const bounds = roots.length ? fitSelectionBounds(state.board.shapes, roots, selectOpenSlide(state)) : null;
  const { camera } = state;
  return bounds ? { x: rect.left + camera.x + (bounds.x + bounds.w / 2) * camera.z, y: rect.top + camera.y + (bounds.y + bounds.h / 2) * camera.z } : null;
}

/** Opens the menu from the keyboard: at the center of the selection on screen, else the center of the canvas. Does nothing when the canvas is not shown. */
export function openContextMenuAtSelection(): void {
  if (typeof document === "undefined") return;
  const stage = document.querySelector<HTMLElement>('section[aria-label="Canvas"]');
  const state = useSpace.getState();
  if (!stage || !state.board) return;
  const rect = stage.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const center = selectionCenter(stage, rect) ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  // A selection that is scrolled out of view still opens the menu inside the canvas.
  const x = Math.min(Math.max(center.x, rect.left), rect.right);
  const y = Math.min(Math.max(center.y, rect.top), rect.bottom);
  state.openContextMenu({ x, y, from: focusToReturn(), onShape: state.selectedIds.length > 0 });
}

/** Focus is where Enter places a shape: nowhere in particular, the canvas itself, or a shape on it. A button or field on the canvas keeps its own Enter. */
function isCanvasFocus(target: EventTarget | null) {
  if (typeof document === "undefined" || !(target instanceof Element)) return false;
  if (target === document.body) return true;
  // A citation chip is a link inside a shape: Enter follows it.
  if (target.closest("a[href]")) return false;
  if (target.matches('section[aria-label="Canvas"]')) return true;
  return target.closest("[data-shape-id]") !== null && target.closest('section[aria-label="Canvas"]') !== null;
}

/**
 * Enter with a creation tool armed: places that shape at the center of the view, selects it and hands the tool back to Move, like a click there.
 * False when there was nothing to do (Move, Draw or Hand armed, no view yet, or focus on a control), so the key keeps its own meaning.
 */
export function placeArmedShape(target: EventTarget | null): boolean {
  const { board, tool, camera, viewport, framePreset } = useSpace.getState();
  const kind = creationKind(tool);
  if (!board || !kind || viewport.w <= 0 || !isCanvasFocus(target)) return false;
  const made = newShape(kind, 0, 0, undefined, framePreset);
  // The view's center in board coordinates, then the shape's own center on it.
  made.x = Math.round((viewport.w / 2 - camera.x) / camera.z - made.w / 2);
  made.y = Math.round((viewport.h / 2 - camera.y) / camera.z - made.h / 2);
  return placeShape(made);
}

/** Opens the shortcut sheet, remembering what had focus. */
export function openShortcutSheet(): void {
  useSpace.getState().openShortcutSheet(typeof document === "undefined" ? null : focusToReturn());
}

/** Closes the shortcut sheet and gives focus back to what had it, unless something else has taken it since. */
export function closeShortcutSheet(): void {
  const state = useSpace.getState();
  const from = state.shortcutSheet?.from ?? null;
  // Read focus before the sheet goes: focus inside it (or nowhere) goes back, a control the person moved to meanwhile keeps it.
  let holdsFocus = false;
  if (typeof document !== "undefined") {
    const active = document.activeElement;
    const sheet = document.querySelector('[role="dialog"][aria-label="Keyboard shortcuts"]');
    holdsFocus = !active || active === document.body || (sheet !== null && sheet.contains(active));
  }
  state.closeShortcutSheet();
  if (holdsFocus && from?.isConnected) from.focus({ preventScroll: true });
}

/** The slide that holds a shape (a slide holds itself), or null for a loose shape. */
function slideOf(shapes: Shape[], id: string): string | null {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  const seen = new Set<string>();
  let shape = byId.get(id);
  while (shape?.parentId && !seen.has(shape.id)) {
    seen.add(shape.id);
    shape = byId.get(shape.parentId);
  }
  return shape?.kind === "frame" && !shape.hidden ? shape.id : null;
}

/** Present, for the button and the key: from the open slide, else the slide of the first selected shape on one, else the first. */
export function startPresent(): void {
  const state = useSpace.getState();
  if (!state.board) return;
  const { shapes } = state.board;
  const selected = state.selectedIds.map((id) => slideOf(shapes, id)).find((id) => id !== null);
  state.dispatchPresent({ type: "start", ids: slides(shapes).map((slide) => slide.id), at: selectOpenSlide(state) ?? selected ?? null });
}

/** Esc, the Exit button and leaving full screen: ends Present with the slide that was on screen selected. */
export function exitPresent(): void {
  const state = useSpace.getState();
  const id = shown(state.presentation);
  if (id === null) return;
  state.dispatchPresent({ type: "exit" });
  state.select([id]);
}
