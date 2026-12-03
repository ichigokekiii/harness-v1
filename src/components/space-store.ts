"use client";

import { create } from "zustand";
import { normalizeDeg, rotationOf } from "@/lib/space-math";
import type { Board, BoardContent, Shape, Tool } from "@/lib/domain";
import { scopeOf, selectableChildren } from "@/lib/space-geometry";
import { fitAllGroups, lockHolders } from "@/lib/space-ops";

/** What history, save and discard work on: the board without its identity. */
export type Draft = BoardContent;

const HISTORY_LIMIT = 50;

export { normalizeDeg, rotationOf };

/** Older boards have no rotation, and a bad value from the server must not reach CSS. */
function migrateRotation(shape: Shape): Shape {
  const value = shape.rotation;
  if (value === undefined) return shape;
  const next: Shape = { ...shape };
  if (typeof value === "number" && Number.isFinite(value) && normalizeDeg(value) !== 0) next.rotation = normalizeDeg(value);
  else delete next.rotation;
  return next;
}

/** Drops an id whose ancestor is also in the list, so a move, copy or delete acts on each subtree once. Keeps order. */
export function selectionRoots(shapes: Shape[], ids: string[]): string[] {
  const parentOf = new Map(shapes.map((shape) => [shape.id, shape.parentId]));
  const picked = new Set(ids);
  return ids.filter((id) => {
    for (let parent = parentOf.get(id); parent; parent = parentOf.get(parent)) if (picked.has(parent)) return false;
    return true;
  });
}

/** The object the single-object inspector shows. */
export const selectPrimary = (state: SpaceState) => state.selectedIds[0] ?? null;

/** Keeps only ids that still name a shape, once each, in order. */
function existing(shapes: Shape[], ids: string[]) {
  const known = new Set(shapes.map((shape) => shape.id));
  return ids.filter((id, index) => known.has(id) && ids.indexOf(id) === index);
}

/** A new object that holds only the editable parts of a board. Shapes and log are shared, so every edit must build new ones. */
export function contentOf(source: BoardContent): Draft {
  return { title: source.title, mode: source.mode, shapes: source.shapes, log: source.log };
}

/** The history snapshot of a board: the same as its content, taken before a gesture changes it live. */
export function snapshot(board: Board): Draft {
  return contentOf(board);
}

/** Clones the content and puts it in the shape the editor works on: frames split into parts, rotations clean. */
function normalizeContent(source: BoardContent): Draft {
  const copy = structuredClone(contentOf(source));
  return { ...copy, shapes: nestParts(copy.shapes).map(migrateRotation) };
}

function sortKeys(_key: string, value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

const keys = new WeakMap<object, string>();

/** A stable serialization of the content, remembered per object, so comparing on every store update stays cheap. */
function keyOf(source: BoardContent): string {
  const known = keys.get(source);
  if (known !== undefined) return known;
  const text = JSON.stringify([source.title, source.mode, source.shapes, source.log], sortKeys);
  keys.set(source, text);
  return text;
}

function sameParts(a: Draft, b: Draft) {
  return a.title === b.title && a.mode === b.mode && a.shapes === b.shapes && a.log === b.log;
}

/** Equal by value, not only by identity. Serializing is cached per object, so the second look at the same content is free. */
function sameContent(a: Draft, b: Draft) {
  return sameParts(a, b) || keyOf(a) === keyOf(b);
}

function pushPast(past: Draft[], step: Draft) {
  return [...past, step].slice(-HISTORY_LIMIT);
}

export type CommitOptions = {
  /** Repeated commits with the same key make one history step, until `closeEdit()` or any other action. */
  key?: string;
  /** For a gesture that already changed the board live with `patch`: the content before it, to record as the step. */
  before?: Draft;
  /** Compare the result with the base by value, so a change that ends where it began records no step. */
  byValue?: boolean;
};

type SpaceState = {
  board: Board | null;
  past: Draft[];
  future: Draft[];
  /** The last explicit save, normalized like `load()` does. Null only before a board is loaded. */
  saved: Draft | null;
  /** The content last persisted, by autosave or Save. */
  synced: Draft | null;
  /** The key of the edit that may still coalesce. */
  openKey: string | null;
  /** Bumped by every `load()`. A pointer gesture that started under an older epoch belongs to another board and does nothing. */
  epoch: number;
  /** A pointer gesture is changing the board live with `patch`. Autosave waits, and the content counts as changed. */
  gesturing: boolean;
  /** [] is nothing; order is selection order, and the first id is the primary. */
  selectedIds: string[];
  tool: Tool;
  load: (board: Board) => void;
  setTool: (tool: Tool) => void;
  select: (ids: string[]) => void;
  toggleSelect: (id: string) => void;
  selectAll: () => void;
  /** Live preview while a pointer drags. The gesture records its step on pointer-up with `commit(..., { before })`. */
  patch: (id: string, partial: Partial<Shape>) => void;
  /** The only way to change the board with an undo step. */
  commit: (mutator: (draft: Draft) => Draft, opts?: CommitOptions) => void;
  closeEdit: () => void;
  /** Called at the first move of a drag, resize or rotate. */
  beginGesture: () => void;
  /** Pointer-up: records one step from the pre-gesture content. */
  endGesture: (before: Draft) => void;
  /** Pointer-cancel: puts the pre-gesture content back, with no step. */
  abortGesture: (before: Draft) => void;
  markSynced: (content: Draft) => void;
  markSaved: (content: Draft) => void;
  discard: () => void;
  addShape: (shape: Shape) => void;
  removeSelected: () => void;
  reorder: (id: string, direction: -1 | 1) => void;
  updateBoard: (partial: Partial<Pick<Board, "title" | "mode" | "log">>, opts?: CommitOptions) => void;
  undo: () => void;
  redo: () => void;
};

/**
 * The content differs from what was last persisted. Selection, tool and camera never count.
 * A gesture has already moved something by its first move, so both selectors answer yes without serializing the board on every frame.
 */
export const selectUnsynced = (state: SpaceState) => state.gesturing || Boolean(state.board && state.synced && keyOf(state.board) !== keyOf(state.synced));

/** The content differs from the last explicit save. */
export const selectUnsaved = (state: SpaceState) => state.gesturing || Boolean(state.board && state.saved && keyOf(state.board) !== keyOf(state.saved));

/**
 * False while this board holds edits the server has not seen, and when the incoming copy is what the store already holds
 * (a remount, or the cache the autosave just wrote). A refetch must never replace a draft or wipe its history.
 */
export function shouldLoad(state: SpaceState, incoming: Board) {
  if (!state.board || state.board.id !== incoming.id || !state.synced) return true;
  if (selectUnsynced(state)) return false;
  return keyOf(normalizeContent(incoming)) !== keyOf(state.synced);
}

export const useSpace = create<SpaceState>((set, get) => ({
  board: null,
  past: [],
  future: [],
  saved: null,
  synced: null,
  openKey: null,
  epoch: 0,
  gesturing: false,
  selectedIds: [],
  tool: "select",
  load: (incoming) => {
    const content = normalizeContent(incoming);
    const saved = incoming.saved ? normalizeContent(incoming.saved) : content;
    // The board keeps its identity only. `saved` lives beside it, so a copy on the board could go stale.
    const identity: Board = { ...incoming, shapes: [], log: [] };
    delete identity.saved;
    set((state) => ({
      epoch: state.epoch + 1,
      board: { ...identity, ...content },
      past: [],
      future: [],
      saved,
      synced: content,
      openKey: null,
      gesturing: false,
      selectedIds: content.shapes[0] ? [content.shapes[0].id] : [],
    }));
  },
  setTool: (tool) => set({ tool }),
  select: (ids) => set((state) => ({ selectedIds: existing(state.board?.shapes ?? [], ids), openKey: null })),
  toggleSelect: (id) =>
    set((state) => {
      if (!state.board?.shapes.some((shape) => shape.id === id)) return state;
      return { openKey: null, selectedIds: state.selectedIds.includes(id) ? state.selectedIds.filter((item) => item !== id) : [...state.selectedIds, id] };
    }),
  // The children of the selection's common parent (the top level when nothing is selected or the parents differ), without hidden or locked ones.
  selectAll: () =>
    set((state) => {
      if (!state.board) return state;
      const { shapes } = state.board;
      return { openKey: null, selectedIds: selectableChildren(shapes, scopeOf(state.selectedIds, shapes)) };
    }),
  patch: (id, partial) =>
    set((state) => ({
      board: state.board
        ? { ...state.board, shapes: state.board.shapes.map((shape) => (shape.id === id ? { ...shape, ...partial } : shape)) }
        : null,
    })),
  commit: (mutator, opts) =>
    set((state) => {
      if (!state.board) return state;
      const current = contentOf(state.board);
      // A group's box follows its children, so a child edit and the group's new box are one step.
      const edited = mutator(current);
      const fitted = fitAllGroups(edited.shapes);
      const next = fitted === edited.shapes ? edited : { ...edited, shapes: fitted };
      const base = opts?.before ?? current;
      if (opts?.byValue ? sameContent(next, base) : sameParts(next, base)) return state;
      const coalesce = opts?.key !== undefined && opts.before === undefined && opts.key === state.openKey;
      return {
        board: { ...state.board, ...contentOf(next) },
        past: coalesce ? state.past : pushPast(state.past, base),
        future: [],
        openKey: opts?.key ?? null,
        selectedIds: existing(next.shapes, state.selectedIds),
      };
    }),
  closeEdit: () => set((state) => (state.openKey === null ? state : { openKey: null })),
  beginGesture: () => set((state) => (state.gesturing ? state : { gesturing: true })),
  endGesture: (before) => {
    set({ gesturing: false });
    get().commit((draft) => draft, { before, byValue: true });
  },
  abortGesture: (before) => set((state) => ({ gesturing: false, board: state.board ? { ...state.board, ...contentOf(before) } : null })),
  markSynced: (content) => set({ synced: content }),
  markSaved: (content) => set({ saved: content, synced: content }),
  discard: () => {
    const { saved, commit } = get();
    if (saved) commit(() => saved, { byValue: true });
  },
  addShape: (shape) => {
    if (!get().board) return;
    get().commit((draft) => ({ ...draft, shapes: [...draft.shapes, ...splitFrame(shape)] }));
    get().select([shape.id]);
  },
  removeSelected: () => {
    const { board, selectedIds, commit } = get();
    if (!board || !selectedIds.length) return;
    // A locked shape is not deleted from the canvas. Unlock it first.
    commit((draft) => {
      // A shape that holds a locked one is kept too, or deleting it would take the locked one with it.
      const kept = lockHolders(draft.shapes);
      return { ...draft, shapes: dropIds(draft.shapes, selectionRoots(draft.shapes, selectedIds).filter((id) => !kept.has(id))) };
    });
  },
  reorder: (id, direction) =>
    get().commit((draft) => {
      const index = draft.shapes.findIndex((shape) => shape.id === id);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= draft.shapes.length) return draft;
      const shapes = [...draft.shapes];
      const [item] = shapes.splice(index, 1);
      if (!item) return draft;
      shapes.splice(next, 0, item);
      return { ...draft, shapes };
    }),
  updateBoard: (partial, opts) => get().commit((draft) => ({ ...draft, ...partial }), opts),
  undo: () =>
    set((state) => {
      const previous = state.past.at(-1);
      if (!previous || !state.board) return state;
      return {
        past: state.past.slice(0, -1),
        future: [contentOf(state.board), ...state.future],
        openKey: null,
        selectedIds: existing(previous.shapes, state.selectedIds),
        board: { ...state.board, ...contentOf(previous) },
      };
    }),
  redo: () =>
    set((state) => {
      const next = state.future[0];
      if (!next || !state.board) return state;
      return {
        past: pushPast(state.past, contentOf(state.board)),
        future: state.future.slice(1),
        openKey: null,
        selectedIds: existing(next.shapes, state.selectedIds),
        board: { ...state.board, ...contentOf(next) },
      };
    }),
}));

/** One shape changed, or the same draft back when nothing in `partial` differs, so a no-op never records a step. */
export function withShape(draft: Draft, id: string, partial: Partial<Shape>): Draft {
  const target = draft.shapes.find((shape) => shape.id === id);
  if (!target) return draft;
  const same = (Object.keys(partial) as (keyof Shape)[]).every((key) => target[key] === partial[key]);
  if (same) return draft;
  return { ...draft, shapes: draft.shapes.map((shape) => (shape.id === id ? { ...shape, ...partial } : shape)) };
}

export function splitFrame(shape: Shape): Shape[] {
  if (shape.kind !== "frame" || shape.parentId || (!shape.text && !shape.image)) return [shape];
  const parent: Shape = { ...shape, text: "", image: undefined };
  const parts: Shape[] = [parent];
  if (shape.text) {
    parts.push({
      ...shape,
      id: `${shape.id}-text`,
      parentId: shape.id,
      kind: "text",
      x: 24,
      y: 28,
      w: shape.image ? Math.round(shape.w * 0.52) : shape.w - 48,
      h: shape.h - 56,
      fill: "transparent",
      stroke: "transparent",
      image: undefined,
      slide: false,
      radius: 0,
    });
  }
  if (shape.image) {
    parts.push({
      ...shape,
      id: `${shape.id}-image`,
      parentId: shape.id,
      kind: "rect",
      x: Math.round(shape.w * 0.58),
      y: 0,
      w: Math.round(shape.w * 0.42),
      h: shape.h,
      text: "",
      fill: "transparent",
      stroke: "transparent",
      slide: false,
      radius: 0,
    });
  }
  return parts;
}

export function nestParts(shapes: Shape[]): Shape[] {
  const parents = new Set(shapes.map((shape) => shape.parentId).filter((id): id is string => Boolean(id)));
  return shapes.flatMap((shape) => {
    if (shape.parentId) return [shape];
    if (shape.kind === "frame" && !parents.has(shape.id)) return splitFrame(shape);
    return [shape];
  });
}

function dropIds(shapes: Shape[], roots: string[]) {
  const drop = new Set(roots);
  let grew = true;
  while (grew) {
    grew = false;
    for (const shape of shapes) {
      if (shape.parentId && drop.has(shape.parentId) && !drop.has(shape.id)) {
        drop.add(shape.id);
        grew = true;
      }
    }
  }
  return shapes.filter((shape) => !drop.has(shape.id));
}
