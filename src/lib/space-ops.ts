import { normalizeDeg, rotateVec, rotationOf } from "@/lib/space-math";
import type { Shape } from "@/lib/domain";
import { boundsOf, flaggedIds, hasFlag, toLocal, worldBounds, worldDeltaToLocal, worldOf } from "@/lib/space-geometry";
import type { Rect, World } from "@/lib/space-geometry";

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

/** Every shape that is hidden, itself or through an ancestor, in one pass. */
export const hiddenIds = (shapes: Shape[]) => flaggedIds(shapes, "hidden");

/** A frame at the top level: a slide. Put inside another shape it would drop out of Slides, the PDF and the PPTX. */
export const isTopFrame = (shape: Shape | undefined) => shape?.kind === "frame" && !shape.parentId;

/** Whether the roots of `ids` include a slide (a top-level frame), so they cannot be put into a group. */
export function holdsTopFrame(shapes: Shape[], ids: string[]): boolean {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  return selectionRoots(shapes, ids.filter((id) => byId.has(id))).some((id) => isTopFrame(byId.get(id)));
}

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

/** The shape whose flag applies to `id`: the shape itself, or its nearest ancestor that has it. Null when none does. */
function flagSource(shapes: Shape[], id: string, flag: "locked" | "hidden"): Shape | null {
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  const seen = new Set<string>();
  for (let step = byId.get(id); step && !seen.has(step.id); step = step.parentId ? byId.get(step.parentId) : undefined) {
    if (step[flag] === true) return step;
    seen.add(step.id);
  }
  return null;
}

/** The shape whose lock applies to `id`: the shape itself, or its nearest locked parent. Null when it is free. */
export const lockSource = (shapes: Shape[], id: string): Shape | null => flagSource(shapes, id, "locked");

/**
 * Flips a flag on the roots of `ids`. When every root has it (itself or through an ancestor) it is cleared, on the shape that holds it, so a child
 * of a locked parent unlocks the parent (the same as the inspector's Unlock). Otherwise it is set on each root that does not have it yet.
 * A cleared flag is removed, not set to false, so lock then unlock leaves the shape as it was. Returns `shapes` itself when no id names a shape.
 */
function toggleFlag(shapes: Shape[], ids: string[], flag: "locked" | "hidden"): Shape[] {
  const present = new Set(shapes.map((shape) => shape.id));
  const roots = selectionRoots(shapes, ids.filter((id) => present.has(id)));
  if (!roots.length) return shapes;
  const has = (id: string) => hasFlag(shapes, id, flag);
  if (roots.every(has)) {
    const holders = new Set(roots.map((id) => flagSource(shapes, id, flag)?.id));
    return shapes.map((shape) => {
      if (!holders.has(shape.id)) return shape;
      const next = { ...shape };
      delete next[flag];
      return next;
    });
  }
  const pick = new Set(roots.filter((id) => !has(id)));
  return shapes.map((shape) => (pick.has(shape.id) ? { ...shape, [flag]: true } : shape));
}

/** Locks the selection's roots, or unlocks them when all are locked. */
export const toggleLocked = (shapes: Shape[], ids: string[]): Shape[] => toggleFlag(shapes, ids, "locked");

/** Hides the selection's roots, or shows them when all are hidden. */
export const toggleHidden = (shapes: Shape[], ids: string[]): Shape[] => toggleFlag(shapes, ids, "hidden");

export type Arrange = "forward" | "backward" | "front" | "back";

/**
 * Moves the roots of `ids` in the stacking order of their siblings (the shapes with the same `parentId`) and returns the new list.
 * Only the array slots the siblings hold are permuted, so children, parents and shapes elsewhere never move. A selected shape never passes
 * another selected one, so the selection keeps its relative order, and a selection already at the end it is sent to changes nothing.
 * Returns `shapes` itself when nothing moves. Array order is stacking order: later is on top.
 */
export function moveSiblings(shapes: Shape[], ids: string[], op: Arrange): Shape[] {
  const present = new Set(shapes.map((shape) => shape.id));
  const roots = new Set(selectionRoots(shapes, ids.filter((id) => present.has(id))));
  if (!roots.size) return shapes;
  const levels = new Map<string, number[]>();
  shapes.forEach((shape, index) => {
    const key = shape.parentId ?? "";
    levels.set(key, [...(levels.get(key) ?? []), index]);
  });
  let next = shapes;
  for (const slots of levels.values()) {
    if (!slots.some((slot) => roots.has(shapes[slot].id))) continue;
    const order = slots.map((slot) => shapes[slot]);
    const picked = order.map((shape) => roots.has(shape.id));
    const moved = order.map((shape, index) => ({ shape, picked: picked[index] }));
    if (op === "front" || op === "back") {
      const chosen = moved.filter((entry) => entry.picked);
      const rest = moved.filter((entry) => !entry.picked);
      moved.splice(0, moved.length, ...(op === "front" ? [...rest, ...chosen] : [...chosen, ...rest]));
    } else if (op === "forward") {
      for (let index = moved.length - 2; index >= 0; index -= 1) {
        if (moved[index].picked && !moved[index + 1].picked) [moved[index], moved[index + 1]] = [moved[index + 1], moved[index]];
      }
    } else {
      for (let index = 1; index < moved.length; index += 1) {
        if (moved[index].picked && !moved[index - 1].picked) [moved[index], moved[index - 1]] = [moved[index - 1], moved[index]];
      }
    }
    if (moved.every((entry, index) => entry.shape === order[index])) continue;
    if (next === shapes) next = [...shapes];
    slots.forEach((slot, index) => {
      next[slot] = moved[index].shape;
    });
  }
  return next;
}

/** `moveSiblings` for one shape. */
export const moveSibling = (shapes: Shape[], id: string, op: Arrange): Shape[] => moveSiblings(shapes, [id], op);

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

/** The ids above `id`, nearest first, ending where the chain stops. Stops at a cycle. */
function ancestorsOf(byId: Map<string, Shape>, id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>([id]);
  for (let up = byId.get(id)?.parentId; up && byId.has(up) && !seen.has(up); up = byId.get(up)?.parentId) {
    seen.add(up);
    out.push(up);
  }
  return out;
}

/** `id` and everything below it. */
export function subtreeIds(shapes: Shape[], id: string): Set<string> {
  const tree = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const shape of shapes) {
      if (shape.parentId && tree.has(shape.parentId) && !tree.has(shape.id)) {
        tree.add(shape.id);
        grew = true;
      }
    }
  }
  return tree;
}

/** A group shape with nothing of its own to draw. `fitGroupBounds` sizes it. */
function emptyGroup(id: string): Shape {
  return { id, kind: "group", x: 0, y: 0, w: 1, h: 1, text: "", fill: "transparent", color: "#1a1a18", fontSize: 16, fontWeight: 400, align: "left", opacity: 1, radius: 0, stroke: "transparent", slide: false };
}

/**
 * Puts the selection's roots (two or more, none locked, a locked one is left out and the rest are grouped) into a new group, and returns the new list.
 * The group goes in the nearest ancestor all of them share (the top level when there is none), at the slot of the topmost member, with the members in
 * their old order inside it. It starts unrotated in that parent and fits their box, and every member keeps its place and turn on the canvas.
 * Returns `shapes` itself when fewer than two can be grouped. `groupId` must be new; a taken id also returns `shapes`.
 */
export function groupShapes(shapes: Shape[], ids: string[], groupId: string): Shape[] {
  if (shapes.some((shape) => shape.id === groupId)) return shapes;
  const locked = lockedIds(shapes);
  const present = new Set(shapes.map((shape) => shape.id));
  const picked = new Set(selectionRoots(shapes, ids.filter((id) => present.has(id))).filter((id) => !locked.has(id)));
  if (picked.size < 2) return shapes;
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  // The nearest ancestor that every member sits under: walk the first member's ancestors until one is in every other chain.
  const chains = [...picked].map((id) => new Set(ancestorsOf(byId, id)));
  const first = ancestorsOf(byId, [...picked][0]);
  const parentId = first.find((up) => chains.every((chain) => chain.has(up))) ?? null;
  const worlds = worldOf(shapes);
  const parentWorld: World | null = parentId ? (worlds.get(parentId) ?? null) : null;
  const hidden = flaggedIds(shapes, "hidden");
  const parentHidden = parentId ? hidden.has(parentId) : false;
  // Each member and what is below it moves into the group. Only the members themselves are re-expressed against the new parent.
  const moving = new Set<string>();
  for (const id of picked) for (const inside of subtreeIds(shapes, id)) moving.add(inside);
  const members = shapes.filter((shape) => picked.has(shape.id));
  const reparented = new Map<string, Shape>();
  for (const member of members) {
    let next: Shape = member;
    if ((member.parentId ?? null) !== parentId) {
      const world = worlds.get(member.id);
      if (world) {
        const local = toLocal(parentWorld, world, member);
        next = { ...member, x: local.x, y: local.y };
        if (local.rotation) next.rotation = local.rotation;
        else delete next.rotation;
      }
    }
    // A member that was hidden by a parent it leaves would show up: keep it hidden.
    if (hidden.has(member.id) && !parentHidden && next.hidden !== true) next = { ...next, hidden: true };
    reparented.set(member.id, { ...next, parentId: groupId });
  }
  const group: Shape = parentId ? { ...emptyGroup(groupId), parentId } : emptyGroup(groupId);
  // Where the group sits: in a member's own slot when it is the topmost and a direct child of the parent, otherwise just above the branch that holds it.
  const order = new Map(shapes.map((shape, index) => [shape.id, index]));
  const topmost = members.reduce((best, member) => ((order.get(member.id) ?? 0) > (order.get(best.id) ?? 0) ? member : best));
  const branch = [topmost.id, ...ancestorsOf(byId, topmost.id)].find((id) => (byId.get(id)?.parentId ?? null) === parentId) ?? topmost.id;
  const direct = branch === topmost.id;
  let anchor = order.get(topmost.id) ?? 0;
  if (!direct) for (const inside of subtreeIds(shapes, branch)) anchor = Math.max(anchor, order.get(inside) ?? 0);
  const rest: Shape[] = [];
  let slot = 0;
  shapes.forEach((shape, index) => {
    if (moving.has(shape.id)) return;
    rest.push(shape);
    if (direct ? index < anchor : index <= anchor) slot = rest.length;
  });
  const inside = shapes.filter((shape) => moving.has(shape.id)).map((shape) => reparented.get(shape.id) ?? shape);
  const next = [...rest.slice(0, slot), group, ...inside, ...rest.slice(slot)];
  return fitGroupBounds(next, groupId);
}

/**
 * Takes each selected group apart: its children go into the group's parent, in the group's slot, with their place and turn on the canvas
 * kept (the group's own rotation is folded in). The group is removed. A locked group (or one inside a locked parent) stays, and ids that are
 * not groups are ignored. Returns `shapes` itself when nothing can be ungrouped. A nested group is one level: its children stay grouped.
 */
export function ungroupShapes(shapes: Shape[], ids: string[]): Shape[] {
  const locked = lockedIds(shapes);
  const byId = new Map(shapes.map((shape) => [shape.id, shape]));
  const groups = new Map<string, Shape>();
  for (const id of selectionRoots(shapes, ids.filter((one) => byId.has(one)))) {
    const shape = byId.get(id);
    if (shape?.kind === "group" && !locked.has(id)) groups.set(id, shape);
  }
  if (!groups.size) return shapes;
  const hidden = flaggedIds(shapes, "hidden");
  /** One child of a group, as a child of the group's parent: place and turn on the canvas kept. */
  const free = (shape: Shape, group: Shape): Shape => {
    // The child's center, as an offset from the group's center in the group's own axes, turned into the parent's axes.
    const turn = rotationOf(group);
    const offset = rotateVec(shape.x + shape.w / 2 - group.w / 2, shape.y + shape.h / 2 - group.h / 2, turn);
    const cx = group.x + group.w / 2 + offset.x;
    const cy = group.y + group.h / 2 + offset.y;
    const rotation = normalizeDeg(rotationOf(shape) + turn);
    const freed: Shape = { ...shape, x: cx - shape.w / 2, y: cy - shape.h / 2 };
    if (group.parentId) freed.parentId = group.parentId;
    else delete freed.parentId;
    if (rotation) freed.rotation = rotation;
    else delete freed.rotation;
    // A group that was hidden hid its children; freed from it they must stay hidden unless the new parent hides them anyway.
    if (hidden.has(shape.id) && !(group.parentId && hidden.has(group.parentId)) && freed.hidden !== true) freed.hidden = true;
    return freed;
  };
  // The children take the group's own slot in the array (in their own order), so sibling reorder cannot leave them below a shape the group was above.
  const out: Shape[] = [];
  for (const shape of shapes) {
    const group = groups.get(shape.id);
    if (group) {
      for (const child of shapes) if (child.parentId === group.id) out.push(free(child, group));
      continue;
    }
    if (shape.parentId && groups.has(shape.parentId)) continue;
    out.push(shape);
  }
  return out;
}

/** Which edge or center of the selection's box every shape lines up with. */
export type Align = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";

/** How far a shape's world box (`box`) must move, in world pixels, to meet `how` on the selection's box (`bounds`). */
function alignDelta(how: Align, bounds: Rect, box: Rect): { dx: number; dy: number } {
  switch (how) {
    case "left":
      return { dx: bounds.x - box.x, dy: 0 };
    case "centerX":
      return { dx: bounds.x + bounds.w / 2 - (box.x + box.w / 2), dy: 0 };
    case "right":
      return { dx: bounds.x + bounds.w - (box.x + box.w), dy: 0 };
    case "top":
      return { dx: 0, dy: bounds.y - box.y };
    case "centerY":
      return { dx: 0, dy: bounds.y + bounds.h / 2 - (box.y + box.h / 2) };
    case "bottom":
      return { dx: 0, dy: bounds.y + bounds.h - (box.y + box.h) };
    default:
      return how satisfies never;
  }
}

/** Moves each shape by its own world delta, expressed in its parent's axes. Skips shapes that would not move; returns `shapes` itself when none do. */
function applyWorldMoves(shapes: Shape[], moves: Map<string, { dx: number; dy: number }>): Shape[] {
  const next = new Map<string, Shape>();
  for (const [id, move] of moves) {
    if (Math.abs(move.dx) < SAME && Math.abs(move.dy) < SAME) continue;
    const shape = shapes.find((item) => item.id === id);
    if (!shape) continue;
    const local = worldDeltaToLocal(shapes, id, move.dx, move.dy);
    next.set(id, { ...shape, x: tidy(shape.x + local.dx), y: tidy(shape.y + local.dy) });
  }
  return next.size ? shapes.map((shape) => next.get(shape.id) ?? shape) : shapes;
}

/**
 * Lines the roots of `ids` up on one edge or center of their combined world box (a turned shape counts by its world box). Only x and y change, by
 * a move in the shape's parent axes, so shapes inside a turned parent line up on the canvas too. A locked root (or one under a locked parent)
 * stays put and still counts in the box. Returns `shapes` itself when fewer than two roots are selected or nothing has to move.
 */
export function alignShapes(shapes: Shape[], ids: string[], how: Align): Shape[] {
  const present = new Set(shapes.map((shape) => shape.id));
  // A hidden root is not on the canvas: it neither moves nor counts in the box.
  const hidden = hiddenIds(shapes);
  const roots = selectionRoots(shapes, ids.filter((id) => present.has(id))).filter((id) => !hidden.has(id));
  if (roots.length < 2) return shapes;
  const worlds = worldOf(shapes);
  const bounds = boundsOf(roots, worlds);
  if (!bounds) return shapes;
  const locked = lockedIds(shapes);
  const moves = new Map<string, { dx: number; dy: number }>();
  for (const id of roots) {
    const world = worlds.get(id);
    if (!world || locked.has(id)) continue;
    moves.set(id, alignDelta(how, bounds, worldBounds(world)));
  }
  return applyWorldMoves(shapes, moves);
}

/**
 * Moves the roots of `ids` by one world delta (an arrow key, or the multi inspector's X and Y). The delta is on the canvas, so a shape inside a turned
 * parent moves along the parent's axes. Locked and hidden roots stay. Returns `shapes` itself when nothing moves.
 */
export function moveSelection(shapes: Shape[], ids: string[], dx: number, dy: number): Shape[] {
  const present = new Set(shapes.map((shape) => shape.id));
  const locked = lockedIds(shapes);
  const hidden = hiddenIds(shapes);
  const moves = new Map<string, { dx: number; dy: number }>();
  for (const id of selectionRoots(shapes, ids.filter((one) => present.has(one)))) if (!locked.has(id) && !hidden.has(id)) moves.set(id, { dx, dy });
  return applyWorldMoves(shapes, moves);
}
