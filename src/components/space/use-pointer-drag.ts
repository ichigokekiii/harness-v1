"use client";

import { useCallback, useEffect, useRef } from "react";
import { useSpace } from "@/components/space-store";

export type PointerDragHandlers = {
  /** Called once, just before the first move. */
  onStart?: () => void;
  onMove: (event: PointerEvent) => void;
  /** The drag is over. `released` is true for a real pointer-up and false when it was ended for the user (blur, hidden tab, a move with no button held, a newer drag). */
  onEnd?: (info: { moved: boolean; released: boolean; event: PointerEvent | null }) => void;
  /** The browser took the pointer (pointer-cancel), or the owner cancelled the drag. */
  onCancel?: (info: { moved: boolean }) => void;
  /** The store loaded another board: the drag belongs to the old one. Nothing is committed or reverted; only the drag's own overlay is cleaned up. */
  onLost?: () => void;
};

/** The drag that holds the window listeners now. A new one ends it first, so listeners never pile up. */
let endActive: (() => void) | null = null;

/**
 * Follows one pointer from its press to its end. Listens on the window, and holds pointer capture on `capture.element` so the drag keeps
 * going outside the page. A release can be lost (alt-tab, a drag that leaves the window): a blur, a hidden tab or a move with no button held ends it too.
 * It belongs to the board it started on: once the store loads another one, its listeners are gone. Returns a function that cancels it.
 */
export function trackPointer(handlers: PointerDragHandlers, capture?: { element: Element; pointerId: number }): () => void {
  endActive?.();
  const epoch = useSpace.getState().epoch;
  let moved = false;
  let done = false;
  const detach = () => {
    done = true;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("blur", end);
    document.removeEventListener("visibilitychange", hide);
    unsubscribe();
    if (capture) {
      try {
        if (capture.element.hasPointerCapture(capture.pointerId)) capture.element.releasePointerCapture(capture.pointerId);
      } catch {
        // The element is gone, which already released the pointer.
      }
    }
    if (endActive === end) endActive = null;
  };
  const unsubscribe = useSpace.subscribe((state) => {
    if (state.epoch === epoch || done) return;
    detach();
    handlers.onLost?.();
  });
  function move(event: PointerEvent) {
    if (event.buttons === 0) {
      end();
      return;
    }
    if (!moved) {
      moved = true;
      handlers.onStart?.();
    }
    handlers.onMove(event);
  }
  function finish(released: boolean, event: PointerEvent | null) {
    if (done) return;
    detach();
    handlers.onEnd?.({ moved, released, event });
  }
  function up(event: PointerEvent) {
    finish(true, event);
  }
  function end() {
    finish(false, null);
  }
  function cancel() {
    if (done) return;
    detach();
    handlers.onCancel?.({ moved });
  }
  function hide() {
    if (document.visibilityState === "hidden") end();
  }
  endActive = end;
  if (capture) {
    try {
      capture.element.setPointerCapture(capture.pointerId);
    } catch {
      // A synthetic pointer has nothing to capture; the window listeners still follow it.
    }
  }
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", end);
  document.addEventListener("visibilitychange", hide);
  return cancel;
}

/** `trackPointer` for a component that owns the drag: it is cancelled when the component unmounts. */
export function usePointerDrag() {
  const active = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      active.current?.();
      active.current = null;
    },
    [],
  );
  return useCallback((handlers: PointerDragHandlers, capture?: { element: Element; pointerId: number }) => {
    active.current = trackPointer(handlers, capture);
    return active.current;
  }, []);
}
