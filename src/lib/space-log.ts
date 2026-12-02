import type { Shape } from "@/lib/domain";

/** The note under every draft: the agent's output is a sample until a teacher has read it. */
export const REVIEW_NOTE = "Draft-AI, teacher review required.";

/** Slides on a board: its top-level frames, the same ones the export writes. */
export const frameCount = (shapes: Pick<Shape, "kind" | "parentId">[]) => shapes.filter((shape) => shape.kind === "frame" && !shape.parentId).length;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** What the agent log says it drafted. N comes from the board's frames, never from a fixed number. */
export const draftedLabel = (frames: number) => `Drafted ${plural(frames, "frame")}`;

/**
 * What the agent log says it read: nothing unless a source is really attached to the board (none can be yet, and the
 * agent reads no file), so the log never claims a read that did not happen.
 */
export const readLabel = (sources: number) => (sources >= 1 ? `Read ${plural(sources, "source")}` : null);
