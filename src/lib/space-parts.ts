import type { Shape } from "@/lib/domain";

/** The parts a frame is made of: no React, no store. The editor, a thumbnail and the review check all see the same split content. */

/** A top-level frame's text and image become child parts, so each can be edited on its own. `cite` and `generated` stay on the frame. */
export function splitFrame(shape: Shape): Shape[] {
  if (shape.kind !== "frame" || shape.parentId || (!shape.text && !shape.image)) return [shape];
  const parent: Shape = { ...shape, text: "", image: undefined };
  const parts: Shape[] = [parent];
  const base: Shape = { ...shape };
  delete base.cite;
  delete base.generated;
  if (shape.text) {
    parts.push({
      ...base,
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
      ...base,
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

/** Splits every top-level frame that has no children yet. Content that is already split comes back with the same shapes. */
export function nestParts(shapes: Shape[]): Shape[] {
  const parents = new Set(shapes.map((shape) => shape.parentId).filter((id): id is string => Boolean(id)));
  return shapes.flatMap((shape) => {
    if (shape.parentId) return [shape];
    if (shape.kind === "frame" && !parents.has(shape.id)) return splitFrame(shape);
    return [shape];
  });
}

/** Slide-frame text: a frame's copy lives on its nested text part after `nestParts`. A hidden part is not part of the copy. */
export function frameCopy(shapes: Shape[], frame: Shape) {
  return shapes.find((item) => item.parentId === frame.id && item.kind === "text" && !item.hidden)?.text || frame.text;
}

/** A `JSON.stringify` replacer that orders object keys, so two values that are equal serialize to the same text. */
export function sortKeys(_key: string, value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
