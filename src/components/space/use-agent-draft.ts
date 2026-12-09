"use client";

import { useState } from "react";
import { useToast } from "@/components/providers";
import { useSpace } from "@/components/space-store";
import { LOCKED_NOTE } from "@/components/space/space-utils";
import { draftFrame, reviseTargets } from "@/lib/space-log";

export { reviseTargets };

/**
 * The Space agent is still a stub: it adds a sample frame or tags the selection as a sample revision.
 * No file is read, so the log and copy must not claim one was.
 */
export function useAgentDraft() {
  const [prompt, setPrompt] = useState("");
  const toast = useToast();

  /** `revise` edits every selected frame and text in one step; with none selected it drafts a frame, like the side panel's Draft button. */
  function generate(revise = false) {
    const { board, commit, select, selectedIds } = useSpace.getState();
    if (!board) return;
    const next = draftFrame(board, prompt, () => crypto.randomUUID().slice(0, 8), revise ? selectedIds : undefined);
    // A revision with nothing it may edit (all locked) does nothing; it never turns into a new frame.
    if (next.log === board.log) {
      // The inspector's button stays on for a slide whose words are locked, so say why nothing happened.
      if (revise && selectedIds.length && !reviseTargets(board.shapes, selectedIds).length) toast.push(LOCKED_NOTE);
      return;
    }
    // One commit, so one Undo takes back the whole draft: the shapes and the log together.
    commit((draft) => ({ ...draft, ...next }));
    // A new frame is the first of the shapes a draft appends. A revision keeps the selection, even when it gives an empty slide a text part.
    const added = revise ? undefined : next.shapes[board.shapes.length];
    if (added) select([added.id]);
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
