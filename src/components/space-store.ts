"use client";

import { create } from "zustand";
import type { AgentEntry, Board, Shape, Tool } from "@/lib/domain";

type Snap = { shapes: Shape[]; log: AgentEntry[] };

export function normalizeDeg(value: number) {
  if (!Number.isFinite(value)) return 0;
  const deg = ((value % 360) + 360) % 360;
  return Math.round(deg * 10) / 10;
}

export function rotationOf(shape: Shape) {
  const value = shape.rotation;
  return typeof value === "number" ? normalizeDeg(value) : 0;
}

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

type SpaceState = {
  board: Board | null;
  past: Snap[];
  future: Snap[];
  /** [] is nothing; order is selection order, and the first id is the primary. */
  selectedIds: string[];
  tool: Tool;
  load: (board: Board) => void;
  setTool: (tool: Tool) => void;
  select: (ids: string[]) => void;
  toggleSelect: (id: string) => void;
  selectAll: () => void;
  patch: (id: string, partial: Partial<Shape>) => void;
  remember: (before: Snap) => void;
  addShape: (shape: Shape) => void;
  removeSelected: () => void;
  reorder: (id: string, direction: -1 | 1) => void;
  updateBoard: (partial: Partial<Pick<Board, "title" | "mode" | "log">>) => void;
  undo: () => void;
  redo: () => void;
};

export const useSpace = create<SpaceState>((set) => ({
  board: null,
  past: [],
  future: [],
  selectedIds: [],
  tool: "select",
  load: (board) => {
    const shapes = nestParts(structuredClone(board.shapes)).map(migrateRotation);
    set({ board: { ...structuredClone(board), shapes }, past: [], future: [], selectedIds: shapes[0] ? [shapes[0].id] : [] });
  },
  setTool: (tool) => set({ tool }),
  select: (ids) => set((state) => ({ selectedIds: existing(state.board?.shapes ?? [], ids) })),
  toggleSelect: (id) =>
    set((state) => {
      if (!state.board?.shapes.some((shape) => shape.id === id)) return state;
      return { selectedIds: state.selectedIds.includes(id) ? state.selectedIds.filter((item) => item !== id) : [...state.selectedIds, id] };
    }),
  // The children of the selection's common parent (the top level when nothing is selected or the parents differ).
  selectAll: () =>
    set((state) => {
      if (!state.board) return state;
      const { shapes } = state.board;
      const parents = new Set(state.selectedIds.map((id) => shapes.find((shape) => shape.id === id)?.parentId));
      const scope = parents.size === 1 ? [...parents][0] : undefined;
      return { selectedIds: shapes.filter((shape) => shape.parentId === scope).map((shape) => shape.id) };
    }),
  patch: (id, partial) =>
    set((state) => ({
      board: state.board
        ? { ...state.board, shapes: state.board.shapes.map((shape) => (shape.id === id ? { ...shape, ...partial } : shape)) }
        : null,
    })),
  remember: (before) => set((state) => ({ past: [...state.past, before].slice(-50), future: [] })),
  addShape: (shape) =>
    set((state) => {
      if (!state.board) return state;
      const before = { shapes: structuredClone(state.board.shapes), log: structuredClone(state.board.log) };
      const pieces = splitFrame(shape);
      return {
        past: [...state.past, before].slice(-50),
        future: [],
        selectedIds: [shape.id],
        board: { ...state.board, shapes: [...state.board.shapes, ...pieces] },
      };
    }),
  removeSelected: () =>
    set((state) => {
      if (!state.board || !state.selectedIds.length) return state;
      const before = { shapes: structuredClone(state.board.shapes), log: structuredClone(state.board.log) };
      return {
        past: [...state.past, before].slice(-50),
        future: [],
        selectedIds: [],
        board: { ...state.board, shapes: dropIds(state.board.shapes, selectionRoots(state.board.shapes, state.selectedIds)) },
      };
    }),
  reorder: (id, direction) =>
    set((state) => {
      if (!state.board) return state;
      const index = state.board.shapes.findIndex((shape) => shape.id === id);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= state.board.shapes.length) return state;
      const shapes = [...state.board.shapes];
      const [item] = shapes.splice(index, 1);
      if (!item) return state;
      shapes.splice(next, 0, item);
      const before = { shapes: structuredClone(state.board.shapes), log: structuredClone(state.board.log) };
      return { past: [...state.past, before].slice(-50), future: [], board: { ...state.board, shapes } };
    }),
  updateBoard: (partial) => set((state) => ({ board: state.board ? { ...state.board, ...partial } : null })),
  undo: () =>
    set((state) => {
      const previous = state.past.at(-1);
      if (!previous || !state.board) return state;
      const current = { shapes: structuredClone(state.board.shapes), log: structuredClone(state.board.log) };
      return {
        past: state.past.slice(0, -1),
        future: [current, ...state.future],
        selectedIds: existing(previous.shapes, state.selectedIds),
        board: { ...state.board, shapes: previous.shapes, log: previous.log },
      };
    }),
  redo: () =>
    set((state) => {
      const next = state.future[0];
      if (!next || !state.board) return state;
      const current = { shapes: structuredClone(state.board.shapes), log: structuredClone(state.board.log) };
      return {
        past: [...state.past, current],
        future: state.future.slice(1),
        selectedIds: existing(next.shapes, state.selectedIds),
        board: { ...state.board, shapes: next.shapes, log: next.log },
      };
    }),
}));

export function snapshot(board: Board): Snap {
  return { shapes: structuredClone(board.shapes), log: structuredClone(board.log) };
}

function splitFrame(shape: Shape): Shape[] {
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
