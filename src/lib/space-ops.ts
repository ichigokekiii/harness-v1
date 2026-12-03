import { rotateVec, rotationOf } from "@/lib/space-math";
import type { Shape } from "@/lib/domain";
import { flaggedIds, hasFlag, toLocal, worldBounds, worldOf } from "@/lib/space-geometry";

/** Pure edits on the shape list: no React, no store. */

/** Drops an id whose ancestor is also in the list, so a move, copy or delete acts on each subtree once. Keeps order. */
export function selectionRoots(shapes: Shape[], ids: string[]): string[] {
  const parentOf = new Map(shapes.map((shape) => [shape.id, shape.parentId]));
  const picked = new Set(ids);
  return ids.filter((id) => {
    for (let parent = parentOf.get(id); parent; parent = parentOf.get(parent)) if (picked.has(parent)) return false;
    return true;
  });
}

/** Locked, here or on any ancestor. An unknown id is false. */
export const isLocked = (shapes: Shape[], id: string) => hasFlag(shapes, id, "locked");

/** Hidden, here or on any ancestor. An unknown id is false. */
export const isHidden = (shapes: Shape[], id: string) => hasFlag(shapes, id, "hidden");

/** Every shape that is locked, itself or through an ancestor, in one pass. */
export const lockedIds = (shapes: Shape[]) => flaggedIds(shapes, "locked");

/** Every shape that is locked (itself or through an ancestor) or holds a locked shape below it: none of them can be deleted. */
export function lockHolders(shapes: Shape[]): Set<string> {
  const held = lockedIds(shapes);
  const parentOf = new Map(shapes.map((shape) => [shape.id, shape.parentId]));
  for (const shape of shapes) {
    if (shape.locked !== true) continue;
    const seen = new Set<string>();
    for (let up = parentOf.get(shape.id); up && !seen.has(up); up = parentOf.get(up)) {
      held.add(up);
      seen.add(up);
    }
  }
  return held;
}

/** The shape whose lock applies to `id`: the shape itself, or its nearest locked parent. Null when it is free. */
export function lockSource(shapes: Shape[], id: string): Shape | null {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  const seen = new Set<string>();
  for (let step = byId.get(id); step && !seen.has(step.id); step = step.parentId ? byId.get(step.parentId) : undefined) {
    if (step.locked === true) return step;
    seen.add(step.id);
  }
  return null;
}

const SAME = 1e-9;

/**
 * Sizes a group to the box that holds its children, and keeps every child where it is in the world.
 * Children use group-local coordinates, so they shift by the box's corner, and the group moves by the same
 * amount, turned by its own rotation. A rotated child counts by its axis-aligned box. Returns the same array
 * when the group is not a group, has no children, or already fits.
 */
export function fitGroupBounds(shapes: Shape[], groupId: string): Shape[] {
  const group = shapes.find((shape) => shape.id === groupId);
  if (!group || group.kind !== "group") return shapes;
  const kids = shapes.filter((shape) => shape.parentId === groupId && shape.id !== groupId);
  if (!kids.length) return shapes;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const kid of kids) {
    const box = worldBounds({ cx: kid.x + kid.w / 2, cy: kid.y + kid.h / 2, w: kid.w, h: kid.h, rot: rotationOf(kid) });
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.w);
    maxY = Math.max(maxY, box.y + box.h);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if ([minX, minY, w - group.w, h - group.h].every((delta) => Math.abs(delta) < SAME)) return shapes;
  // The new center, as an offset from the old one in the group's own axes, then turned into the parent's.
  const turned = rotateVec(minX + w / 2 - group.w / 2, minY + h / 2 - group.h / 2, rotationOf(group));
  const x = group.x + group.w / 2 + turned.x - w / 2;
  const y = group.y + group.h / 2 + turned.y - h / 2;
  return shapes.map((shape) => {
    if (shape.id === groupId) return { ...shape, x, y, w, h };
    return shape.parentId === groupId ? { ...shape, x: shape.x - minX, y: shape.y - minY } : shape;
  });
}

/** Every group fitted to its children, the innermost first. Returns the same array when no group changes. */
export function fitAllGroups(shapes: Shape[]): Shape[] {
  if (!shapes.some((shape) => shape.kind === "group")) return shapes;
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  const depth = (shape: Shape) => {
    let steps = 0;
    for (let next = shape.parentId ? byId.get(shape.parentId) : undefined; next && steps <= shapes.length; next = next.parentId ? byId.get(next.parentId) : undefined) steps += 1;
    return steps;
  };
  const groups = shapes.filter((shape) => shape.kind === "group").sort((a, b) => depth(b) - depth(a));
  return groups.reduce((current, group) => fitGroupBounds(current, group.id), shapes);
}

type Point = { x: number; y: number };

/** The distance from `p` to the segment `a`..`b`; to `a` when the segment is a point (a loop that ends where it began). */
function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  if (length === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Douglas-Peucker: drops the points that lie within `tolerance` of the line between the ones kept. The first and last point
 * always stay, so a stroke keeps its ends. One or two points come back as they are.
 */
export function simplifyStroke(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return [...points];
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const spans: [number, number][] = [[0, points.length - 1]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [from, to] = span;
    let far = -1;
    let farthest = tolerance;
    for (let index = from + 1; index < to; index += 1) {
      const distance = segmentDistance(points[index], points[from], points[to]);
      if (distance > farthest) {
        farthest = distance;
        far = index;
      }
    }
    if (far < 0) continue;
    keep[far] = true;
    spans.push([from, far], [far, to]);
  }
  return points.filter((_, index) => keep[index]);
}

/** The box for a freehand stroke: the bounds of its points plus the line width (half on each side, for the round caps), and the points relative to that box. */
export function strokeToShape(points: Point[], width: number): { x: number; y: number; w: number; h: number; points: Point[] } {
  const half = width / 2;
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const maxX = Math.max(...points.map((p) => p.x));
  const maxY = Math.max(...points.map((p) => p.y));
  const x = minX - half;
  const y = minY - half;
  return { x, y, w: maxX - minX + width, h: maxY - minY + width, points: points.map((p) => ({ x: p.x - x, y: p.y - y })) };
}

/** The box-relative size a drawing's points fill, with half the line width past the last point. The polyline scales from it when the shape is resized. */
export function strokeExtent(points: Point[], width: number): { w: number; h: number } {
  return { w: Math.max(1, ...points.map((p) => p.x)) + width / 2, h: Math.max(1, ...points.map((p) => p.y)) + width / 2 };
}

/** Float noise from the rotations is not a position: round to a millionth. */
const tidy = (value: number) => Math.round(value * 1e6) / 1e6;

/**
 * Copies the subtrees of `ids` (a listed shape whose ancestor is also listed is copied once, through that ancestor) and returns only the copies,
 * in the order of `shapes`. Every id is new, from `opts.newId` and never one `shapes` already has; the copies' parents are remapped inside the copy.
 * Each root goes under `opts.parentId` (the top level when it is null or not in `shapes`), moved by `opts.offset` in world pixels, and keeps its
 * world rotation, so a child cloned alone, or into another parent, stays where it was on the canvas. Descendants keep their local boxes.
 * Locked and hidden stay as they were. Pure: `shapes` is not changed.
 */
export function cloneSubtrees(shapes: Shape[], ids: string[], opts: { offset: { x: number; y: number }; parentId: string | null; newId: () => string }): Shape[] {
  const roots = new Set(selectionRoots(shapes, ids).filter((id) => shapes.some((shape) => shape.id === id)));
  if (!roots.size) return [];
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  // The subtrees: a root, and every shape with a root above it.
  const inTree = new Set<string>();
  for (const shape of shapes) {
    const seen = new Set<string>();
    for (let step: Shape | undefined = shape; step && !seen.has(step.id); step = step.parentId ? byId.get(step.parentId) : undefined) {
      if (roots.has(step.id)) {
        inTree.add(shape.id);
        break;
      }
      seen.add(step.id);
    }
  }
  const issued = new Set(shapes.map((shape) => shape.id));
  const fresh = () => {
    for (let tries = 0; tries < 1000; tries += 1) {
      const id = opts.newId();
      if (!issued.has(id)) {
        issued.add(id);
        return id;
      }
    }
    throw new Error("newId keeps returning ids that are taken");
  };
  const made = new Map<string, string>();
  for (const shape of shapes) if (inTree.has(shape.id)) made.set(shape.id, fresh());
  const worlds = worldOf(shapes);
  // A parent inside the copy would make a loop, so it counts as not found.
  const landing = opts.parentId && !inTree.has(opts.parentId) && byId.has(opts.parentId) ? opts.parentId : undefined;
  const parentWorld = (landing && worlds.get(landing)) || null;
  return shapes
    .filter((shape) => inTree.has(shape.id))
    .map((shape) => {
      const id = made.get(shape.id) ?? shape.id;
      const copy: Shape = { ...shape, id };
      if (shape.points) copy.points = shape.points.map((point) => ({ ...point }));
      if (!roots.has(shape.id)) {
        if (shape.parentId) copy.parentId = made.get(shape.parentId);
        return copy;
      }
      const world = worlds.get(shape.id);
      if (landing) copy.parentId = landing;
      else delete copy.parentId;
      if (!world) return copy;
      const local = toLocal(parentWorld, { ...world, cx: world.cx + opts.offset.x, cy: world.cy + opts.offset.y }, shape);
      copy.x = tidy(local.x);
      copy.y = tidy(local.y);
      const rotation = tidy(local.rotation);
      if (rotation) copy.rotation = rotation;
      else delete copy.rotation;
      return copy;
    });
}
