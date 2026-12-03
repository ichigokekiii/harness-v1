import type { Shape } from "@/lib/domain";

/** Pure number work for the Space board. No React, no store, so `src/lib` can use it. */

export type Camera = { x: number; y: number; z: number };

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2;

/** A rotation in degrees, wrapped to 0 up to 360 and rounded to a tenth. Anything that is not a number is 0. */
export function normalizeDeg(value: number) {
  if (!Number.isFinite(value)) return 0;
  const deg = ((value % 360) + 360) % 360;
  // Rounding can reach 360 (359.96), which is 0.
  return (Math.round(deg * 10) % 3600) / 10;
}

export function rotationOf(shape: Shape) {
  const value = shape.rotation;
  return typeof value === "number" ? normalizeDeg(value) : 0;
}

/** Rotate a vector by `deg` degrees clockwise (screen coordinates, y down). */
export function rotateVec(x: number, y: number, deg: number) {
  if (!deg) return { x, y };
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}
