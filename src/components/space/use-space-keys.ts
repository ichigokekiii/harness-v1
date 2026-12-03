"use client";

import { useEffect } from "react";
import { selectionRoots, snapshot, useSpace } from "@/components/space-store";

const arrows = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
}

/** Undo/redo, Delete/Backspace, select all, Escape to deselect, arrows to nudge (Shift for 10px). Never fires while typing or on a phone (view-only). */
export function useSpaceKeys({ phone }: { phone: boolean }) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (phone) return;
      const typing = isTyping(event.target);
      const { board, selectedIds, select, selectAll, setTool, patch, remember, removeSelected, undo, redo } = useSpace.getState();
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
        const before = snapshot(board);
        for (const id of selectionRoots(board.shapes, selectedIds)) {
          const shape = board.shapes.find((item) => item.id === id);
          if (!shape) continue;
          const partial =
            event.key === "ArrowUp" ? { y: shape.y - step } : event.key === "ArrowDown" ? { y: shape.y + step } : event.key === "ArrowLeft" ? { x: shape.x - step } : { x: shape.x + step };
          patch(id, partial);
        }
        remember(before);
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [phone]);
}
