"use client";

import { create } from "zustand";
import { nestParts, selectionRoots, useSpace } from "@/components/space-store";
import { newShapeId } from "@/components/space/space-utils";
import type { Shape } from "@/lib/domain";
import { scopeOf } from "@/lib/space-geometry";
import { MAX_SHAPES } from "@/lib/space-limits";
import { cloneSubtrees, hiddenIds, isHidden, isLocked, isTopFrame, lockHolders } from "@/lib/space-ops";

/**
 * The board's clipboard. It lives here, beside the board and outside it, so it survives opening another board.
 * It is in memory only: it is never written to `navigator.clipboard` (and never read from it), and it does not survive a reload.
 */
type ClipboardState = {
  /** The copied subtrees: each root at the top level, at its world position, with its descendants. Ids are the clipboard's own. */
  shapes: Shape[];
  /** The ids of the roots in `shapes`, in board order. */
  roots: string[];
  /** Where each root in `roots` sat when it was copied: its parent's id, or null at the top level. A frame that sat at the top level is a slide and stays there. */
  parents: Record<string, string | null>;
  /** How many times this copy has been pasted. Paste n lands 10 px times n along from the original. */
  pastes: number;
};

export const useSpaceClipboard = create<ClipboardState>(() => ({ shapes: [], roots: [], parents: {}, pastes: 0 }));

/**
 * What a clipboard action did: `nothing` had nothing to act on, `slides` was refused because Slides only holds whole slides,
 * `frame` because a slide would land inside another shape, and `full` because the copies would take the board past `MAX_SHAPES`.
 */
export type ClipResult = "done" | "nothing" | "slides" | "frame" | "full";

/** Forgets the copied shapes. The clipboard outlives a board, so it is emptied when a person signs out or in. */
export function resetClipboard(): void {
  useSpaceClipboard.setState({ shapes: [], roots: [], parents: {}, pastes: 0 });
}

/** One paste or duplicate moves the copy this far down and right, in world pixels. */
const STEP = 10;

const clipId = () => `clip-${crypto.randomUUID().slice(0, 8)}`;

/** A slide: a frame at the top level. */
const isSlide = isTopFrame;

/** The ids of the copies that are roots: those whose parent is not itself a copy. */
const rootIdsOf = (copies: Shape[]) => copies.filter((shape) => !copies.some((other) => other.id === shape.parentId)).map((shape) => shape.id);

/** A parent a copy can be put into: not a locked one (adding to it would change it), and not a hidden one (the copy would be there but unseen). Otherwise the top level. */
const openParent = (shapes: Shape[], id: string | null | undefined) => (id && !isLocked(shapes, id) && !isHidden(shapes, id) ? id : null);

function remember(shapes: Shape[], roots: string[]) {
  const held = cloneSubtrees(shapes, roots, { offset: { x: 0, y: 0 }, parentId: null, newId: clipId });
  const heldRoots = rootIdsOf(held);
  // The copies come back in board order, and so does the list of roots here, so they line up one to one.
  const origin = new Set(roots);
  const originals = shapes.filter((shape) => origin.has(shape.id));
  const parents: Record<string, string | null> = {};
  heldRoots.forEach((id, index) => {
    const parentId = originals[index]?.parentId;
    parents[id] = parentId && shapes.some((shape) => shape.id === parentId) ? parentId : null;
  });
  useSpaceClipboard.setState({ shapes: held, roots: heldRoots, parents, pastes: 0 });
}

/** Adds the copies on top as one history step and selects them. `full` when the board could not hold them, and then nothing changes. */
function place(copies: Shape[]): ClipResult {
  const { board, commit, select } = useSpace.getState();
  const added = nestParts(copies);
  if (!board || board.shapes.length + added.length > MAX_SHAPES) return "full";
  commit((draft) => ({ ...draft, shapes: [...draft.shapes, ...added] }));
  select(rootIdsOf(copies));
  return "done";
}

/** Copies the selected objects. Locked and hidden ones are copied too. In Slides only slides can be copied. */
export function copySelection(): ClipResult {
  const { board, selectedIds } = useSpace.getState();
  if (!board || !selectedIds.length) return "nothing";
  const roots = selectionRoots(board.shapes, selectedIds);
  if (board.mode === "slides" && !roots.every((id) => isSlide(board.shapes.find((shape) => shape.id === id)))) return "slides";
  remember(board.shapes, roots);
  return "done";
}

/** Copies the selected objects and deletes them in one step. A locked object, or one that holds a locked object, stays (the same rule as Delete), and so does a hidden one. */
export function cutSelection(): ClipResult {
  const { board, selectedIds, removeSelected } = useSpace.getState();
  if (!board || !selectedIds.length) return "nothing";
  const held = lockHolders(board.shapes);
  const hidden = hiddenIds(board.shapes);
  const roots = selectionRoots(board.shapes, selectedIds).filter((id) => !held.has(id) && !hidden.has(id));
  if (!roots.length) return "nothing";
  if (board.mode === "slides" && !roots.every((id) => isSlide(board.shapes.find((shape) => shape.id === id)))) return "slides";
  remember(board.shapes, roots);
  removeSelected();
  return "done";
}

/**
 * Pastes the clipboard into the current scope (the selection's common parent, the top level otherwise), 10 px further along each time,
 * keeping each object's place on the canvas. In Slides it only pastes slides, at the top level.
 */
export function pasteClipboard(): ClipResult {
  const { board, selectedIds } = useSpace.getState();
  const { shapes: held, roots, parents, pastes } = useSpaceClipboard.getState();
  if (!board || !roots.length) return "nothing";
  const slides = board.mode === "slides";
  if (slides && !roots.every((id) => isSlide(held.find((shape) => shape.id === id)))) return "slides";
  const scope = slides ? null : openParent(board.shapes, scopeOf(selectedIds, board.shapes));
  // A slide pasted into a group or a frame would stop being one. A frame that was already inside something when it was copied was not a slide, so it can go inside.
  if (scope && roots.some((id) => held.find((shape) => shape.id === id)?.kind === "frame" && !parents[id])) return "frame";
  const next = pastes + 1;
  // The clipboard's shapes sit beside the board's, so the scope and the world positions resolve in one list.
  const copies = cloneSubtrees([...board.shapes, ...held], roots, { offset: { x: next * STEP, y: next * STEP }, parentId: scope, newId: newShapeId });
  const result = place(copies);
  if (result === "done") useSpaceClipboard.setState({ pastes: next });
  return result;
}

/** Copies the selected objects 10 px along, each into the parent it is in, and selects the copies. The clipboard is left alone. A hidden one is not duplicated. */
export function duplicateSelection(): ClipResult {
  const { board, selectedIds } = useSpace.getState();
  if (!board || !selectedIds.length) return "nothing";
  const hidden = hiddenIds(board.shapes);
  const roots = selectionRoots(board.shapes, selectedIds).filter((id) => !hidden.has(id));
  if (!roots.length) return "nothing";
  if (board.mode === "slides" && !roots.every((id) => isSlide(board.shapes.find((shape) => shape.id === id)))) return "slides";
  const byParent = new Map<string | null, string[]>();
  for (const id of roots) {
    const parent = openParent(board.shapes, board.shapes.find((shape) => shape.id === id)?.parentId);
    byParent.set(parent, [...(byParent.get(parent) ?? []), id]);
  }
  // One group at a time, each against the list so far, so no new id can repeat another.
  let list = board.shapes;
  const copies: Shape[] = [];
  for (const [parentId, group] of byParent) {
    const made = cloneSubtrees(list, group, { offset: { x: STEP, y: STEP }, parentId, newId: newShapeId });
    list = [...list, ...made];
    copies.push(...made);
  }
  return place(copies);
}
