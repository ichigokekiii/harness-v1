"use client";

import { useEffect } from "react";
import { snapshot, useSpace } from "@/components/space-store";

const arrows = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
}

/** Undo/redo, Delete/Backspace, Escape to deselect, arrows to nudge (Shift for 10px). Never fires while typing. */
export function useSpaceKeys({ phone }: { phone: boolean }) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const typing = isTyping(event.target);
      const { board, selectedId, select, setTool, patch, remember, removeSelected, undo, redo } = useSpace.getState();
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
      if (typing || phone || !board) return;
      const selected = board.shapes.find((shape) => shape.id === selectedId) ?? null;
      if (event.key === "Escape") {
        if (!selected && useSpace.getState().tool === "select") return;
        event.preventDefault();
        select(null);
        setTool("select");
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        removeSelected();
        return;
      }
      if (selected && !mod && arrows.includes(event.key)) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const before = snapshot(board);
        const partial =
          event.key === "ArrowUp" ? { y: selected.y - step } : event.key === "ArrowDown" ? { y: selected.y + step } : event.key === "ArrowLeft" ? { x: selected.x - step } : { x: selected.x + step };
        patch(selected.id, partial);
        remember(before);
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [phone]);
}
