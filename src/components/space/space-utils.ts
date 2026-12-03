import type { Shape, Tool } from "@/lib/domain";
import { type Camera, MAX_ZOOM, MIN_ZOOM } from "@/lib/space-math";

export { type Camera, MAX_ZOOM, MIN_ZOOM, normalizeDeg, rotateVec, rotationOf } from "@/lib/space-math";

export const tools: { id: Tool; label: string }[] = [
  { id: "select", label: "Select" },
  { id: "frame", label: "Frame" },
  { id: "rect", label: "Rectangle" },
  { id: "text", label: "Text" },
  { id: "draw", label: "Draw" },
  { id: "comment", label: "Comment" },
];

export const MIN_W = 48;
export const MIN_H = 32;

export function clampZoom(z: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

/** Zoom to `z` while keeping the point (ox, oy), in stage pixels, fixed on screen. */
export function zoomAround(cam: Camera, ox: number, oy: number, z: number): Camera {
  const ratio = z / cam.z;
  return { z, x: ox - (ox - cam.x) * ratio, y: oy - (oy - cam.y) * ratio };
}

export function newShape(kind: Shape["kind"], x: number, y: number, text = "New frame"): Shape {
  return {
    id: `shape-${crypto.randomUUID().slice(0, 8)}`,
    kind,
    x,
    y,
    w: kind === "text" || kind === "comment" ? 220 : 320,
    h: kind === "text" || kind === "comment" ? 80 : 180,
    text: kind === "comment" ? "Note" : text,
    fill: kind === "rect" ? "#fdcc01" : "#ffffff",
    color: "#1a1a18",
    fontSize: kind === "frame" ? 24 : 16,
    fontWeight: kind === "frame" ? 600 : 400,
    align: "left",
    opacity: 1,
    radius: 12,
    stroke: "#e6e4de",
    slide: kind === "frame",
    points: kind === "draw" ? [{ x: 0, y: 0 }] : undefined,
  };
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
