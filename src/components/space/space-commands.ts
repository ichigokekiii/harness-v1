"use client";

import { type ClipResult, copySelection, cutSelection, duplicateSelection, pasteClipboard } from "@/components/space-clipboard";
import { selectionRoots, useSpace } from "@/components/space-store";
import type { ShortcutId } from "@/components/space/space-shortcuts";
import { BOARD_FULL_NOTE, FRAMES_TOP_NOTE, FREEFORM_ONLY_NOTE, creationKind, newShape } from "@/components/space/space-utils";
import { fitSelectionBounds } from "@/lib/space-geometry";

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

/** The element that gets focus back when the menu closes: what has focus now, else the primary selected shape, else the canvas. */
export function focusToReturn(): HTMLElement | null {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) return active;
  const primary = useSpace.getState().selectedIds[0];
  const shape = primary ? Array.from(document.querySelectorAll<HTMLElement>("[data-shape-id]")).find((el) => el.dataset.shapeId === primary) : undefined;
  return shape ?? document.querySelector<HTMLElement>('section[aria-label="Canvas"]');
}

/** Opens the menu from the keyboard: at the center of the selection on screen, else the center of the canvas. Does nothing when the canvas is not shown. */
export function openContextMenuAtSelection(): void {
  if (typeof document === "undefined") return;
  const stage = document.querySelector<HTMLElement>('section[aria-label="Canvas"]');
  const state = useSpace.getState();
  if (!stage || !state.board) return;
  const rect = stage.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const roots = selectionRoots(state.board.shapes, state.selectedIds);
  const bounds = roots.length ? fitSelectionBounds(state.board.shapes, state.board.mode, roots) : null;
  const { camera } = state;
  const center = bounds ? { x: rect.left + camera.x + (bounds.x + bounds.w / 2) * camera.z, y: rect.top + camera.y + (bounds.y + bounds.h / 2) * camera.z } : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  // A selection that is scrolled out of view still opens the menu inside the canvas.
  const x = Math.min(Math.max(center.x, rect.left), rect.right);
  const y = Math.min(Math.max(center.y, rect.top), rect.bottom);
  state.openContextMenu({ x, y, from: focusToReturn(), onShape: state.selectedIds.length > 0 });
}

/** Focus is where Enter places a shape: nowhere in particular, the canvas itself, or a shape on it. A button or field on the canvas keeps its own Enter. */
function isCanvasFocus(target: EventTarget | null) {
  if (typeof document === "undefined" || !(target instanceof Element)) return false;
  if (target === document.body) return true;
  if (target.matches('section[aria-label="Canvas"]')) return true;
  return target.closest("[data-shape-id]") !== null && target.closest('section[aria-label="Canvas"]') !== null;
}

/**
 * Enter with a creation tool armed: places that shape at the center of the view, selects it and hands the tool back to Move, like a click there.
 * False when there was nothing to do (Move, Draw or Hand armed, no view yet, or focus on a control), so the key keeps its own meaning.
 */
export function placeArmedShape(target: EventTarget | null): boolean {
  const { board, tool, camera, viewport, addShape, setTool } = useSpace.getState();
  const kind = creationKind(tool);
  if (!board || !kind || viewport.w <= 0 || !isCanvasFocus(target)) return false;
  const made = newShape(kind, 0, 0);
  // The view's center in board coordinates, then the shape's own center on it.
  made.x = Math.round((viewport.w / 2 - camera.x) / camera.z - made.w / 2);
  made.y = Math.round((viewport.h / 2 - camera.y) / camera.z - made.h / 2);
  addShape(made);
  setTool("select");
  return true;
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
