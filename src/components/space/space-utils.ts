import type { ShortcutId } from "@/components/space/space-shortcuts";
import type { Shape, Tool } from "@/lib/domain";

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

/** What Slides says when someone tries a Freeform-only action: a marquee, snapping, align or group. One string, shared by every place that refuses. */
export const FREEFORM_ONLY_NOTE = "Switch to Freeform to select several, snap, align or group.";

/** What Paste and Group say when a slide would stop being one: a top-level frame is a slide only while it sits at the board's top level. */
export const FRAMES_TOP_NOTE = "Frames stay on the board's top level.";

/** What Paste and Duplicate say when the copies would not fit: the server holds at most `MAX_SHAPES` shapes per board. */
export const BOARD_FULL_NOTE = "Board is full.";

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

export function newShape(kind: Shape["kind"], x: number, y: number, text = "New frame"): Shape {
  return {
    id: newShapeId(),
    kind,
    x,
    y,
    w: kind === "text" || kind === "comment" ? 220 : 320,
    h: kind === "text" || kind === "comment" ? 80 : 180,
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

/** Slide-frame text: a frame's copy lives on its nested text part after `nestParts`. A hidden part is not part of the copy. */
export function frameCopy(shapes: Shape[], frame: Shape) {
  return shapes.find((item) => item.parentId === frame.id && item.kind === "text" && !item.hidden)?.text || frame.text;
}
