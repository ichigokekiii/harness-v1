import type { Shape } from "@/lib/domain";
import { worldBounds, worldOf } from "@/lib/space-geometry";
import { hiddenIds, moveSiblings, subtreeIds } from "@/lib/space-ops";
import { frameCopy, nestParts, sortKeys } from "@/lib/space-parts";

/** The deck of a board: which shapes are slides, their order, and their names. No React, no store, and no input is changed. */

/** The board's slides: its visible top-level frames, in array order. */
export function slides<T extends Pick<Shape, "kind" | "parentId" | "hidden">>(shapes: T[]): T[] {
  return shapes.filter((shape) => shape.kind === "frame" && !shape.parentId && !shape.hidden);
}

/** The first line of the slide's words, or its number in the deck when it has none. */
export function slideTitle(shapes: Shape[], frame: Shape): string {
  const line = frameCopy(shapes, frame)
    .split("\n")
    .map((text) => text.trim())
    .find(Boolean);
  return line ?? `Slide ${slides(shapes).findIndex((slide) => slide.id === frame.id) + 1}`;
}

/**
 * Every word a slide shows: its visible text shapes at any depth, top to bottom and then left to right with the slide held upright,
 * one after the other. The frame's own words go first when it has no text part. Comments stay out.
 */
function slideBody(shapes: Shape[], frame: Shape): string {
  const ids = subtreeIds(shapes, frame.id);
  const inside = shapes.filter((shape) => ids.has(shape.id)).map((shape) => (shape.id === frame.id ? { ...shape, x: 0, y: 0, rotation: undefined } : shape));
  const hidden = hiddenIds(inside);
  const world = worldOf(inside);
  const texts = inside
    .flatMap((shape) => {
      const at = world.get(shape.id);
      if (shape.kind !== "text" || hidden.has(shape.id) || !at) return [];
      const { x, y } = worldBounds(at);
      // Whole pixels, so two boxes set level do not swap places over a rounding error.
      return [{ text: shape.text, x: Math.round(x), y: Math.round(y) }];
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const own = inside.some((shape) => shape.kind === "text" && shape.parentId === frame.id) ? "" : frame.text;
  return [own, ...texts.map((item) => item.text)].filter((text) => text.trim()).join("\n");
}

/** What both exports print, in deck order: each slide's name in the grid, and its words as typed. */
export function deckSlides(shapes: Shape[]): { id: string; title: string; body: string }[] {
  return slides(shapes).map((frame) => ({ id: frame.id, title: slideTitle(shapes, frame), body: slideBody(shapes, frame) }));
}

/** What the Slides canvas shows: the grid of every slide, or one open slide. */
export type SlidesView = { kind: "grid" } | { kind: "slide"; id: string };

export const GRID: SlidesView = { kind: "grid" };

/** The view that can be shown now: a slide that is gone, hidden or no longer a slide falls back to `GRID`. */
export function viewOf(shapes: Shape[], view: SlidesView): SlidesView {
  switch (view.kind) {
    case "grid":
      return GRID;
    case "slide":
      return slides(shapes).some((slide) => slide.id === view.id) ? view : GRID;
    default:
      return view satisfies never;
  }
}

/** One step either way, or to a place in the deck: `index` is where the first moved slide ends up, counted from 0. */
export type SlideMove = "earlier" | "later" | { index: number };

function reorder(deck: Shape[], ids: readonly string[], to: SlideMove): Shape[] {
  if (to === "earlier" || to === "later") return moveSiblings(deck, [...ids], to === "earlier" ? "backward" : "forward");
  const picked = new Set(ids);
  const moved = deck.filter((slide) => picked.has(slide.id));
  const next = deck.filter((slide) => !picked.has(slide.id));
  next.splice(Math.max(0, Math.min(to.index, next.length)), 0, ...moved);
  return next;
}

/**
 * Reorders the slides in `ids`, keeping their order among themselves. Only the array places that hold slides change, so children,
 * loose shapes and hidden frames stay put. Returns `shapes` itself when nothing moves.
 */
export function moveSlides(shapes: Shape[], ids: readonly string[], to: SlideMove): Shape[] {
  const deck = slides(shapes);
  const order = reorder(deck, ids, to);
  if (order.every((slide, index) => slide === deck[index])) return shapes;
  const held = new Set(deck);
  let place = 0;
  return shapes.map((shape) => (held.has(shape) ? order[place++] : shape));
}

/**
 * The slide and everything inside it, as one comparable text, or null when it is not there. The frame goes first wherever it sits in
 * the array: reordering the deck moves the frame past its own parts without changing the slide.
 */
function slideKey(shapes: Shape[], id: string): string | null {
  const parts = nestParts(shapes);
  const frame = parts.find((shape) => shape.id === id);
  if (!frame) return null;
  const inside = new Set([id]);
  let size = 0;
  while (size < inside.size) {
    size = inside.size;
    for (const shape of parts) if (shape.parentId && inside.has(shape.parentId)) inside.add(shape.id);
  }
  return JSON.stringify([frame, ...parts.filter((shape) => shape.id !== id && inside.has(shape.id))], sortKeys);
}

/** A generated slide stays a draft until the saved version holds it exactly as it is now. */
export function needsReview(shapes: Shape[], saved: Shape[] | null, id: string): boolean {
  if (!shapes.find((shape) => shape.id === id)?.generated) return false;
  return saved === null || slideKey(shapes, id) !== slideKey(saved, id);
}
