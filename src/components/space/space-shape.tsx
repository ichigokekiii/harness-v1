"use client";

import { useRef, useState } from "react";
import { type Draft, normalizeDeg, rotationOf, snapshot, useSpace, withShape } from "@/components/space-store";
import { MIN_H, MIN_W, rotateVec } from "@/components/space/space-utils";
import { cn } from "@/lib/cn";
import type { Shape } from "@/lib/domain";
import { resolveTarget, scopeOf, worldDeltaToLocal } from "@/lib/space-geometry";
import { isLocked } from "@/lib/space-ops";

const corners = ["nw", "ne", "sw", "se"] as const;
type Corner = (typeof corners)[number];

/** Corner position relative to the center, in half-sizes. */
const cornerSign: Record<Corner, { x: -1 | 1; y: -1 | 1 }> = {
  nw: { x: -1, y: -1 },
  ne: { x: 1, y: -1 },
  sw: { x: -1, y: 1 },
  se: { x: 1, y: 1 },
};

/** The gesture that holds the window listeners now. A new one ends it first, so listeners never pile up. */
let endActive: (() => void) | null = null;

/**
 * A pointer gesture that changes the board live with `patch`. The first move starts it (autosave waits),
 * pointer-up records one undo step from `before`, and pointer-cancel puts `before` back.
 * A release can be lost (alt-tab, a drag that leaves the window): a blur, a hidden tab or a move with no button held ends it too.
 * It belongs to the board it started on: once the store loads another one, its listeners are gone and it does nothing.
 */
function trackGesture(before: Draft, onMove: (event: PointerEvent) => void) {
  endActive?.();
  const epoch = useSpace.getState().epoch;
  let moved = false;
  let done = false;
  const detach = () => {
    done = true;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("blur", up);
    document.removeEventListener("visibilitychange", hide);
    unsubscribe();
    if (endActive === up) endActive = null;
  };
  const unsubscribe = useSpace.subscribe((state) => {
    if (state.epoch !== epoch) detach();
  });
  function move(event: PointerEvent) {
    if (event.buttons === 0) {
      up();
      return;
    }
    if (!moved) {
      moved = true;
      useSpace.getState().beginGesture();
    }
    onMove(event);
  }
  function up() {
    if (done) return;
    detach();
    if (moved) useSpace.getState().endGesture(before);
  }
  function cancel() {
    if (done) return;
    detach();
    if (moved) useSpace.getState().abortGesture(before);
  }
  function hide() {
    if (document.visibilityState === "hidden") up();
  }
  endActive = up;
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("blur", up);
  document.addEventListener("visibilitychange", hide);
}

export function ShapeView({ shape, readOnly, zoom, parentRotation = 0, lockedAbove = false }: { shape: Shape; readOnly: boolean; zoom: number; parentRotation?: number; lockedAbove?: boolean }) {
  const select = useSpace((state) => state.select);
  const toggleSelect = useSpace((state) => state.toggleSelect);
  const patch = useSpace((state) => state.patch);
  const commit = useSpace((state) => state.commit);
  const closeEdit = useSpace((state) => state.closeEdit);
  const board = useSpace((state) => state.board);
  const selected = useSpace((state) => state.selectedIds.includes(shape.id));
  // Handles show for a lone selection only: moving or resizing several at once is not built yet.
  const alone = useSpace((state) => state.selectedIds.length === 1);
  const children = board?.shapes.filter((item) => item.parentId === shape.id) ?? [];
  const textLike = shape.kind === "text" || shape.kind === "comment";
  const picture = Boolean(shape.image) && !shape.text;
  const [editingState, setEditing] = useState(false);
  // Deselecting ends a text edit. Derived at render so no effect has to sync it.
  const editing = editingState && selected;
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const scale = zoom || 1;
  const rotation = rotationOf(shape);
  /** A locked shape, or one inside a locked parent, ignores the pointer. */
  const locked = lockedAbove || shape.locked === true;
  /** Frames and groups hold other shapes, so they are groups, not buttons (axe nested-interactive). */
  const container = shape.kind === "frame" || shape.kind === "group";

  /** Screen-pixel pointer delta to the parent's (unrotated, unscaled) coordinate space. */
  function toParent(dx: number, dy: number) {
    return rotateVec(dx / scale, dy / scale, -parentRotation);
  }

  function startTextEdit() {
    if (shape.kind === "draw") return;
    setEditing(true);
  }

  /** A run of typing is one undo step. It closes when the field loses focus. */
  function finishTextEdit() {
    setEditing(false);
    closeEdit();
  }

  function startResize(corner: Corner, event: React.PointerEvent) {
    event.stopPropagation();
    if (!board) return;
    const before = snapshot(board);
    const start = { x: event.clientX, y: event.clientY, sx: shape.x, sy: shape.y, w: shape.w, h: shape.h };
    const sign = cornerSign[corner];
    // The opposite corner stays put, in parent space, while the dragged one follows the pointer.
    const anchor = rotateVec((-sign.x * start.w) / 2, (-sign.y * start.h) / 2, rotation);
    const anchorX = start.sx + start.w / 2 + anchor.x;
    const anchorY = start.sy + start.h / 2 + anchor.y;
    trackGesture(before, (ev) => {
      const parent = toParent(ev.clientX - start.x, ev.clientY - start.y);
      const local = rotateVec(parent.x, parent.y, -rotation);
      const w = Math.max(MIN_W, start.w + sign.x * local.x);
      const h = Math.max(MIN_H, start.h + sign.y * local.y);
      const offset = rotateVec((-sign.x * w) / 2, (-sign.y * h) / 2, rotation);
      patch(shape.id, { x: anchorX - offset.x - w / 2, y: anchorY - offset.y - h / 2, w, h });
    });
  }

  function startRotate(event: React.PointerEvent<HTMLSpanElement>) {
    event.stopPropagation();
    const host = event.currentTarget.parentElement;
    if (!board || !host) return;
    const before = snapshot(board);
    const rect = host.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angleAt = (x: number, y: number) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
    const startAngle = angleAt(event.clientX, event.clientY);
    trackGesture(before, (ev) => {
      let next = rotation + angleAt(ev.clientX, ev.clientY) - startAngle;
      if (ev.shiftKey) next = Math.round(next / 15) * 15;
      patch(shape.id, { rotation: normalizeDeg(next) });
    });
  }

  // A hidden shape and everything inside it is not drawn: its children are drawn by it, so they go too.
  if (shape.hidden) return null;

  return (
    <>
    <div
      role={editing || container ? "group" : "button"}
      tabIndex={editing ? -1 : 0}
      // The name carries the full visible text so it matches what is on screen (axe label-content-name-mismatch).
      aria-label={picture ? "Picture" : (shape.text || (shape.kind === "frame" ? "Frame" : shape.kind)).replace(/\s+/g, " ").trim()}
      aria-pressed={editing || container ? undefined : selected}
      data-shape-id={shape.id}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "absolute text-left",
        // A group is a transparent container: no border, fill or text of its own.
        shape.kind !== "group" && "border",
        shape.kind === "group" ? "overflow-visible" : shape.kind === "frame" ? "overflow-visible shadow-[0_1px_2px_rgb(38_37_30/6%),0_6px_20px_-10px_rgb(38_37_30/18%)]" : selected ? "overflow-visible" : "overflow-hidden",
        selected && "outline outline-2 outline-[#3b82f6]",
        !selected && over && shape.kind !== "frame" && "outline outline-1 outline-[#3b82f6]",
      )}
      style={{
        left: shape.x,
        top: shape.y,
        width: shape.w,
        height: shape.h,
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
        background: shape.kind === "group" ? undefined : shape.fill,
        color: shape.color,
        fontSize: shape.fontSize,
        fontWeight: shape.fontWeight,
        textAlign: shape.align,
        opacity: shape.opacity,
        borderRadius: shape.kind === "ellipse" ? "50%" : shape.kind === "group" ? undefined : shape.radius,
        borderColor: shape.kind === "group" ? undefined : shape.stroke,
        zIndex: selected ? 2 : 1,
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        // A locked shape is not edited, and a shape inside a group is not edited from the canvas (the group is the target).
        if (locked || !board || resolveTarget(board.shapes, shape.id, scopeOf(useSpace.getState().selectedIds, board.shapes)) !== shape.id) return;
        if (picture) fileRef.current?.click();
        else if (textLike) startTextEdit();
      }}
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
      onPointerDown={(event) => {
        if (editing) return;
        event.stopPropagation();
        if (!board) return;
        // A group is opaque: a hit anywhere inside it is the group, unless the selection is already inside.
        const target = resolveTarget(board.shapes, shape.id, scopeOf(useSpace.getState().selectedIds, board.shapes));
        if (isLocked(board.shapes, target)) return;
        if (event.shiftKey && !readOnly) {
          toggleSelect(target);
          return;
        }
        select([target]);
        const moving = board.shapes.find((item) => item.id === target);
        if (readOnly || !moving) return;
        const before = snapshot(board);
        const start = { x: event.clientX, y: event.clientY, sx: moving.x, sy: moving.y };
        trackGesture(before, (ev) => {
          // The screen move, in the moved shape's own parent space (it may sit in a rotated parent).
          const delta = worldDeltaToLocal(board.shapes, target, (ev.clientX - start.x) / scale, (ev.clientY - start.y) / scale);
          patch(target, { x: start.sx + delta.dx, y: start.sy + delta.dy });
        });
      }}
    >
      {container ? children.map((child) => <ShapeView key={child.id} zoom={zoom} shape={child} readOnly={readOnly} parentRotation={parentRotation + rotation} lockedAbove={locked} />) : null}
      {picture ? <div className="pointer-events-none absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${shape.image})` }} aria-hidden /> : null}
      {textLike && editing ? (
        <textarea
          autoFocus
          aria-label={`Edit ${(shape.text || "Text").split("\n")[0]}`}
          className="h-full w-full resize-none bg-transparent p-0 focus-visible:outline-none"
          value={shape.text}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => commit((draft) => withShape(draft, shape.id, { text: event.target.value }), { key: `text:${shape.id}` })}
          onBlur={finishTextEdit}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") event.currentTarget.blur();
          }}
        />
      ) : null}
      {textLike && !editing ? <div className="pointer-events-none whitespace-pre-wrap">{shape.text}</div> : null}
      {shape.kind === "draw" ? <div className="pointer-events-none">Drawing</div> : null}
      {selected && alone && !readOnly && !locked && !editing ? (
        <>
          {/* A group's size follows its contents, so it has no resize handles. */}
          {(shape.kind === "group" ? [] : corners).map((corner) => (
            <span
              key={corner}
              className={cn(
                "absolute z-10 size-3 rounded-[2px] border-2 border-[#3b82f6] bg-white",
                corner === "nw" && "-left-1.5 -top-1.5 cursor-nwse-resize",
                corner === "ne" && "-right-1.5 -top-1.5 cursor-nesw-resize",
                corner === "sw" && "-left-1.5 -bottom-1.5 cursor-nesw-resize",
                corner === "se" && "-right-1.5 -bottom-1.5 cursor-nwse-resize",
              )}
              aria-hidden
              onPointerDown={(event) => startResize(corner, event)}
            />
          ))}
          <span className="pointer-events-none absolute -top-6 left-1/2 z-10 h-[18px] w-0.5 -translate-x-1/2 bg-[#3b82f6]" aria-hidden />
          <span
            className="absolute -top-8 left-1/2 z-10 size-3.5 -translate-x-1/2 cursor-grab rounded-full border-2 border-[#3b82f6] bg-white active:cursor-grabbing"
            title="Drag to rotate. Hold Shift to snap to 15°."
            aria-hidden
            onPointerDown={startRotate}
          />
        </>
      ) : null}
    </div>
      {picture ? (
        <input
          ref={fileRef}
          className="sr-only"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          aria-label="Replace picture"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file || !board) return;
            const reader = new FileReader();
            reader.onload = () => commit((draft) => withShape(draft, shape.id, { image: String(reader.result) }));
            reader.readAsDataURL(file);
          }}
        />
      ) : null}
    </>
  );
}
