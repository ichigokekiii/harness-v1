"use client";

import { useEffect, useRef } from "react";
import type { ClipResult } from "@/components/space-clipboard";
import { selectLayout, useSpace } from "@/components/space-store";
import { DONE_NOTE, type Notify, closeShortcutSheet, deleteSelection, moveSlidesByKey, openContextMenuAtSelection, openShortcutSheet, placeArmedShape, refusalNote, reorderDrag, runCommand, startPresent, toolRefusalNow } from "@/components/space/space-commands";
import { type ShortcutId, shortcutFor } from "@/components/space/space-shortcuts";
import { FREEFORM_ONLY_NOTE, SLIDE_PLACE_NOTE } from "@/components/space/space-utils";
import type { Tool } from "@/lib/domain";
import { placeIsFixed } from "@/lib/space-geometry";
import { isTopFrame, moveSelection } from "@/lib/space-ops";
import { ZOOM_STEP } from "@/lib/space-math";

/** The history key of a run of arrow presses: holding an arrow is one step, and it closes when the key comes up. */
const NUDGE_KEY = "nudge";

/** Keys that change the board or save it. While a pointer drag is changing the board live they do nothing, or the drag would record a second step. */
const EDIT_IDS: readonly ShortcutId[] = [
  "save", "undo", "redo", "redo-alt", "cut", "paste", "duplicate", "group", "ungroup", "bring-forward", "send-backward", "bring-to-front", "send-to-back", "lock", "hide", "delete", "nudge", "nudge-large", "place-armed", "select-all", "slide-earlier", "slide-later", "present",
];

/** Keys that act once per press: a held key repeats, and a repeat of these would pile up copies or flicker a toggle. */
const ONCE_IDS: readonly ShortcutId[] = ["cut", "paste", "duplicate", "group", "ungroup", "lock", "hide"];

/** One keyboard nudge, and how far an arrow pans the view when nothing is selected, in screen pixels. */
const NUDGE = 1;
const NUDGE_LARGE = 10;
const PAN = 40;
const PAN_LARGE = 200;

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
}

/** Focus is on something that uses Space itself: a button, a link or a form field. A shape is a div, so it does not count. */
function isInteractive(target: EventTarget | null) {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  return target.closest("button, a[href], input, select, textarea, summary, [contenteditable]:not([contenteditable='false'])") !== null;
}

/** Words are selected somewhere on the page: Copy then means those words, not the selected objects. */
function hasTextSelected() {
  return typeof window !== "undefined" && (window.getSelection()?.toString().trim() ?? "") !== "";
}

/** Takes the key and says what happened, unless there was nothing to act on. A refusal (Slides, a slide into a group, a full board) says why. */
function reply(event: KeyboardEvent, ctx: { notify: Notify }, result: ClipResult, done: string | null) {
  if (result === "nothing") return;
  event.preventDefault();
  const refusal = refusalNote(result);
  if (refusal) ctx.notify(refusal);
  else if (done) ctx.notify(done);
}

/** A tool key arms its tool, unless the button for it is off here. */
function arm(tool: Tool) {
  if (!toolRefusalNow(tool)) useSpace.getState().setTool(tool);
}

/** Runs one shortcut. Every id in the table has a case here; an id with none does not compile. */
export function runShortcut(id: ShortcutId, event: KeyboardEvent, ctx: { onSave: () => void; notify: Notify }): void {
  const state = useSpace.getState();
  // Present owns the keyboard. A chord is still taken from the browser (Cmd+[ would leave the board, Cmd+S would save the page).
  if (state.presentation.kind === "presenting") {
    if (event.ctrlKey || event.metaKey) event.preventDefault();
    return;
  }
  // A held key repeats. Paste, Duplicate and the toggles must act once per press (the server refuses a board of more than 2000 shapes).
  if (event.repeat === true && ONCE_IDS.includes(id)) {
    event.preventDefault();
    return;
  }
  // A drag that is still changing the board live would record a second step from an edit or a save made under it.
  // So would one made while a slide is being carried to a new place.
  if ((state.gesturing || reorderDrag.cancel) && EDIT_IDS.includes(id)) {
    event.preventDefault();
    return;
  }
  // Save works without a board and while typing: the browser's own Save Page dialog would only get in the way.
  if (id === "save") {
    event.preventDefault();
    ctx.onSave();
    return;
  }
  const { board, selectedIds } = state;
  if (!board) return;
  switch (id) {
    case "tool-select":
      state.setTool("select");
      return;
    case "tool-frame":
      arm("frame");
      return;
    case "tool-rect":
      arm("rect");
      return;
    case "tool-ellipse":
      arm("ellipse");
      return;
    case "tool-text":
      arm("text");
      return;
    case "tool-draw":
      arm("draw");
      return;
    case "tool-comment":
      arm("comment");
      return;
    case "tool-hand":
      state.setTool("hand");
      return;
    case "fit-all":
      event.preventDefault();
      state.fitAll();
      return;
    case "fit-selection":
      event.preventDefault();
      state.fitSelection();
      return;
    case "zoom-100":
      event.preventDefault();
      state.zoomTo(100);
      return;
    case "zoom-in":
      event.preventDefault();
      state.zoomBy(ZOOM_STEP);
      return;
    case "zoom-out":
      event.preventDefault();
      state.zoomBy(1 / ZOOM_STEP);
      return;
    case "undo":
      event.preventDefault();
      state.undo();
      return;
    case "redo":
    case "redo-alt":
      event.preventDefault();
      state.redo();
      return;
    // With nothing to act on, or text selected on the page (a sentence from the log, say), copy and cut keep their browser meaning. Paste is only ever for the board
    // here: a field that takes pasted text is a typing target, which the key handler never lets through. Duplicate always owns its key: the browser's is Bookmark.
    case "copy":
      if (hasTextSelected()) return;
      reply(event, ctx, runCommand(id), DONE_NOTE[id]);
      return;
    case "cut":
      if (hasTextSelected()) return;
      reply(event, ctx, runCommand(id), DONE_NOTE[id]);
      return;
    case "paste":
      reply(event, ctx, runCommand(id), DONE_NOTE[id]);
      return;
    case "duplicate":
      event.preventDefault();
      reply(event, ctx, runCommand(id), null);
      return;
    // The browser's own Cmd+G is Find Next, so both keys are always taken. Slides says why it refuses; with fewer than two shapes nothing happens.
    case "group":
    case "ungroup":
      event.preventDefault();
      reply(event, ctx, runCommand(id), null);
      return;
    // Cmd+] and Cmd+[ are the browser's history, and Cmd+Shift+H its Home: all taken, even at the end of the stack or with nothing selected.
    case "bring-forward":
    case "send-backward":
    case "bring-to-front":
    case "send-to-back":
    case "lock":
    case "hide":
      event.preventDefault();
      reply(event, ctx, runCommand(id), null);
      return;
    case "context-menu":
    case "context-menu-alt":
      event.preventDefault();
      openContextMenuAtSelection();
      return;
    case "select-all":
      event.preventDefault();
      runCommand(id);
      return;
    case "deselect":
      // Esc during a reorder drag drops the drag, and nothing else.
      if (reorderDrag.cancel) {
        event.preventDefault();
        reorderDrag.cancel();
        return;
      }
      // Esc closes the open sheet first, and leaves the selection alone.
      if (state.shortcutSheet) {
        event.preventDefault();
        closeShortcutSheet();
        return;
      }
      if (!selectedIds.length && state.tool === "select") {
        // With nothing left to deselect, Esc leaves the open slide for the grid.
        if (selectLayout(state) !== "slide") return;
        event.preventDefault();
        state.closeSlide();
        return;
      }
      event.preventDefault();
      state.select([]);
      state.setTool("select");
      return;
    case "delete":
      // With nothing selected there is nothing to delete, so the key keeps its browser meaning.
      if (!selectedIds.length) return;
      event.preventDefault();
      deleteSelection(ctx.notify);
      return;
    // Only the grid reorders. The chord is taken everywhere, so it never scrolls a panel instead.
    case "slide-earlier":
    case "slide-later":
      event.preventDefault();
      if (selectLayout(state) === "grid") moveSlidesByKey(id === "slide-earlier" ? "earlier" : "later", event.target);
      return;
    case "nudge":
    case "nudge-large": {
      const large = id === "nudge-large";
      const key = event.key;
      const layout = selectLayout(state);
      // The grid has no camera to pan: with nothing selected the arrow scrolls it, as the browser does.
      if (!selectedIds.length && layout === "grid") return;
      event.preventDefault();
      if (!selectedIds.length) {
        // An arrow scrolls the view that way, like the wheel does: the content moves the other way.
        const step = large ? PAN_LARGE : PAN;
        const { camera, setCamera } = state;
        if (key === "ArrowUp") setCamera({ ...camera, y: camera.y + step });
        else if (key === "ArrowDown") setCamera({ ...camera, y: camera.y - step });
        else if (key === "ArrowLeft") setCamera({ ...camera, x: camera.x + step });
        else setCamera({ ...camera, x: camera.x - step });
        return;
      }
      const step = large ? NUDGE_LARGE : NUDGE;
      const dx = key === "ArrowLeft" ? -step : key === "ArrowUp" || key === "ArrowDown" ? 0 : step;
      const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
      // In Slides a slide's place is its order, and anything else at the top level is not drawn: neither is nudged.
      const movable = selectedIds.filter((rootId) => !placeIsFixed(board.shapes, layout, rootId));
      if (!movable.length) {
        const slide = selectedIds.some((rootId) => isTopFrame(board.shapes.find((shape) => shape.id === rootId)));
        if (!event.repeat) ctx.notify(slide ? SLIDE_PLACE_NOTE : FREEFORM_ONLY_NOTE);
        return;
      }
      // One world delta for every root (a child of a turned frame or group moves along the screen axes), skipping locked and hidden ones.
      // A run of presses with the key held is one history step; the key coming up closes it.
      state.commit((draft) => {
        const shapes = moveSelection(draft.shapes, movable, dx, dy);
        return shapes === draft.shapes ? draft : { ...draft, shapes };
      }, { key: NUDGE_KEY });
      return;
    }
    case "place-armed":
      // Only with a creation tool armed and focus on the canvas; anywhere else Enter is the focused control's own key.
      // The key is spent: a focused shape must not also take it as "select me" and replace the new shape's selection.
      if (placeArmedShape(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    case "present":
      event.preventDefault();
      startPresent();
      return;
    case "shortcuts":
      event.preventDefault();
      if (state.shortcutSheet) closeShortcutSheet();
      else openShortcutSheet();
      return;
    case "pan-hold":
      // Space on a focused button or field is that control's own key. The grid has nothing to pan.
      if (isInteractive(event.target) || selectLayout(state) === "grid") return;
      event.preventDefault();
      state.setSpaceHeld(true);
      return;
    default: {
      const unhandled: never = id;
      throw new Error(`No handler for the shortcut ${String(unhandled)}`);
    }
  }
}

/** Every key in the shortcut table, run by id. Never fires while typing (except Save) or on a phone (view-only). */
export function useSpaceKeys({ phone, onSave, onNotify }: { phone: boolean; onSave: () => void; onNotify: Notify }) {
  const save = useRef(onSave);
  const notify = useRef(onNotify);
  useEffect(() => {
    save.current = onSave;
    notify.current = onNotify;
  });
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (phone) return;
      // An open menu (the Shape dropdown, later the context menu) owns its keys: arrows, Esc, Delete and letters must not reach the board.
      if (event.target instanceof Element && event.target.closest('[role="menu"]')) return;
      const id = shortcutFor(event);
      if (!id) return;
      if (id !== "save" && isTyping(event.target)) return;
      // The help sheet is modal, but this listener is on the window: the board must not act, or take its Esc, behind it.
      if (id !== "save" && document.querySelector("[data-help-sheet]")) return;
      // On a slide tile the arrows move focus through the grid, so they are not a nudge.
      if ((id === "nudge" || id === "nudge-large") && event.target instanceof Element && event.target.closest("[data-slide-id]")) return;
      runShortcut(id, event, { onSave: () => save.current(), notify: (text, action) => notify.current(text, action) });
    }
    // Space-hold ends when the key comes up, or when the window loses focus (the key-up would never arrive).
    function onKeyUp(event: KeyboardEvent) {
      if (event.key === " ") useSpace.getState().setSpaceHeld(false);
      // A held arrow was one step. The next press, even on the same shape, is a new one.
      if (event.key.startsWith("Arrow")) useSpace.getState().closeEdit();
    }
    // Shapes keep a press from selecting text, so words selected elsewhere would stay selected and keep taking Copy. Pressing the canvas puts the board back in charge.
    function onPress(event: PointerEvent) {
      if (event.target instanceof Element && event.target.closest('[aria-label="Canvas"]')) window.getSelection()?.removeAllRanges();
    }
    const release = () => {
      useSpace.getState().setSpaceHeld(false);
      useSpace.getState().closeEdit();
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", release);
      release();
    };
  }, [phone]);
}
