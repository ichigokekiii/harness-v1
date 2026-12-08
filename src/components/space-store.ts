"use client";

import { create } from "zustand";
import { type Camera, clampZoom, FIT_PADDING, normalizeDeg, rotationOf, zoomAround } from "@/lib/space-math";
import type { Board, BoardContent, Shape, Tool } from "@/lib/domain";
import { type CanvasLayout, type SnapLine, boundsOf, canvasLayout, firstSelectable, fitAllBounds, fitCamera, fitSelectionBounds, scopeOf, selectableChildren, slidePadding, worldOf } from "@/lib/space-geometry";
import { type Align, type Arrange, alignShapes, fitAllGroups, groupShapes, hiddenIds, holdsTopFrame, isHidden, isLocked, lockHolders, moveSelection, moveSiblings, selectionRoots, toggleHidden, toggleLocked, ungroupShapes } from "@/lib/space-ops";
import { newShapeId } from "@/components/space/space-utils";
import { MAX_SHAPES } from "@/lib/space-limits";
import { nestParts, sortKeys, splitFrame } from "@/lib/space-parts";
import { type PresentEvent, type PresentState, present } from "@/lib/space-present";
import { GRID, type SlideMove, type SlidesView, moveSlides, slides, viewOf } from "@/lib/space-slides";
import { type FramePresetId, framePresets, slideFrame } from "@/lib/space-templates";

/** What history, save and discard work on: the board without its identity. */
export type Draft = BoardContent;

const HISTORY_LIMIT = 50;

export { nestParts, normalizeDeg, rotationOf, selectionRoots, splitFrame };

/** Older boards have no rotation, and a bad value from the server must not reach CSS. */
function migrateRotation(shape: Shape): Shape {
  const value = shape.rotation;
  if (value === undefined) return shape;
  const next: Shape = { ...shape };
  if (typeof value === "number" && Number.isFinite(value) && normalizeDeg(value) !== 0) next.rotation = normalizeDeg(value);
  else delete next.rotation;
  return next;
}

/** The object the single-object inspector shows. */
export const selectPrimary = (state: SpaceState) => state.selectedIds[0] ?? null;

/** What the canvas section shows now. */
export const selectLayout = (state: SpaceState): CanvasLayout => (state.board ? canvasLayout(state.board.mode, state.slidesView) : "free");

/** The slide the canvas has open, or null on the grid and in Freeform. */
export const selectOpenSlide = (state: SpaceState) => (state.board?.mode === "slides" && state.slidesView.kind === "slide" ? state.slidesView.id : null);

/** The margin a fit keeps: an open slide's own, and the plain one in Freeform. */
const fitPadding = (state: SpaceState) => (selectLayout(state) === "slide" ? slidePadding(state.viewport.w) : FIT_PADDING);

/**
 * Why Slides refuses to group or align this selection, or null in Freeform. On the grid a selection of slides is told that frames stay
 * at the top level; anything else is told to switch to Freeform.
 */
export function slideRefusal(shapes: Shape[], layout: CanvasLayout, ids: string[]): "slides" | "frame" | null {
  if (layout === "free") return null;
  return layout === "grid" && holdsTopFrame(shapes, ids) ? "frame" : "slides";
}

/** An open slide shows only itself and what is inside it, so a selection that reaches outside goes back to the grid, where it is not hidden. */
function viewHolding(shapes: Shape[], view: SlidesView, ids: string[]): SlidesView {
  if (view.kind !== "slide") return view;
  const parents = new Map(shapes.map((shape) => [shape.id, shape.parentId]));
  const inside = (id: string) => {
    const seen = new Set<string>();
    for (let step: string | undefined = id; step && !seen.has(step); step = parents.get(step)) {
      if (step === view.id) return true;
      seen.add(step);
    }
    return false;
  };
  return ids.every(inside) ? view : GRID;
}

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

/** The view for the content about to be shown: a mode change goes back to the grid and puts the tool down, and a slide that is no longer one goes back too. */
function viewAfter(view: SlidesView, from: Draft, to: Draft): { slidesView: SlidesView; tool?: Tool } {
  return from.mode === to.mode ? { slidesView: viewOf(to.shapes, view) } : { slidesView: GRID, tool: "select" };
}

/** The side panel's tabs. The tab lives here so the toolbar's Chat button can open the Agent. */
export type PanelTab = "agent" | "library" | "layers";

export type CommitOptions = {
  /** Repeated commits with the same key make one history step, until `closeEdit()` or any other action. */
  key?: string;
  /** For a gesture that already changed the board live with `patch`: the content before it, to record as the step. */
  before?: Draft;
  /** Compare the result with the base by value, so a change that ends where it began records no step. */
  byValue?: boolean;
};

/** What group and ungroup did: `nothing` had nothing to act on, `slides` was refused because Slides has no groups, `frame` because a slide cannot go into a group. */
export type GroupResult = "done" | "nothing" | "slides" | "frame";

/** The right-click menu: where it opens (screen pixels), what had focus (it gets it back), and whether it is for the selection or the empty canvas. */
export type ContextMenuState = { x: number; y: number; from: HTMLElement | null; onShape: boolean };

/** What an edit that has nothing to refuse did: `nothing` had nothing to act on. */
export type EditResult = "done" | "nothing";

/** What moving slides did: `first` and `last` are already at that end; `nothing` had no slide to move, or it already sits at that place. */
export type SlideMoveResult = EditResult | "first" | "last";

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
  /** The guides a move or resize is snapping to right now. Only while a pointer drags; never content, never in history. */
  guides: SnapLine[];
  /** The grid of slides, or the one that is open. Only Slides shows it. Not content. */
  slidesView: SlidesView;
  /** [] is nothing; order is selection order, and the first id is the primary. */
  selectedIds: string[];
  /** What the announcer says in place of the selection count, until the selection next changes. Not content. */
  message: string | null;
  /** Counts the calls to `say`, so the same line twice is spoken twice. */
  said: number;
  tool: Tool;
  /** The frame size last picked, for the Frame tool and Add slide. Null until one is picked. Not content. */
  framePreset: FramePresetId | null;
  /** Remembers a frame size and arms Frame. */
  pickFramePreset: (framePreset: FramePresetId) => void;
  /** The open right-click menu, or null. Not content. */
  contextMenu: ContextMenuState | null;
  /** The open shortcut sheet and what had focus (it gets it back), or null. Not content. */
  shortcutSheet: { from: HTMLElement | null } | null;
  /** Present mode: the slide on screen, or idle. Not content. */
  presentation: PresentState;
  /** Moves Present. Starting it puts away the menu, the shortcut sheet and a held Space. */
  dispatchPresent: (event: PresentEvent) => void;
  /** Which side panel tab is open. Not content. */
  panelTab: PanelTab;
  /** Bumped by every `focusAgent()`. The side panel focuses the prompt when it changes, and a compact screen shows the Agent pane. */
  agentFocus: number;
  /** Space is held: the canvas acts as if the hand tool were on, until the key comes up. Not content. */
  spaceHeld: boolean;
  /** Where the canvas is looking: pan (x, y in stage pixels) and zoom. Not content: never saved, never in history. */
  camera: Camera;
  /** The canvas stage size in pixels, kept by the canvas. Fit and keyboard zoom need it. */
  viewport: { w: number; h: number };
  load: (board: Board) => void;
  setTool: (tool: Tool) => void;
  /** Announces `message`. Call it after the edit it describes, or that edit's selection change clears it. */
  say: (message: string) => void;
  /** Replaces the guides drawn over the canvas. An empty list clears them. */
  setGuides: (guides: SnapLine[]) => void;
  openContextMenu: (menu: ContextMenuState) => void;
  closeContextMenu: () => void;
  openShortcutSheet: (from: HTMLElement | null) => void;
  closeShortcutSheet: () => void;
  setPanelTab: (tab: PanelTab) => void;
  /** Opens the Agent tab and asks for the prompt to take focus (and, on a compact screen, for the Agent pane). */
  focusAgent: () => void;
  setSpaceHeld: (held: boolean) => void;
  setCamera: (camera: Camera) => void;
  setViewport: (viewport: { w: number; h: number }) => void;
  /** Shows everything the canvas draws (an open slide: that slide). The grid has no camera. */
  fitAll: () => void;
  /** Shows the selected shapes. Does nothing when none is drawn. */
  fitSelection: () => void;
  /** Zoom to this percentage about the center of the stage. */
  zoomTo: (percent: number) => void;
  /** Multiplies the zoom, keeping the stage point `around` (the center by default) fixed on screen. */
  zoomBy: (factor: number, around?: { x: number; y: number }) => void;
  /** Opens a slide, selects it and fits the camera to its box. Ignores an id that is not a slide. */
  openSlide: (id: string) => void;
  /** Back to the grid, with the slide that was open selected. */
  closeSlide: () => void;
  /** Appends an empty slide (16:9 unless another size was picked) after the last one and selects it, as one step. `full` when the board holds `MAX_SHAPES`. */
  addSlide: () => EditResult | "full";
  /** Reorders the selected slides in the deck, as one step. */
  moveSlides: (to: SlideMove) => SlideMoveResult;
  select: (ids: string[]) => void;
  toggleSelect: (id: string) => void;
  selectAll: () => void;
  /** Live preview while a pointer drags. The gesture records its step on pointer-up with `commit(..., { before })`. */
  patch: (id: string, partial: Partial<Shape>) => void;
  /** `patch` for several shapes in one update, so a drag of many objects is one render. */
  patchMany: (partials: Map<string, Partial<Shape>>) => void;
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
  /** Deletes the selected roots, except locked ones, ones that hold a locked shape, and hidden ones (which can be shown and then deleted). */
  removeSelected: () => void;
  /** Moves the selected roots in the stacking order of their siblings. `nothing` when none can move (already at that end), which records no step. */
  arrange: (op: Arrange) => EditResult;
  /** Locks the selected roots, or unlocks them when all are locked. The selection stays, so the inspector can offer Unlock. */
  toggleLock: () => EditResult;
  /** Hides the selected roots, or shows them when all are hidden. Hidden shapes drop out of the selection. */
  toggleHide: () => EditResult;
  /** Lock or hide one Layers row, whatever is selected. One step. A flag a parent already imposes cannot be flipped from the child, so that returns `nothing`. */
  toggleLayerFlag: (id: string, flag: "locked" | "hidden") => EditResult;
  /** Groups the selected roots (two or more, Freeform only) and selects the group. `nothing` when fewer than two can be grouped; `slides` and `frame` (a slide in the selection) are refusals (see `slideRefusal`). */
  groupSelected: () => GroupResult;
  /** Takes the selected groups apart and selects the freed children. `nothing` when no unlocked group is selected; `slides` is a refusal. */
  ungroupSelected: () => GroupResult;
  /** Lines the selected roots up on one edge or center of their world box (Freeform only) as one step. `nothing` when nothing moves; `slides` is a refusal. */
  alignSelected: (how: Align) => GroupResult;
  /** Moves the selected roots by one world delta (the multi inspector's X and Y), coalesced by `key`. Freeform only, like align. */
  moveSelected: (dx: number, dy: number, key: string) => GroupResult;
  updateBoard: (partial: Partial<Pick<Board, "title" | "mode" | "log">>, opts?: CommitOptions) => void;
  undo: () => void;
  redo: () => void;
};

/**
 * The content differs from what was last persisted. Selection, tool and camera never count.
 * A gesture has already moved something by its first move, so both selectors answer yes without serializing the board on every frame.
 */
export const selectUnsynced = (state: SpaceState) => state.gesturing || Boolean(state.board && state.synced && keyOf(state.board) !== keyOf(state.synced));

/** A finished edit the server has not seen. A drag in progress is a live preview, not an edit yet, so it is not sent when the page is hidden. */
export const selectFlushable = (state: SpaceState) => !state.gesturing && selectUnsynced(state);

/** The content differs from the last explicit save. */
export const selectUnsaved = (state: SpaceState) => state.gesturing || Boolean(state.board && state.saved && keyOf(state.board) !== keyOf(state.saved));

/**
 * False while this board holds edits the server has not seen, and when the incoming copy is what the store already holds
 * (a remount, or the cache the autosave just wrote). A refetch must never replace a draft or wipe its history.
 */
export function shouldLoad(state: SpaceState, incoming: Board) {
  if (!state.board || state.board.id !== incoming.id || !state.synced) return true;
  if (selectUnsynced(state)) return false;
  // Both sides in the shape the editor works on: what the autosave stored (a frame with text and no text part, say) would otherwise look new.
  return keyOf(normalizeContent(incoming)) !== keyOf(normalizeContent(state.synced));
}

/** The state with the zoom set to `z` (clamped) about `around`, or the stage center. The same state when the zoom does not change. */
function zoomedTo(state: SpaceState, z: number, around?: { x: number; y: number }): SpaceState | Pick<SpaceState, "camera"> {
  const next = clampZoom(z);
  if (next === state.camera.z) return state;
  const at = around ?? { x: state.viewport.w / 2, y: state.viewport.h / 2 };
  return { camera: zoomAround(state.camera, at.x, at.y, next) };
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
  guides: [],
  slidesView: GRID,
  selectedIds: [],
  message: null,
  said: 0,
  tool: "select",
  framePreset: null,
  contextMenu: null,
  shortcutSheet: null,
  presentation: { kind: "idle" },
  panelTab: "agent",
  agentFocus: 0,
  spaceHeld: false,
  camera: { x: 48, y: 48, z: 1 },
  viewport: { w: 0, h: 0 },
  load: (incoming) => {
    const content = normalizeContent(incoming);
    const saved = incoming.saved ? normalizeContent(incoming.saved) : content;
    // The board keeps its identity only. `saved` lives beside it, so a copy on the board could go stale.
    const identity: Board = { ...incoming, shapes: [], log: [] };
    delete identity.saved;
    const first = firstSelectable(content.shapes, content.mode);
    set((state) => ({
      epoch: state.epoch + 1,
      board: { ...identity, ...content },
      past: [],
      future: [],
      saved,
      synced: content,
      openKey: null,
      gesturing: false,
      guides: [],
      contextMenu: null,
      shortcutSheet: null,
      slidesView: GRID,
      message: null,
      presentation: { kind: "idle" },
      // A board opens with a shape the canvas draws and shows, so Delete and the arrows never act on something unseen.
      selectedIds: first ? [first] : [],
    }));
  },
  setTool: (tool) => set({ tool }),
  pickFramePreset: (framePreset) => set({ framePreset, tool: "frame" }),
  dispatchPresent: (event) =>
    set((state) => {
      const presentation = present(state.presentation, event);
      if (presentation === state.presentation) return state;
      return event.type === "start" ? { presentation, contextMenu: null, shortcutSheet: null, spaceHeld: false } : { presentation };
    }),
  say: (message) => set((state) => ({ message, said: state.said + 1 })),
  setGuides: (guides) => set((state) => (state.guides.length === 0 && guides.length === 0 ? state : { guides })),
  openContextMenu: (contextMenu) => set({ contextMenu }),
  closeContextMenu: () => set((state) => (state.contextMenu === null ? state : { contextMenu: null })),
  openShortcutSheet: (from) => set({ shortcutSheet: { from } }),
  closeShortcutSheet: () => set((state) => (state.shortcutSheet === null ? state : { shortcutSheet: null })),
  setPanelTab: (panelTab) => set({ panelTab }),
  focusAgent: () => set((state) => ({ panelTab: "agent", agentFocus: state.agentFocus + 1 })),
  setSpaceHeld: (spaceHeld) => set((state) => (state.spaceHeld === spaceHeld ? state : { spaceHeld })),
  setCamera: (camera) => set({ camera }),
  setViewport: (viewport) => set((state) => (state.viewport.w === viewport.w && state.viewport.h === viewport.h ? state : { viewport })),
  fitAll: () =>
    set((state) => {
      const bounds = state.board && selectLayout(state) !== "grid" ? fitAllBounds(state.board.shapes, selectOpenSlide(state)) : null;
      return bounds && state.viewport.w > 0 ? { camera: fitCamera(bounds, state.viewport, fitPadding(state)) } : state;
    }),
  fitSelection: () =>
    set((state) => {
      const bounds = state.board && selectLayout(state) !== "grid" ? fitSelectionBounds(state.board.shapes, state.selectedIds, selectOpenSlide(state)) : null;
      return bounds && state.viewport.w > 0 ? { camera: fitCamera(bounds, state.viewport, fitPadding(state)) } : state;
    }),
  zoomTo: (percent) => set((state) => zoomedTo(state, percent / 100)),
  zoomBy: (factor, around) => set((state) => zoomedTo(state, state.camera.z * factor, around)),
  openSlide: (id) =>
    set((state) => {
      if (!state.board) return state;
      const { shapes } = state.board;
      const slidesView = viewOf(shapes, { kind: "slide", id });
      if (slidesView === GRID) return state;
      // The slide's stored box: an open slide is drawn where it is.
      const bounds = boundsOf([id], worldOf(shapes));
      const camera = bounds && state.viewport.w > 0 ? fitCamera(bounds, state.viewport, slidePadding(state.viewport.w)) : state.camera;
      return { slidesView, selectedIds: [id], openKey: null, camera, tool: "select" };
    }),
  closeSlide: () => set((state) => (state.slidesView.kind === "slide" ? { slidesView: GRID, selectedIds: [state.slidesView.id], openKey: null, tool: "select" } : state)),
  addSlide: () => {
    const { board, framePreset, commit, select } = get();
    if (!board) return "nothing";
    if (board.shapes.length >= MAX_SHAPES) return "full";
    const last = slides(board.shapes).at(-1);
    // Beside the last slide, so Freeform does not stack them. The first one starts where a template's does.
    const frame = slideFrame({ id: newShapeId(), x: last ? last.x + last.w + 40 : 96, y: last?.y ?? 96, text: "", fontSize: 24, fontWeight: 600 });
    const size = framePresets.find((item) => item.id === framePreset);
    const added = size ? { ...frame, w: size.w, h: size.h } : frame;
    const at = last ? board.shapes.indexOf(last) + 1 : board.shapes.length;
    commit((draft) => ({ ...draft, shapes: [...draft.shapes.slice(0, at), added, ...draft.shapes.slice(at)] }));
    select([added.id]);
    return "done";
  },
  moveSlides: (to) => {
    const { board, selectedIds, commit } = get();
    if (!board) return "nothing";
    const next = moveSlides(board.shapes, selectedIds, to);
    if (next !== board.shapes) {
      commit((draft) => ({ ...draft, shapes: next }));
      return "done";
    }
    if (typeof to !== "string" || !slides(board.shapes).some((slide) => selectedIds.includes(slide.id))) return "nothing";
    return to === "earlier" ? "first" : "last";
  },
  select: (ids) =>
    set((state) => {
      const shapes = state.board?.shapes ?? [];
      const selectedIds = existing(shapes, ids);
      return { selectedIds, openKey: null, slidesView: viewHolding(shapes, state.slidesView, selectedIds) };
    }),
  toggleSelect: (id) =>
    set((state) => {
      if (!state.board?.shapes.some((shape) => shape.id === id)) return state;
      const selectedIds = state.selectedIds.includes(id) ? state.selectedIds.filter((item) => item !== id) : [...state.selectedIds, id];
      return { openKey: null, selectedIds, slidesView: viewHolding(state.board.shapes, state.slidesView, selectedIds) };
    }),
  // The children of the selection's common parent (the top level when nothing is selected or the parents differ), without hidden or locked ones.
  // Slides: its frames, and with a slide open that is the one frame on screen.
  selectAll: () =>
    set((state) => {
      if (!state.board) return state;
      const { shapes } = state.board;
      const openId = selectOpenSlide(state);
      if (openId) return { openKey: null, selectedIds: [openId] };
      return { openKey: null, selectedIds: selectableChildren(shapes, scopeOf(state.selectedIds, shapes), state.board.mode) };
    }),
  patch: (id, partial) =>
    set((state) => ({
      board: state.board
        ? { ...state.board, shapes: state.board.shapes.map((shape) => (shape.id === id ? { ...shape, ...partial } : shape)) }
        : null,
    })),
  patchMany: (partials) =>
    set((state) => ({
      board: state.board
        ? { ...state.board, shapes: state.board.shapes.map((shape) => (partials.has(shape.id) ? { ...shape, ...partials.get(shape.id) } : shape)) }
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
        ...viewAfter(state.slidesView, current, next),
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
    // A locked shape is not deleted from the canvas. Unlock it first. A hidden one is not on the canvas either: show it first.
    commit((draft) => {
      // A shape that holds a locked one is kept too, or deleting it would take the locked one with it.
      const kept = lockHolders(draft.shapes);
      const hidden = hiddenIds(draft.shapes);
      const roots = selectionRoots(draft.shapes, selectedIds).filter((id) => !kept.has(id) && !hidden.has(id));
      return roots.length ? { ...draft, shapes: dropIds(draft.shapes, roots) } : draft;
    });
  },
  arrange: (op) => {
    const { board, selectedIds, commit } = get();
    if (!board || !selectedIds.length) return "nothing";
    const next = moveSiblings(board.shapes, selectedIds, op);
    if (next === board.shapes) return "nothing";
    commit((draft) => ({ ...draft, shapes: next }));
    return "done";
  },
  toggleLock: () => {
    const { board, selectedIds, commit } = get();
    if (!board || !selectedIds.length) return "nothing";
    const next = toggleLocked(board.shapes, selectedIds);
    if (next === board.shapes) return "nothing";
    commit((draft) => ({ ...draft, shapes: next }));
    return "done";
  },
  toggleHide: () => {
    const { board, selectedIds, commit, select } = get();
    if (!board || !selectedIds.length) return "nothing";
    const next = toggleHidden(board.shapes, selectedIds);
    if (next === board.shapes) return "nothing";
    commit((draft) => ({ ...draft, shapes: next }));
    // A hidden shape cannot be picked on the canvas, so it leaves the selection. Showing one keeps it selected.
    select(selectedIds.filter((id) => !isHidden(next, id)));
    return "done";
  },
  toggleLayerFlag: (id, flag) => {
    const { board, selectedIds, commit, select } = get();
    if (!board) return "nothing";
    const shape = board.shapes.find((item) => item.id === id);
    if (!shape) return "nothing";
    if (shape.parentId && (flag === "locked" ? isLocked(board.shapes, shape.parentId) : isHidden(board.shapes, shape.parentId))) return "nothing";
    const next = (flag === "locked" ? toggleLocked : toggleHidden)(board.shapes, [id]);
    if (next === board.shapes) return "nothing";
    commit((draft) => ({ ...draft, shapes: next }));
    // Same rule as the key: a hidden shape cannot be picked on the canvas, so it leaves the selection. Locked ones stay selectable.
    if (flag === "hidden") select(selectedIds.filter((item) => !isHidden(next, item)));
    return "done";
  },
  groupSelected: () => {
    const { board, selectedIds, commit, select } = get();
    if (!board || !selectedIds.length) return "nothing";
    const refused = slideRefusal(board.shapes, selectLayout(get()), selectedIds);
    if (refused) return refused;
    // A slide put into a group would stop being one: Slides, the PDF and the PPTX list top-level frames only.
    if (holdsTopFrame(board.shapes, selectedIds)) return "frame";
    let groupId = newShapeId();
    while (board.shapes.some((shape) => shape.id === groupId)) groupId = newShapeId();
    const next = groupShapes(board.shapes, selectedIds, groupId);
    if (next === board.shapes) return "nothing";
    commit((draft) => ({ ...draft, shapes: next }));
    select([groupId]);
    return "done";
  },
  ungroupSelected: () => {
    const { board, selectedIds, commit, select } = get();
    if (!board || !selectedIds.length) return "nothing";
    if (board.mode === "slides") return "slides";
    const next = ungroupShapes(board.shapes, selectedIds);
    if (next === board.shapes) return "nothing";
    // The groups that went are the ids that are no longer there; the freed children are the ones that were inside them.
    const kept = new Set(next.map((shape) => shape.id));
    const gone = new Set(board.shapes.filter((shape) => !kept.has(shape.id)).map((shape) => shape.id));
    const freed = board.shapes.filter((shape) => shape.parentId && gone.has(shape.parentId)).map((shape) => shape.id);
    commit((draft) => ({ ...draft, shapes: next }));
    select(freed);
    return "done";
  },
  alignSelected: (how) => {
    const { board, selectedIds, commit } = get();
    if (!board || selectedIds.length < 2) return "nothing";
    const refused = slideRefusal(board.shapes, selectLayout(get()), selectedIds);
    if (refused) return refused;
    const next = alignShapes(board.shapes, selectedIds, how);
    if (next === board.shapes) return "nothing";
    commit((draft) => ({ ...draft, shapes: next }));
    return "done";
  },
  moveSelected: (dx, dy, key) => {
    const { board, selectedIds, commit } = get();
    if (!board || !selectedIds.length) return "nothing";
    if (board.mode === "slides") return "slides";
    // Each keystroke reads the board as it is now, so a run of typing is one coalesced step.
    commit((draft) => {
      const next = moveSelection(draft.shapes, selectedIds, dx, dy);
      return next === draft.shapes ? draft : { ...draft, shapes: next };
    }, { key });
    return "done";
  },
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
        ...viewAfter(state.slidesView, state.board, previous),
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
        ...viewAfter(state.slidesView, state.board, next),
        board: { ...state.board, ...contentOf(next) },
      };
    }),
}));

// Any selection change, from wherever it comes, puts the count back in charge of the announcer.
useSpace.subscribe((state, previous) => {
  if (state.message !== null && state.message === previous.message && state.selectedIds.join("|") !== previous.selectedIds.join("|")) useSpace.setState({ message: null });
});

/**
 * Forgets the open board, its history, its selection and every transient mode. The store outlives a page change, so a person who
 * signs out (or in) must not leave their board behind for the next one. The camera and viewport stay: they belong to the screen, not the person.
 */
export function resetSpace(): void {
  useSpace.setState((state) => ({
    board: null,
    past: [],
    future: [],
    saved: null,
    synced: null,
    openKey: null,
    epoch: state.epoch + 1,
    gesturing: false,
    guides: [],
    slidesView: GRID,
    selectedIds: [],
    message: null,
    tool: "select",
    framePreset: null,
    contextMenu: null,
    shortcutSheet: null,
    presentation: { kind: "idle" },
    panelTab: "agent",
    spaceHeld: false,
  }));
}

/** One shape changed, or the same draft back when nothing in `partial` differs, so a no-op never records a step. */
export function withShape(draft: Draft, id: string, partial: Partial<Shape>): Draft {
  const target = draft.shapes.find((shape) => shape.id === id);
  if (!target) return draft;
  const same = (Object.keys(partial) as (keyof Shape)[]).every((key) => target[key] === partial[key]);
  if (same) return draft;
  return { ...draft, shapes: draft.shapes.map((shape) => (shape.id === id ? { ...shape, ...partial } : shape)) };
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
