import type { AgentEntry, Board, Cite, Shape } from "@/lib/domain";
import { MAX_ITEMS, MAX_SHAPES, clipText } from "@/lib/space-limits";
import { lockedIds, selectionRoots, subtreeIds } from "@/lib/space-ops";
import { splitFrame } from "@/lib/space-parts";
import { slideTitle, slides } from "@/lib/space-slides";
import { slideFrame } from "@/lib/space-templates";

/** The note under every draft: the agent's output is a sample until a teacher has read it. */
export const REVIEW_NOTE = "Draft-AI, teacher review required.";

/** Said wherever the stub drafts and a file might seem to have been read. */
export const NO_FILE_NOTE = "Sample draft. No file was read. Teacher review required.";

/** The note on a board opened from a template. */
export const TEMPLATE_NOTE = "Template text is a starting point. Edit it before class.";

/** How many slides a board has. */
export const frameCount = (shapes: Pick<Shape, "kind" | "parentId" | "hidden">[]) => slides(shapes).length;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** What the agent log says it drafted. N comes from the board's frames, never from a fixed number. */
export const draftedLabel = (frames: number) => `Drafted ${plural(frames, "frame")}`;

/** What the agent log says a revision's chips link to. It names a link, never a read. */
export const linkedLabel = (sources: number) => `Linked ${plural(sources, "library source")}`;

/** The library page a citation points at. */
export const citeHref = (cite: Cite) => `/library/${encodeURIComponent(cite.docId)}#doc-page-${cite.page}`;

/** One citation for each distinct document with a chip on these shapes or inside them, in board order. */
export function linkedSources(shapes: Shape[], ids: readonly string[]): Cite[] {
  const within = new Set(ids.flatMap((id) => [...subtreeIds(shapes, id)]));
  const found = new Map<string, Cite>();
  for (const shape of shapes) if (within.has(shape.id) && shape.cite && !found.has(shape.cite.docId)) found.set(shape.cite.docId, shape.cite);
  return [...found.values()];
}

/** The title of a board made from a prompt with no usable words in it. */
export const DEFAULT_BOARD_TITLE = "Untitled board";

/** The most log lines a board keeps. The server accepts exactly this many, so a save is never refused for the log's length. */
export const LOG_LIMIT = 5000;

/** The newest `LOG_LIMIT` lines. The log is only appended to, so the oldest are the ones to drop. */
export const capLog = <T>(log: T[]): T[] => (log.length > LOG_LIMIT ? log.slice(log.length - LOG_LIMIT) : log);

/**
 * The words a revision of a slide edits: its own text part, else words grouped inside it, else the frame itself when it holds none.
 * Null when every word it has is locked: a new box would lie on top of them.
 */
function slideWords(shapes: Shape[], frame: Shape, locked: Set<string>): Shape | null {
  const within = subtreeIds(shapes, frame.id);
  const texts = shapes.filter((item) => item.id !== frame.id && item.kind === "text" && within.has(item.id));
  if (!texts.length) return frame;
  return texts.find((item) => item.parentId === frame.id && !locked.has(item.id)) ?? texts.find((item) => !locked.has(item.id)) ?? null;
}

/**
 * What a revision edits: for each selected top-level frame, its words (see `slideWords`), and each selected text shape.
 * Locked shapes and every other kind are left out. Each shape appears once.
 */
export function reviseTargets(shapes: Shape[], ids: readonly string[]): Shape[] {
  const locked = lockedIds(shapes);
  const targets = new Map<string, Shape>();
  for (const id of selectionRoots(shapes, [...ids])) {
    const shape = shapes.find((item) => item.id === id);
    if (!shape || locked.has(id) || (shape.kind !== "frame" && shape.kind !== "text")) continue;
    const target = shape.kind === "frame" ? slideWords(shapes, shape, locked) : shape;
    if (target) targets.set(target.id, target);
  }
  return [...targets.values()];
}

/** The top-level shape that holds this one, or the shape itself. */
function rootOf(shapes: Shape[], shape: Shape): Shape {
  const parent = shape.parentId ? shapes.find((item) => item.id === shape.parentId) : undefined;
  return parent ? rootOf(shapes, parent) : shape;
}

/**
 * Tags the targets' words as a sample revision and marks the frame that holds each as generated. A frame with no words at all gets
 * `words` in a new text part: the editor never draws a frame's own text.
 */
function revised(shapes: Shape[], targets: Shape[], words: string, newId: () => string): Shape[] {
  const edited = new Set(targets.map((target) => target.id));
  const marked = new Set(targets.map((target) => rootOf(shapes, target)).filter((root) => root.kind === "frame").map((root) => root.id));
  return shapes.flatMap((shape) => {
    if (!edited.has(shape.id) && !marked.has(shape.id)) return [shape];
    const next: Shape = { ...shape };
    if (marked.has(shape.id)) next.generated = true;
    if (!edited.has(shape.id)) return [next];
    if (shape.kind === "frame" && !shape.text) {
      // The part `splitFrame` would make, under an id of its own: an older part of this frame may sit in a group by now.
      const part = splitFrame({ ...shape, parentId: undefined, image: undefined, text: words })[1];
      return part ? [next, { ...part, id: `shape-${newId()}` }] : [next];
    }
    return [{ ...next, text: clipText(`${shape.text} (Sample revision, check before use.)`) }];
  });
}

/**
 * The Space agent is still a stub, and no file is read. Without `revise` it adds one sample slide; with the selected ids it tags what it may
 * edit among them as a sample revision. Returns the board's shapes and log after that, or the board's own arrays when nothing may be edited.
 * `newId` gives the unique part of every new id.
 */
export function draftFrame(board: Board, said: string, newId: () => string, revise?: readonly string[]): { shapes: Shape[]; log: AgentEntry[] } {
  const targets = revise ? reviseTargets(board.shapes, revise) : [];
  if (revise && !targets.length) return { shapes: board.shapes, log: board.log };
  // The server refuses a text over its limit, and one refused save blocks every later one, so nothing the stub writes is longer than that.
  const words = clipText(said);
  let shapes: Shape[];
  let drafted: Pick<Extract<AgentEntry, { kind: "step" }>, "label" | "items">;
  let sources: Cite[] = [];
  if (revise) {
    shapes = revised(board.shapes, targets, words || "Draft section", newId);
    // The server refuses a board over its limit, and one refused save blocks every later one.
    if (shapes.length > MAX_SHAPES) return { shapes: board.shapes, log: board.log };
    // A revised slide brings every chip on it. Anything else brings only its own, not its neighbors'.
    const edited = targets.map((target) => {
      const root = rootOf(board.shapes, target);
      return root.kind === "frame" ? root.id : target.id;
    });
    sources = linkedSources(board.shapes, edited);
    drafted = { label: "Draft section" };
  } else {
    const frame: Shape = {
      ...slideFrame({ id: `shape-${newId()}`, x: 120 + board.shapes.length * 24, y: 140, text: words || "Draft section", fontSize: 22, fontWeight: 600 }),
      generated: true,
    };
    shapes = [...board.shapes, ...splitFrame(frame)];
    // The log names the frames this draft put on the board, counted from the board itself.
    drafted = { label: draftedLabel(frameCount(shapes) - frameCount(board.shapes)), items: [{ text: slideTitle(shapes, frame), shapeId: frame.id }] };
  }
  const id = () => `log-${newId()}`;
  const linked = (): AgentEntry => ({
    id: id(),
    kind: "step",
    state: "done",
    label: linkedLabel(sources.length),
    items: sources.slice(0, MAX_ITEMS).map((cite) => ({ text: clipText(`${cite.title}, p. ${cite.page}`), href: citeHref(cite) })),
  });
  const log = capLog<AgentEntry>([
    ...board.log,
    { id: id(), kind: "user", text: words || "Revise this section", at: new Date().toISOString() },
    ...(sources.length ? [linked()] : []),
    { id: id(), kind: "step", state: "done", ...drafted },
    { id: id(), kind: "step", state: "done", label: "Check gaps" },
    { id: id(), kind: "note", text: NO_FILE_NOTE },
  ]);
  return { shapes, log };
}
