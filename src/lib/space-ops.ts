import { rotateVec, rotationOf } from "@/lib/space-math";
import type { Shape } from "@/lib/domain";
import { flaggedIds, hasFlag, worldBounds } from "@/lib/space-geometry";

/** Pure edits on the shape list: no React, no store. */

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
