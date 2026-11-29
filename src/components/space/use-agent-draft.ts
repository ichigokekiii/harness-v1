"use client";

import { useState } from "react";
import { snapshot, useSpace } from "@/components/space-store";
import type { AgentEntry } from "@/lib/domain";

/**
 * The Space agent is still a stub: it adds a sample frame or tags the selection as a sample revision.
 * No file is read, so the log and copy must not claim one was.
 */
export function useAgentDraft() {
  const [prompt, setPrompt] = useState("");

  function generate(revise = false) {
    const { board, selectedId, patch, addShape, updateBoard, remember } = useSpace.getState();
    if (!board) return;
    const selected = board.shapes.find((shape) => shape.id === selectedId) ?? null;
    const before = snapshot(board);
    const id = () => `log-${crypto.randomUUID().slice(0, 8)}`;
    const entries: AgentEntry[] = [...board.log, { id: id(), kind: "user", text: prompt || "Revise this section", at: new Date().toISOString() }];
    for (const label of ["Draft section", "Check gaps"]) entries.push({ id: id(), kind: "step", label, state: "done" });
    entries.push({ id: id(), kind: "note", text: "Sample draft. No file was read. Teacher edit required." });
    if (revise && selected) {
      const target = selected.kind === "frame" ? board.shapes.find((item) => item.parentId === selected.id && item.kind === "text") ?? selected : selected;
      patch(target.id, { text: `${target.text} (Sample revision, check before use.)` });
      updateBoard({ log: entries });
    } else {
      addShape({
        id: `shape-${crypto.randomUUID().slice(0, 8)}`,
        kind: "frame",
        x: 120 + board.shapes.length * 24,
        y: 140,
        w: 480,
        h: 240,
        text: prompt || "Draft section",
        fill: "#ffffff",
        color: "#1a1a18",
        fontSize: 22,
        fontWeight: 600,
        align: "left",
        opacity: 1,
        radius: 12,
        stroke: "#e6e4de",
        slide: true,
      });
      updateBoard({ log: entries });
    }
    remember(before);
    setPrompt("");
  }

  return { prompt, setPrompt, generate };
}
