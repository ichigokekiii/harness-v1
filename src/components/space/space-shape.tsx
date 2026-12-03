"use client";

import { useRef, useState } from "react";
import { normalizeDeg, rotationOf, snapshot, useSpace } from "@/components/space-store";
import { MIN_H, MIN_W, rotateVec } from "@/components/space/space-utils";
import { cn } from "@/lib/cn";
import type { Shape } from "@/lib/domain";

const corners = ["nw", "ne", "sw", "se"] as const;
type Corner = (typeof corners)[number];

/** Corner position relative to the center, in half-sizes. */
const cornerSign: Record<Corner, { x: -1 | 1; y: -1 | 1 }> = {
  nw: { x: -1, y: -1 },
  ne: { x: 1, y: -1 },
  sw: { x: -1, y: 1 },
  se: { x: 1, y: 1 },
};

export function ShapeView({ shape, readOnly, zoom, parentRotation = 0 }: { shape: Shape; readOnly: boolean; zoom: number; parentRotation?: number }) {
  const select = useSpace((state) => state.select);
  const toggleSelect = useSpace((state) => state.toggleSelect);
  const patch = useSpace((state) => state.patch);
  const remember = useSpace((state) => state.remember);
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
  const beforeEdit = useRef<ReturnType<typeof snapshot> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const scale = zoom || 1;
  const rotation = rotationOf(shape);

  /** Screen-pixel pointer delta to the parent's (unrotated, unscaled) coordinate space. */
  function toParent(dx: number, dy: number) {
    return rotateVec(dx / scale, dy / scale, -parentRotation);
  }

  function startTextEdit() {
    if (shape.kind === "draw") return;
    if (board) beforeEdit.current = snapshot(board);
    setEditing(true);
  }

  function finishTextEdit(next: string) {
    setEditing(false);
    const before = beforeEdit.current;
    beforeEdit.current = null;
    const prior = before?.shapes.find((item) => item.id === shape.id);
    if (before && prior && prior.text !== next) remember(before);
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
    function move(ev: PointerEvent) {
      const parent = toParent(ev.clientX - start.x, ev.clientY - start.y);
      const local = rotateVec(parent.x, parent.y, -rotation);
      const w = Math.max(MIN_W, start.w + sign.x * local.x);
      const h = Math.max(MIN_H, start.h + sign.y * local.y);
      const offset = rotateVec((-sign.x * w) / 2, (-sign.y * h) / 2, rotation);
      patch(shape.id, { x: anchorX - offset.x - w / 2, y: anchorY - offset.y - h / 2, w, h });
    }
    function up() {
      remember(before);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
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
    let moved = false;
    function move(ev: PointerEvent) {
      moved = true;
      let next = rotation + angleAt(ev.clientX, ev.clientY) - startAngle;
      if (ev.shiftKey) next = Math.round(next / 15) * 15;
      patch(shape.id, { rotation: normalizeDeg(next) });
    }
    function up() {
      if (moved) remember(before);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <>
    <div
      // A frame holds other shapes, so it is a group, not a button (axe nested-interactive).
      role={editing || shape.kind === "frame" ? "group" : "button"}
      tabIndex={editing ? -1 : 0}
      // The name carries the full visible text so it matches what is on screen (axe label-content-name-mismatch).
      aria-label={picture ? "Picture" : (shape.text || (shape.kind === "frame" ? "Frame" : shape.kind)).replace(/\s+/g, " ").trim()}
      aria-pressed={editing || shape.kind === "frame" ? undefined : selected}
      data-shape-id={shape.id}
      data-selected={selected ? "true" : undefined}
      className={cn(
        "absolute border text-left",
        shape.kind === "frame" ? "overflow-visible shadow-[0_1px_2px_rgb(38_37_30/6%),0_6px_20px_-10px_rgb(38_37_30/18%)]" : selected ? "overflow-visible" : "overflow-hidden",
        selected && "outline outline-2 outline-[#3b82f6]",
        !selected && over && shape.kind !== "frame" && "outline outline-1 outline-[#3b82f6]",
      )}
      style={{
        left: shape.x,
        top: shape.y,
        width: shape.w,
        height: shape.h,
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
        background: shape.fill,
        color: shape.color,
        fontSize: shape.fontSize,
        fontWeight: shape.fontWeight,
        textAlign: shape.align,
        opacity: shape.opacity,
        borderRadius: shape.radius,
        borderColor: shape.stroke,
        zIndex: selected ? 2 : 1,
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        if (picture) fileRef.current?.click();
        else if (textLike) startTextEdit();
      }}
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
      onPointerDown={(event) => {
        if (editing) return;
        event.stopPropagation();
        if (event.shiftKey && !readOnly) {
          toggleSelect(shape.id);
          return;
        }
        select([shape.id]);
        if (readOnly || !board) return;
        const before = snapshot(board);
        const start = { x: event.clientX, y: event.clientY, sx: shape.x, sy: shape.y };
        let moved = false;
        function move(ev: PointerEvent) {
          moved = true;
          const delta = toParent(ev.clientX - start.x, ev.clientY - start.y);
          patch(shape.id, { x: start.sx + delta.x, y: start.sy + delta.y });
        }
        function up() {
          if (moved) remember(before);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        }
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
    >
      {shape.kind === "frame" ? children.map((child) => <ShapeView key={child.id} zoom={zoom} shape={child} readOnly={readOnly} parentRotation={parentRotation + rotation} />) : null}
      {picture ? <div className="pointer-events-none absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${shape.image})` }} aria-hidden /> : null}
      {textLike && editing ? (
        <textarea
          autoFocus
          aria-label={`Edit ${(shape.text || "Text").split("\n")[0]}`}
          className="h-full w-full resize-none bg-transparent p-0 focus-visible:outline-none"
          value={shape.text}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => patch(shape.id, { text: event.target.value })}
          onBlur={(event) => finishTextEdit(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") event.currentTarget.blur();
          }}
        />
      ) : null}
      {textLike && !editing ? <div className="pointer-events-none whitespace-pre-wrap">{shape.text}</div> : null}
      {shape.kind === "draw" ? <div className="pointer-events-none">Drawing</div> : null}
      {selected && alone && !readOnly && !editing ? (
        <>
          {corners.map((corner) => (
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
            const before = snapshot(board);
            const reader = new FileReader();
            reader.onload = () => {
              patch(shape.id, { image: String(reader.result) });
              remember(before);
            };
            reader.readAsDataURL(file);
          }}
        />
      ) : null}
    </>
  );
}
