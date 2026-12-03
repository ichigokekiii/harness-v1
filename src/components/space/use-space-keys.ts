"use client";

import { useEffect, useRef } from "react";
import { selectionRoots, useSpace } from "@/components/space-store";
import { lockedIds } from "@/lib/space-ops";

const arrows = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
}

/** Undo/redo, Save, Delete/Backspace, select all, Escape to deselect, arrows to nudge (Shift for 10px). Never fires while typing or on a phone (view-only). */
export function useSpaceKeys({ phone, onSave }: { phone: boolean; onSave: () => void }) {
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  });
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (phone) return;
      const typing = isTyping(event.target);
      const { board, selectedIds, select, selectAll, setTool, commit, removeSelected, undo, redo } = useSpace.getState();
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const z = key === "z" || event.code === "KeyZ";
      const y = key === "y" || event.code === "KeyY";
      if (mod && !event.altKey && (z || y)) {
        if (typing) return;
        event.preventDefault();
        if ((z && event.shiftKey) || y) redo();
        else undo();
        return;
      }
      // Save works while typing too: the browser's own Save Page dialog would only get in the way.
      if (mod && !event.altKey && !event.shiftKey && (key === "s" || event.code === "KeyS")) {
        event.preventDefault();
        save.current();
        return;
      }
      if (typing || !board) return;
      if (mod && !event.altKey && !event.shiftKey && (key === "a" || event.code === "KeyA")) {
        event.preventDefault();
        selectAll();
        return;
      }
      if (event.key === "Escape") {
        if (!selectedIds.length && useSpace.getState().tool === "select") return;
        event.preventDefault();
        select([]);
        setTool("select");
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        removeSelected();
        return;
      }
      if (selectedIds.length && !mod && arrows.includes(event.key)) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        // A locked shape does not nudge.
        const locked = lockedIds(board.shapes);
        const roots = new Set(selectionRoots(board.shapes, selectedIds).filter((id) => !locked.has(id)));
        if (!roots.size) return;
        commit((draft) => ({
          ...draft,
          shapes: draft.shapes.map((shape) => {
            if (!roots.has(shape.id)) return shape;
            if (event.key === "ArrowUp") return { ...shape, y: shape.y - step };
            if (event.key === "ArrowDown") return { ...shape, y: shape.y + step };
            return event.key === "ArrowLeft" ? { ...shape, x: shape.x - step } : { ...shape, x: shape.x + step };
          }),
        }));
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [phone]);
}
