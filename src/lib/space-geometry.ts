import { type Camera, FIT_PADDING, MAX_ZOOM, MIN_ZOOM, normalizeDeg, rotateVec, rotationOf } from "@/lib/space-math";
import type { Board, Shape } from "@/lib/domain";
import type { SlidesView } from "@/lib/space-slides";

/** Pure board geometry: no React, no store. Local coordinates are relative to the parent's unrotated box. */

/** A shape placed in the world: its center, size and total rotation in degrees clockwise. */
export type World = { cx: number; cy: number; w: number; h: number; rot: number };
export type Rect = { x: number; y: number; w: number; h: number };

function indexOf(shapes: Shape[]) {
  const byId = new Map<string, Shape>();
  for (const shape of shapes) byId.set(shape.id, shape);
  return byId;
}

/** The parent that exists. A missing parent, or one that points at itself, makes the shape a root. */
function parentOf(byId: Map<string, Shape>, shape: Shape): Shape | null {
  const parent = shape.parentId ? byId.get(shape.parentId) : undefined;
  return parent && parent.id !== shape.id ? parent : null;
}

/** The shape and its ancestors, nearest first. Stops at a cycle. */
function chainOf(byId: Map<string, Shape>, shape: Shape): Shape[] {
  const chain: Shape[] = [];
  const seen = new Set<string>();
  for (let step: Shape | null = shape; step && !seen.has(step.id); step = parentOf(byId, step)) {
    seen.add(step.id);
    chain.push(step);
  }
  return chain;
}

const wrap = (deg: number) => ((deg % 360) + 360) % 360;

function place(shape: Shape, parent: World | null): World {
  const own = rotationOf(shape);
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  if (!parent) return { cx, cy, w: shape.w, h: shape.h, rot: own };
  const offset = rotateVec(cx - parent.w / 2, cy - parent.h / 2, parent.rot);
  return { cx: parent.cx + offset.x, cy: parent.cy + offset.y, w: shape.w, h: shape.h, rot: wrap(parent.rot + own) };
}

/** Every shape's world box, through its parents. A missing parent is the root; a cycle is cut where it closes. */
export function worldOf(shapes: Shape[]): Map<string, World> {
  const byId = indexOf(shapes);
  const out = new Map<string, World>();
  const visiting = new Set<string>();
  function resolve(shape: Shape): World {
    const done = out.get(shape.id);
    if (done) return done;
    visiting.add(shape.id);
    const parent = parentOf(byId, shape);
    const parentWorld = parent && !visiting.has(parent.id) ? resolve(parent) : null;
    visiting.delete(shape.id);
    const world = place(shape, parentWorld);
    out.set(shape.id, world);
    return world;
  }
  for (const shape of shapes) resolve(shape);
  return out;
}

/** The axis-aligned box that holds a rotated shape. */
export function worldBounds(world: World): Rect {
  const rad = (world.rot * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const w = world.w * cos + world.h * sin;
  const h = world.w * sin + world.h * cos;
  return { x: world.cx - w / 2, y: world.cy - h / 2, w, h };
}

/** The union of the shapes' world bounds. Unknown ids are skipped; null when nothing is left. */
export function boundsOf(ids: string[], world: Map<string, World>): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const id of ids) {
    const entry = world.get(id);
    if (!entry) continue;
    const box = worldBounds(entry);
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.w);
    maxY = Math.max(maxY, box.y + box.h);
  }
  return minX === Infinity ? null : { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

type Flag = "locked" | "hidden";

/** Hidden or locked, here or on any ancestor. */
function inherits(byId: Map<string, Shape>, shape: Shape, flag: Flag) {
  return chainOf(byId, shape).some((link) => link[flag] === true);
}

/** The flag on this shape or any ancestor. An unknown id is false. */
export function hasFlag(shapes: Shape[], id: string, flag: Flag): boolean {
  const byId = indexOf(shapes);
  const shape = byId.get(id);
  return shape ? inherits(byId, shape, flag) : false;
}

/** Every shape that has the flag itself or through an ancestor, found in one pass. */
export function flaggedIds(shapes: Shape[], flag: Flag): Set<string> {
  const byId = indexOf(shapes);
  return new Set(shapes.filter((shape) => inherits(byId, shape, flag)).map((shape) => shape.id));
}

/** The shapes that are drawn: hidden ones and everything inside them are dropped. Order is kept. */
export function visibleShapes(shapes: Shape[]): Shape[] {
  const byId = indexOf(shapes);
  return shapes.filter((shape) => !inherits(byId, shape, "hidden"));
}

/**
 * The children of `scopeId` (the top level when null) that a click, a marquee or select all can reach: not hidden, not locked.
 * In Slides only the top-level frames are drawn, so that is all select all reaches there, whatever the scope.
 */
export function selectableChildren(shapes: Shape[], scopeId: string | null, mode: Board["mode"] = "freeform"): string[] {
  const byId = indexOf(shapes);
  const slides = mode === "slides";
  const scope = slides ? null : scopeId;
  return shapes
    .filter((shape) => (parentOf(byId, shape)?.id ?? null) === scope && (!slides || shape.kind === "frame") && !inherits(byId, shape, "hidden") && !inherits(byId, shape, "locked"))
    .map((shape) => shape.id);
}

/** What the canvas section shows: the Freeform canvas, the grid of slides, or one open slide. */
export type CanvasLayout = "free" | "grid" | "slide";

export function canvasLayout(mode: Board["mode"], view: SlidesView): CanvasLayout {
  switch (mode) {
    case "freeform":
      return "free";
    case "slides":
      return view.kind;
    default:
      return mode satisfies never;
  }
}

/**
 * Whether this shape's x, y and rotation are not the person's to move. Freeform fixes nothing. In Slides a top-level frame's place is
 * its order in the deck, and anything else outside a top-level frame is never drawn. An unknown id is fixed.
 */
export function placeIsFixed(shapes: Shape[], layout: CanvasLayout, id: string): boolean {
  const byId = indexOf(shapes);
  const shape = byId.get(id);
  if (!shape) return true;
  if (layout === "free") return false;
  return parentOf(byId, shape) === null || chainOf(byId, shape).at(-1)?.kind !== "frame";
}

/** The shape a board opens with selected: the first one that is drawn and not hidden (Slides: the first top-level frame). Null when there is none. */
export function firstSelectable(shapes: Shape[], mode: Board["mode"]): string | null {
  const byId = indexOf(shapes);
  const pick = shapes.find((shape) => !inherits(byId, shape, "hidden") && (mode !== "slides" || (shape.kind === "frame" && !shape.parentId)));
  return pick?.id ?? null;
}

/** The children of `scopeId` (the top level when null) whose box the rectangle reaches. Touching counts. Hidden and locked are skipped. */
export function marqueeHits(rect: Rect, shapes: Shape[], scopeId: string | null): string[] {
  const byId = indexOf(shapes);
  const world = worldOf(shapes);
  const left = Math.min(rect.x, rect.x + rect.w);
  const right = Math.max(rect.x, rect.x + rect.w);
  const top = Math.min(rect.y, rect.y + rect.h);
  const bottom = Math.max(rect.y, rect.y + rect.h);
  const hits: string[] = [];
  for (const shape of shapes) {
    if ((parentOf(byId, shape)?.id ?? null) !== scopeId) continue;
    if (inherits(byId, shape, "hidden") || inherits(byId, shape, "locked")) continue;
    const entry = world.get(shape.id);
    if (!entry) continue;
    const box = worldBounds(entry);
    if (box.x <= right && box.x + box.w >= left && box.y <= bottom && box.y + box.h >= top) hits.push(shape.id);
  }
  return hits;
}

/** The common parent of the ids: null at the top level, for mixed parents, and for an empty list. Unknown ids are ignored. */
export function scopeOf(ids: string[], shapes: Shape[]): string | null {
  const byId = indexOf(shapes);
  const parents = new Set<string | null>();
  for (const id of ids) {
    const shape = byId.get(id);
    if (shape) parents.add(parentOf(byId, shape)?.id ?? null);
  }
  if (parents.size !== 1) return null;
  const [only] = parents;
  return only;
}

/**
 * What a click on `hitId` selects. A group is opaque: the outermost group above the hit that is not
 * entered wins. The entered set is the scope and its ancestors. A frame is transparent, so the hit stands.
 */
export function resolveTarget(shapes: Shape[], hitId: string, scopeId: string | null): string {
  const byId = indexOf(shapes);
  const hit = byId.get(hitId);
  if (!hit) return hitId;
  const scope = scopeId ? byId.get(scopeId) : undefined;
  const entered = new Set((scope ? chainOf(byId, scope) : []).map((link) => link.id));
  const chain = chainOf(byId, hit);
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const link = chain[index];
    if (link.kind === "group" && !entered.has(link.id)) return link.id;
  }
  return hitId;
}

const NO_WORLD: World = { cx: 0, cy: 0, w: 0, h: 0, rot: 0 };

/** One shape's world box. An unknown id gives an empty box at the origin. */
export function toWorld(shapes: Shape[], id: string): World {
  return worldOf(shapes).get(id) ?? NO_WORLD;
}

/** The local x, y and rotation that put a box of `size` at `world` under `parentWorld` (null for the top level). */
export function toLocal(parentWorld: World | null, world: World, size: { w: number; h: number }): { x: number; y: number; rotation: number } {
  if (!parentWorld) return { x: world.cx - size.w / 2, y: world.cy - size.h / 2, rotation: normalizeDeg(world.rot) };
  const offset = rotateVec(world.cx - parentWorld.cx, world.cy - parentWorld.cy, -parentWorld.rot);
  return {
    x: offset.x + parentWorld.w / 2 - size.w / 2,
    y: offset.y + parentWorld.h / 2 - size.h / 2,
    rotation: normalizeDeg(world.rot - parentWorld.rot),
  };
}

/** A move of (dx, dy) on screen, as the move to make in the shape's own parent space. */
export function worldDeltaToLocal(shapes: Shape[], id: string, dx: number, dy: number): { dx: number; dy: number } {
  const byId = indexOf(shapes);
  const shape = byId.get(id);
  const parent = shape ? parentOf(byId, shape) : null;
  const parentWorld = parent ? worldOf(shapes).get(parent.id) : undefined;
  if (!parentWorld) return { dx, dy };
  const local = rotateVec(dx, dy, -parentWorld.rot);
  return { dx: local.x, dy: local.y };
}

/** The camera that shows `bounds` inside the viewport with `padding` on every side (or `x` at the sides and `y` above and below), zoom clamped to the given limits. */
export function fitCamera(bounds: Rect, viewport: { w: number; h: number }, padding: number | { x: number; y: number }, minZoom = MIN_ZOOM, maxZoom = MAX_ZOOM): Camera {
  const pad = typeof padding === "number" ? { x: padding, y: padding } : padding;
  const empty = !(bounds.w > 0) || !(bounds.h > 0);
  const fit = empty ? 1 : Math.min((viewport.w - pad.x * 2) / bounds.w, (viewport.h - pad.y * 2) / bounds.h);
  const z = empty ? 1 : Math.min(maxZoom, Math.max(minZoom, fit));
  return { z, x: viewport.w / 2 - (bounds.x + bounds.w / 2) * z, y: viewport.h / 2 - (bounds.y + bounds.h / 2) * z };
}

/** A stage narrower than this keeps only the grid's own margin at the sides of an open slide. */
const NARROW_STAGE = 480;

/**
 * The margin around an open slide. A narrow stage keeps less at the sides, so a slide there is not smaller than its tile on the grid.
 * Above and below it stays, clear of All slides and the tool pill.
 */
export function slidePadding(stageWidth: number): number | { x: number; y: number } {
  return stageWidth < NARROW_STAGE ? { x: 16, y: FIT_PADDING } : FIT_PADDING;
}

/** What the canvas draws: every shape that is shown, or, with a slide open, that slide and what is inside it. */
function drawnShapes(shapes: Shape[], openId: string | null): Shape[] {
  const shown = visibleShapes(shapes);
  if (openId === null) return shown;
  const byId = indexOf(shapes);
  return shown.filter((shape) => chainOf(byId, shape).at(-1)?.id === openId);
}

/** The box around everything the canvas draws, for fit all. With a slide open it is the slide's box. Null when nothing is drawn. */
export function fitAllBounds(shapes: Shape[], openId: string | null = null): Rect | null {
  const drawn = drawnShapes(shapes, openId);
  return boundsOf(openId === null ? drawn.map((shape) => shape.id) : [openId], worldOf(drawn));
}

/** The box around the selected shapes as drawn, for fit selection. Ids that are not drawn are skipped; null when none is. */
export function fitSelectionBounds(shapes: Shape[], ids: string[], openId: string | null = null): Rect | null {
  return boundsOf(ids, worldOf(drawnShapes(shapes, openId)));
}

/** One guide: a line on `axis` at `at` (a vertical line is axis "x"), running `from` to `to` along the other axis. `gap` is the empty distance between the two boxes along that other axis, or null when they overlap there. */
export type SnapLine = { axis: "x" | "y"; at: number; from: number; to: number; gap: number | null };

const EPSILON = 1e-6;
const unrotated = (deg: number) => Math.abs(deg) < EPSILON || Math.abs(deg - 360) < EPSILON;

/** left, center, right (or top, middle, bottom) of a box on one axis. */
function featuresOf(rect: Rect, axis: "x" | "y"): number[] {
  const start = axis === "x" ? rect.x : rect.y;
  const size = axis === "x" ? rect.w : rect.h;
  return [start, start + size / 2, start + size];
}

/** The empty distance between two boxes along `axis`; null when they overlap there. Touching is 0. */
function gapAlong(a: Rect, b: Rect, axis: "x" | "y"): number | null {
  const [aStart, aSize, bStart, bSize] = axis === "x" ? [a.x, a.w, b.x, b.w] : [a.y, a.h, b.y, b.h];
  const gap = Math.max(bStart - (aStart + aSize), aStart - (bStart + bSize));
  return gap < 0 ? null : gap;
}

/** The line that joins `moving` and `other` on `axis` at `at`: its span covers both boxes along the other axis. */
function lineOf(axis: "x" | "y", at: number, moving: Rect, other: Rect): SnapLine {
  const across = axis === "x" ? "y" : "x";
  const start = (rect: Rect) => (across === "x" ? rect.x : rect.y);
  const size = (rect: Rect) => (across === "x" ? rect.w : rect.h);
  return {
    axis,
    at,
    from: Math.min(start(moving), start(other)),
    to: Math.max(start(moving) + size(moving), start(other) + size(other)),
    gap: gapAlong(moving, other, across),
  };
}

/** `gap` is the empty distance between the two boxes, or -1 when they overlap (the closest). */
type Match = { delta: number; other: Rect; at: number; gap: number };

/**
 * The nearest match on one axis between `own` positions (the moving box's features, or just its dragged edges) and every candidate's features.
 * Ties on distance go to the candidate with the smaller gap (a box that overlaps counts as the smallest), then to the first one listed. Edges are tried before centers.
 */
function nearest(own: number[], moving: Rect, others: Rect[], axis: "x" | "y", threshold: number): Match | null {
  const across = axis === "x" ? "y" : "x";
  let best: Match | null = null;
  for (const other of others) {
    // An overlapping box (no gap) is the closest there is, so it ranks before any real gap.
    const gap = gapAlong(moving, other, across) ?? -1;
    const features = featuresOf(other, axis);
    for (const mine of own) {
      for (const theirs of features) {
        const delta = theirs - mine;
        if (Math.abs(delta) > threshold + EPSILON) continue;
        const nearer = !best || Math.abs(delta) < Math.abs(best.delta) - EPSILON;
        const tie = best && Math.abs(Math.abs(delta) - Math.abs(best.delta)) <= EPSILON && gap < best.gap;
        if (nearer || tie) best = { delta, other, at: theirs, gap };
      }
    }
  }
  return best;
}

/**
 * How far to shift `moving` so an edge or center lines up with one of `others`, per axis, when one is within `threshold`.
 * Each axis takes the nearest match. The guides are drawn against the shifted box.
 */
export function snapMove(moving: Rect, others: Rect[], threshold: number): { dx: number; dy: number; guides: SnapLine[] } {
  const x = nearest(featuresOf(moving, "x"), moving, others, "x", threshold);
  const y = nearest(featuresOf(moving, "y"), moving, others, "y", threshold);
  const dx = x?.delta ?? 0;
  const dy = y?.delta ?? 0;
  const placed = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const guides: SnapLine[] = [];
  if (x) guides.push(lineOf("x", x.at, placed, x.other));
  if (y) guides.push(lineOf("y", y.at, placed, y.other));
  return { dx, dy, guides };
}

/** `snapMove` for a resize: only the dragged edges move, each to the nearest candidate line (edges and centers). The other edges stay. */
export function snapResize(
  moving: Rect,
  edges: { left?: boolean; right?: boolean; top?: boolean; bottom?: boolean },
  others: Rect[],
  threshold: number,
): { rect: Rect; guides: SnapLine[] } {
  let { x, y, w, h } = moving;
  const left = edges.left ? nearest([moving.x], moving, others, "x", threshold) : null;
  const right = edges.right ? nearest([moving.x + moving.w], moving, others, "x", threshold) : null;
  const top = edges.top ? nearest([moving.y], moving, others, "y", threshold) : null;
  const bottom = edges.bottom ? nearest([moving.y + moving.h], moving, others, "y", threshold) : null;
  if (left) {
    x = moving.x + left.delta;
    w = moving.w - left.delta;
  }
  if (right) w = moving.w + right.delta;
  if (top) {
    y = moving.y + top.delta;
    h = moving.h - top.delta;
  }
  if (bottom) h = moving.h + bottom.delta;
  const rect = { x, y, w, h };
  const guides: SnapLine[] = [];
  for (const [hit, axis] of [[left ?? right, "x"], [top ?? bottom, "y"]] as const) {
    if (hit) guides.push(lineOf(axis, hit.at, rect, hit.other));
  }
  return { rect, guides };
}

/**
 * What a moved selection snaps to: its world bounds and the boxes it can line up with, which are the drawn siblings in its scope and
 * the parent's box. The moving shapes themselves, and everything hidden, are left out. Null when nothing can snap: unknown ids, or a
 * parent that is rotated (a rotated parent's box is not a straight line to align to).
 */
export function snapTargets(shapes: Shape[], movingIds: string[]): { moving: Rect; others: Rect[] } | null {
  const byId = indexOf(shapes);
  const world = worldOf(shapes);
  const movers = movingIds.map((id) => byId.get(id)).filter((shape): shape is Shape => Boolean(shape));
  const moving = boundsOf(movers.map((shape) => shape.id), world);
  if (!moving) return null;
  const parents = new Set(movers.map((shape) => parentOf(byId, shape)?.id ?? null));
  for (const parentId of parents) {
    const parentWorld = parentId ? world.get(parentId) : undefined;
    if (parentWorld && !unrotated(parentWorld.rot)) return null;
  }
  // Mixed parents share only the top level.
  const scope = parents.size === 1 ? [...parents][0] : null;
  const skip = new Set(movers.map((shape) => shape.id));
  const hidden = flaggedIds(shapes, "hidden");
  const others: Rect[] = [];
  const scopeWorld = scope ? world.get(scope) : undefined;
  if (scope && scopeWorld) others.push(worldBounds(scopeWorld));
  for (const shape of shapes) {
    if (skip.has(shape.id) || hidden.has(shape.id) || (parentOf(byId, shape)?.id ?? null) !== scope) continue;
    const entry = world.get(shape.id);
    if (entry) others.push(worldBounds(entry));
  }
  return { moving, others };
}
