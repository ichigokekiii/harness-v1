import type { ShortcutId } from "@/components/space/space-shortcuts";
import type { LibraryDocument, Shape, Tool } from "@/lib/domain";
import type { CanvasLayout } from "@/lib/space-geometry";
import { type FramePresetId, framePresets } from "@/lib/space-templates";

export { frameCopy } from "@/lib/space-parts";
export { type Camera, clampZoom, FIT_PADDING, MAX_ZOOM, MIN_ZOOM, normalizeDeg, rotateVec, rotationOf, ZOOM_STEP, zoomAround } from "@/lib/space-math";

type ToolButton = { id: Tool; label: string; shortcut: ShortcutId };

/** The pill's tool buttons that stand alone, left to right. Shape is the two below, behind one button. */
export const moveTool = { id: "select", label: "Move", shortcut: "tool-select" } as const satisfies ToolButton;
export const frameTool = { id: "frame", label: "Frame", shortcut: "tool-frame" } as const satisfies ToolButton;
export const textTools = [
  { id: "text", label: "Text", shortcut: "tool-text" },
  { id: "draw", label: "Draw", shortcut: "tool-draw" },
  { id: "comment", label: "Comment", shortcut: "tool-comment" },
] as const satisfies readonly ToolButton[];

/** What the Shape button and its menu offer. The button shows the last one picked. */
export const shapeTools = [
  { id: "rect", label: "Rectangle", shortcut: "tool-rect" },
  { id: "ellipse", label: "Ellipse", shortcut: "tool-ellipse" },
] as const satisfies readonly ToolButton[];

export type ShapeToolId = (typeof shapeTools)[number]["id"];

/** A frame size in the canvas menu, where "Letter" alone would not say it is a frame. */
export const frameEntryLabel = (size: string) => `Frame: ${size}`;

/** What Slides says when someone tries a Freeform-only action: a marquee, snapping, align or group. One string, shared by every place that refuses. */
export const FREEFORM_ONLY_NOTE = "Switch to Freeform to select several, snap, align or group.";

/** Why a slide's X, Y and rotation are off, and what an arrow on a slide says. */
export const SLIDE_PLACE_NOTE = "A slide's place follows its order. Reorder slides in the grid.";

/** Why the tools that add are off on the grid of slides. */
export const GRID_TOOLS_NOTE = "Open a slide to add to it.";

/** Why the Frame tool is off in an open slide: frames never nest. */
export const FRAME_IN_SLIDE_NOTE = "Frames are slides. Add a slide from the grid.";

/** What a locked selection says, and why the tools that add are off in a locked slide. */
export const LOCKED_NOTE = "Locked. Unlock to edit.";

/** What Paste and Group say when a slide would stop being one: a top-level frame is a slide only while it sits at the board's top level. */
export const FRAMES_TOP_NOTE = "Frames stay on the board's top level.";

/** What Paste and Duplicate say when the copies would not fit: the server holds at most `MAX_SHAPES` shapes per board. */
export const BOARD_FULL_NOTE = "Board is full.";

/** Space home's answer to a file it will not take. */
export const ATTACH_REFUSED_NOTE = "Choose a PDF or DOCX under 20 MB.";

/** What a slide that cannot move further says. */
export const FIRST_SLIDE_NOTE = "This is the first slide.";
export const LAST_SLIDE_NOTE = "This is the last slide.";

/** A press that travels less than this many screen pixels is a click, not a drag. */
export const DRAG_SLOP = 4;

/** What Slides says when the Draw tool is used there: Slides only shows frames, so a stroke would not appear. */
export const DRAW_FREEFORM_NOTE = "Switch to Freeform to draw.";

/** Freehand strokes: line width in board pixels, the gap between recorded points in screen pixels, and the most points one stroke keeps. */
export const STROKE_WIDTH = 3;
export const STROKE_STEP = 2;
export const MAX_STROKE_POINTS = 2000;
/** The default stroke follows the ink token, so it reads in light and dark. */
export const DRAW_INK = "var(--text-primary)";

export const MIN_W = 48;
export const MIN_H = 32;

/** An id for a shape made on the canvas, or copied. */
export const newShapeId = () => `shape-${crypto.randomUUID().slice(0, 8)}`;

/** `preset` sizes a frame and nothing else. */
export function newShape(kind: Shape["kind"], x: number, y: number, text = "New frame", preset: FramePresetId | null = null): Shape {
  const size = kind === "frame" ? framePresets.find((item) => item.id === preset) : undefined;
  return {
    id: newShapeId(),
    kind,
    x,
    y,
    w: size?.w ?? (kind === "text" || kind === "comment" ? 220 : 320),
    h: size?.h ?? (kind === "text" || kind === "comment" ? 80 : 180),
    text: kind === "comment" ? "Note" : kind === "draw" ? "" : text,
    fill: kind === "rect" ? "#fdcc01" : kind === "draw" ? "transparent" : "#ffffff",
    color: "#1a1a18",
    fontSize: kind === "frame" ? 24 : 16,
    fontWeight: kind === "frame" ? 600 : 400,
    align: "left",
    opacity: 1,
    radius: 12,
    stroke: kind === "draw" ? DRAW_INK : "#e6e4de",
    slide: kind === "frame",
    points: kind === "draw" ? [{ x: 0, y: 0 }] : undefined,
  };
}

/** The drag type of a Library card. It carries a `CitedDoc` as JSON, beside the title as plain text. */
export const SPACE_DOC_TYPE = "application/x-space-doc";

export type CitedDoc = { id: string; title: string };

/** The documents the Library tab lists, and the only ones that can be cited. */
export const approvedDocs = (documents: readonly LibraryDocument[]) => documents.filter((doc) => doc.status === "approved");

/**
 * The listed document a drag names, or null for anything else that is dropped. Any page can start a drag of this type, so only the id
 * is read from it, and the title is the document's own.
 */
export function docFromDrag(data: Pick<DataTransfer, "getData">, documents: readonly LibraryDocument[]): CitedDoc | null {
  try {
    const value: unknown = JSON.parse(data.getData(SPACE_DOC_TYPE));
    if (typeof value !== "object" || value === null || !("id" in value)) return null;
    const found = approvedDocs(documents).find((doc) => doc.id === value.id);
    return found ? { id: found.id, title: found.title } : null;
  } catch {
    return null;
  }
}

/**
 * What a library document becomes: a frame in Freeform, a slide on the grid, a text shape in an open slide, each linked to the
 * document's first page. The caller places it. `preset` sizes the slide, as it does for Add slide.
 */
export function citedShape(doc: CitedDoc, layout: CanvasLayout, preset: FramePresetId | null = null): Shape {
  const cite = { docId: doc.id, title: doc.title, page: 1 };
  switch (layout) {
    case "free":
      return { ...newShape("frame", 140, 160, doc.title), cite };
    case "grid":
      return { ...newShape("frame", 140, 160, doc.title, preset ?? "slide"), cite };
    case "slide":
      return { ...newShape("text", 140, 160, doc.title), cite };
    default:
      return layout satisfies never;
  }
}

/** The kind a creation tool makes, or null for a tool that does not place a shape (Move, Draw, Hand). */
export function creationKind(tool: Tool): Shape["kind"] | null {
  switch (tool) {
    case "frame":
      return "frame";
    case "rect":
    case "ellipse":
    case "text":
    case "comment":
      return tool;
    case "select":
    case "draw":
    case "hand":
      return null;
    default: {
      const unhandled: never = tool;
      throw new Error(`No kind for the tool ${String(unhandled)}`);
    }
  }
}

export function layerName(shape: Shape) {
  if (shape.image && !shape.text) return "Picture";
  if (shape.kind === "frame") return "Frame";
  if (shape.kind === "text" || shape.kind === "comment") return shape.text.split("\n")[0] || "Text";
  if (shape.kind === "draw") return "Drawing";
  if (shape.kind === "ellipse") return "Ellipse";
  if (shape.kind === "group") return "Group";
  return shape.kind;
}

export function kindName(shape: Shape): string {
  if (shape.image && !shape.text) return "Picture";
  const kind = shape.kind;
  switch (kind) {
    case "frame":
      return "Frame";
    case "rect":
      return "Rectangle";
    case "ellipse":
      return "Ellipse";
    case "group":
      return "Group";
    case "text":
      return "Text";
    case "comment":
      return "Comment";
    case "draw":
      return "Drawing";
    default:
      return kind satisfies never;
  }
}

export function layerTool(shape: Shape): Tool {
  if (shape.image && !shape.text) return "rect";
  const kind = shape.kind;
  switch (kind) {
    case "text":
    case "comment":
    case "draw":
    case "rect":
    case "ellipse":
    case "frame":
      return kind;
    // No tool makes a group; `LayerIcon` draws its own icon for one.
    case "group":
      return "frame";
    default:
      return kind satisfies never;
  }
}
