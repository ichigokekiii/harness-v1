"use client";

import { useState } from "react";
import { selectionRoots, splitFrame, useSpace, withShape } from "@/components/space-store";
import { newShapeId } from "@/components/space/space-utils";
import type { AgentEntry, Shape } from "@/lib/domain";
import { lockedIds } from "@/lib/space-ops";
import { capLog, draftedLabel, frameCount } from "@/lib/space-log";
import { clipText } from "@/lib/space-limits";

/**
 * What a revision edits: for each selected top-level frame, its text part (or the frame itself when it has none), and each selected
 * text shape. Locked shapes and every other kind are left out. Each shape appears once.
 */
export function reviseTargets(shapes: Shape[], ids: string[]): Shape[] {
  const locked = lockedIds(shapes);
  const targets = new Map<string, Shape>();
  for (const id of selectionRoots(shapes, ids)) {
    const shape = shapes.find((item) => item.id === id);
    if (!shape || locked.has(id) || (shape.kind !== "frame" && shape.kind !== "text")) continue;
    const target = shape.kind === "frame" ? shapes.find((item) => item.parentId === shape.id && item.kind === "text" && !locked.has(item.id)) ?? shape : shape;
    targets.set(target.id, target);
  }
  return [...targets.values()];
}

/**
 * The Space agent is still a stub: it adds a sample frame or tags the selection as a sample revision.
 * No file is read, so the log and copy must not claim one was.
 */
export function useAgentDraft() {
  const [prompt, setPrompt] = useState("");

  /** `revise` edits every selected frame and text in one step; with none selected it drafts a frame, like the side panel's Draft button. */
  function generate(revise = false) {
    const { board, commit, select, selectedIds } = useSpace.getState();
    if (!board) return;
    const targets = revise ? reviseTargets(board.shapes, selectedIds) : [];
    // A revision with nothing it may edit (all locked) does nothing; it never turns into a new frame.
    if (revise && !targets.length) return;
    const id = () => `log-${crypto.randomUUID().slice(0, 8)}`;
    // The server refuses a text over its limit, and one refused save blocks every later one, so nothing the stub writes is longer than that.
    const said = clipText(prompt);
    const logWith = (steps: string[]): AgentEntry[] =>
      capLog([
        ...board.log,
        { id: id(), kind: "user", text: said || "Revise this section", at: new Date().toISOString() },
        ...steps.map((label): AgentEntry => ({ id: id(), kind: "step", label, state: "done" })),
        { id: id(), kind: "note", text: "Sample draft. No file was read. Teacher review required." },
      ]);
    // Each path is one commit, so one Undo takes back the whole draft: the shapes and the log together.
    if (targets.length) {
      const log = logWith(["Draft section", "Check gaps"]);
      commit((draft) => ({
        ...targets.reduce((next, target) => withShape(next, target.id, { text: clipText(`${target.text} (Sample revision, check before use.)`) }), draft),
        log,
      }));
    } else {
      const frame: Shape = {
        id: newShapeId(),
        kind: "frame",
        x: 120 + board.shapes.length * 24,
        y: 140,
        w: 480,
        h: 240,
        text: said || "Draft section",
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

  /** The toolbar's Generate: revises the selected frames and text; else drafts from the prompt; with no prompt it only focuses it. */
  function generateFromToolbar() {
    const { board, selectedIds, focusAgent } = useSpace.getState();
    if (!board) return;
    if (reviseTargets(board.shapes, selectedIds).length) generate(true);
    else if (prompt.trim()) generate(false);
    else focusAgent();
  }

  return { prompt, setPrompt, generate, generateFromToolbar };
}
