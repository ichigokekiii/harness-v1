import type { Shape } from "@/lib/domain";
import { slides } from "@/lib/space-slides";

/** The note under every draft: the agent's output is a sample until a teacher has read it. */
export const REVIEW_NOTE = "Draft-AI, teacher review required.";

/** How many slides a board has. */
export const frameCount = (shapes: Pick<Shape, "kind" | "parentId" | "hidden">[]) => slides(shapes).length;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** What the agent log says it drafted. N comes from the board's frames, never from a fixed number. */
export const draftedLabel = (frames: number) => `Drafted ${plural(frames, "frame")}`;

/** The title of a board made from a prompt with no usable words in it. */
export const DEFAULT_BOARD_TITLE = "Untitled board";

/** The most log lines a board keeps. The server accepts exactly this many, so a save is never refused for the log's length. */
export const LOG_LIMIT = 5000;

/** The newest `LOG_LIMIT` lines. The log is only appended to, so the oldest are the ones to drop. */
export const capLog = <T>(log: T[]): T[] => (log.length > LOG_LIMIT ? log.slice(log.length - LOG_LIMIT) : log);
