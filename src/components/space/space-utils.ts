import type { Shape, Tool } from "@/lib/domain";

export const tools: { id: Tool; label: string }[] = [
  { id: "select", label: "Select" },
  { id: "frame", label: "Frame" },
  { id: "rect", label: "Rectangle" },
  { id: "text", label: "Text" },
  { id: "draw", label: "Draw" },
  { id: "comment", label: "Comment" },
];

export type Camera = { x: number; y: number; z: number };

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2;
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

export function kindName(shape: Shape) {
  if (shape.image && !shape.text) return "Picture";
  if (shape.kind === "frame") return "Frame";
  if (shape.kind === "rect") return "Rectangle";
  if (shape.kind === "ellipse") return "Ellipse";
  if (shape.kind === "group") return "Group";
  if (shape.kind === "text") return "Text";
  if (shape.kind === "comment") return "Comment";
  return "Drawing";
}

export function layerTool(shape: Shape): Tool {
  if (shape.image && !shape.text) return "rect";
  if (shape.kind === "text") return "text";
  if (shape.kind === "comment") return "comment";
  if (shape.kind === "draw") return "draw";
  if (shape.kind === "rect") return "rect";
  if (shape.kind === "ellipse") return "ellipse";
  return "frame";
}

/** Slide-frame text: a frame's copy lives on its nested text part after `nestParts`. A hidden part is not part of the copy. */
export function frameCopy(shapes: Shape[], frame: Shape) {
  return shapes.find((item) => item.parentId === frame.id && item.kind === "text" && !item.hidden)?.text || frame.text;
}
