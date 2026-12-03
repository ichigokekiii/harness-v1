"use client";

import { useState } from "react";
import { selectPrimary, splitFrame, useSpace, withShape } from "@/components/space-store";
import type { AgentEntry, Shape } from "@/lib/domain";
import { draftedLabel, frameCount } from "@/lib/space-log";

/**
 * The Space agent is still a stub: it adds a sample frame or tags the selection as a sample revision.
 * No file is read, so the log and copy must not claim one was.
 */
export function useAgentDraft() {
  const [prompt, setPrompt] = useState("");

  function generate(revise = false) {
    const { board, commit, select } = useSpace.getState();
    if (!board) return;
    // Several frames selected: only the primary is revised (until the Agent revises every selection).
    const primary = selectPrimary(useSpace.getState());
    const selected = board.shapes.find((shape) => shape.id === primary) ?? null;
    const id = () => `log-${crypto.randomUUID().slice(0, 8)}`;
    const logWith = (steps: string[]): AgentEntry[] => [
      ...board.log,
      { id: id(), kind: "user", text: prompt || "Revise this section", at: new Date().toISOString() },
      ...steps.map((label): AgentEntry => ({ id: id(), kind: "step", label, state: "done" })),
      { id: id(), kind: "note", text: "Sample draft. No file was read. Teacher review required." },
    ];
    // Each path is one commit, so one Undo takes back the whole draft: the shapes and the log together.
    if (revise && selected) {
      const target = selected.kind === "frame" ? board.shapes.find((item) => item.parentId === selected.id && item.kind === "text") ?? selected : selected;
      const log = logWith(["Draft section", "Check gaps"]);
      commit((draft) => ({ ...withShape(draft, target.id, { text: `${target.text} (Sample revision, check before use.)` }), log }));
    } else {
      const frame: Shape = {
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
      };
      const shapes = [...board.shapes, ...splitFrame(frame)];
      // The log names the frames this draft put on the board, counted from the board itself.
      const log = logWith([draftedLabel(frameCount(shapes) - frameCount(board.shapes)), "Check gaps"]);
      commit((draft) => ({ ...draft, shapes: [...draft.shapes, ...splitFrame(frame)], log }));
      select([frame.id]);
    }
    setPrompt("");
  }

  return { prompt, setPrompt, generate };
}
