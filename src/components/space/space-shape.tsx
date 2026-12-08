"use client";

import { useRef, useState } from "react";
import { type Draft, normalizeDeg, rotationOf, selectLayout, selectionRoots, snapshot, useSpace, withShape } from "@/components/space-store";
import { MIN_H, MIN_W, STROKE_WIDTH, rotateVec } from "@/components/space/space-utils";
import { trackPointer } from "@/components/space/use-pointer-drag";
import { cn } from "@/lib/cn";
import type { Cite, Shape } from "@/lib/domain";
import { placeIsFixed, resolveTarget, scopeOf, snapMove, snapResize, snapTargets, worldDeltaToLocal } from "@/lib/space-geometry";
import { isLocked, strokeExtent } from "@/lib/space-ops";

const corners = ["nw", "ne", "sw", "se"] as const;
type Corner = (typeof corners)[number];

/** Corner position relative to the center, in half-sizes. */
const cornerSign: Record<Corner, { x: -1 | 1; y: -1 | 1 }> = {
  nw: { x: -1, y: -1 },
  ne: { x: 1, y: -1 },
  sw: { x: -1, y: 1 },
  se: { x: 1, y: 1 },
};

/** Snap distance in screen pixels. Divided by the zoom it is the distance in board pixels, so it always feels the same. */
const SNAP_PX = 4;

/**
 * A pointer gesture that changes the board live with `onMove`. The first move starts it (autosave waits),
 * pointer-up records one undo step from `before`, and pointer-cancel puts `before` back.
 * `onRelease` runs after a real pointer-up, once the step is recorded. The pointer handling (pointer capture on `capture.element`, lost releases, board switches) is `trackPointer`'s.
 * `onMove` also learns whether snapping is off: Cmd or Ctrl is read from the pointer, and from the keys too, so pressing or letting go
 * mid-drag runs `onMove` again at the last pointer position. Whatever ends the gesture clears the guides.
 */
function trackGesture(
  before: Draft,
  capture: { element: Element; pointerId: number },
  onMove: (event: PointerEvent, skipSnap: boolean) => void,
  onRelease?: (event: PointerEvent) => void,
) {
  let last: PointerEvent | null = null;
  let skip = false;
  const onKey = (event: KeyboardEvent) => {
    const next = event.metaKey || event.ctrlKey;
    if (next === skip) return;
    skip = next;
    if (last) onMove(last, skip);
  };
  const stop = () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keyup", onKey, true);
    useSpace.getState().setGuides([]);
  };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);
  trackPointer({
    onStart: () => useSpace.getState().beginGesture(),
    onMove: (event) => {
      last = event;
      skip = event.metaKey || event.ctrlKey;
      onMove(event, skip);
    },
    onEnd: ({ moved, released, event }) => {
      stop();
      if (moved) useSpace.getState().endGesture(before);
      if (released && event) onRelease?.(event);
    },
    onCancel: ({ moved }) => {
      stop();
      if (moved) useSpace.getState().abortGesture(before);
    },
    onLost: stop,
  }, capture);
}

/** The classes of a shape's box. `ShapeView` and `StaticShape` share them, so a preview looks like the board. */
function faceClass(shape: Shape, selected = false) {
  const bare = shape.kind === "group" || shape.kind === "draw";
  return cn(
    "absolute text-left",
    // A group is a transparent container: no border, fill or text of its own. A drawing is its polyline alone.
    !bare && "border",
    bare ? "overflow-visible" : shape.kind === "frame" ? "overflow-visible shadow-[0_1px_2px_rgb(38_37_30/6%),0_6px_20px_-10px_rgb(38_37_30/18%)]" : selected ? "overflow-visible" : "overflow-hidden",
  );
}

/** The place and look of a shape's box. */
function faceStyle(shape: Shape) {
  const rotation = rotationOf(shape);
  return {
    left: shape.x,
    top: shape.y,
    width: shape.w,
    height: shape.h,
    transform: rotation ? `rotate(${rotation}deg)` : undefined,
    background: shape.kind === "group" || shape.kind === "draw" ? undefined : shape.fill,
    color: shape.color,
    fontSize: shape.fontSize,
    fontWeight: shape.fontWeight,
    textAlign: shape.align,
    opacity: shape.opacity,
    borderRadius: shape.kind === "ellipse" ? "50%" : shape.kind === "group" ? undefined : shape.radius,
    borderColor: shape.kind === "group" ? undefined : shape.stroke,
    zIndex: 1,
  } satisfies React.CSSProperties;
}

const isTextLike = (shape: Shape) => shape.kind === "text" || shape.kind === "comment";
const isPicture = (shape: Shape) => Boolean(shape.image) && !shape.text;

/**
 * What is inside a shape's box: its children found in `shapes`, then its picture, text or stroke, and its source. No state.
 * Only a `live` face, the board's, makes the source a link: a thumbnail can sit inside a link of its own.
 */
export function ShapeFace({ shape, shapes, live = false }: { shape: Shape; shapes: readonly Shape[]; live?: boolean }) {
  const container = shape.kind === "frame" || shape.kind === "group";
  return (
    <>
      {container ? shapes.filter((item) => item.parentId === shape.id).map((child) => <StaticShape key={child.id} shape={child} shapes={shapes} />) : null}
      {isPicture(shape) ? <Picture shape={shape} /> : null}
      {isTextLike(shape) ? <div className="pointer-events-none whitespace-pre-wrap">{shape.text}</div> : null}
      {shape.kind === "draw" ? <Polyline shape={shape} /> : null}
      {shape.cite ? <CiteChip cite={shape.cite} live={live} /> : null}
    </>
  );
}

/** A shape as a picture of itself: its box and face, with no role, id or handlers. Hidden shapes are not drawn. */
export function StaticShape({ shape, shapes }: { shape: Shape; shapes: readonly Shape[] }) {
  if (shape.hidden) return null;
  return (
    <div className={faceClass(shape)} style={faceStyle(shape)}>
      <ShapeFace shape={shape} shapes={shapes} />
    </div>
  );
}

const CHIP = "flex h-6 min-w-0 max-w-full items-center rounded-md border border-(--cite-border) bg-cite px-1.5 text-12 font-medium leading-none tracking-normal text-cite-ink";

/** The library page a shape's words are linked to, at the shape's bottom left. It is drawn from the shape alone, so it outlives the document. */
function CiteChip({ cite, live }: { cite: Cite; live: boolean }) {
  const label = `${cite.title}, p. ${cite.page}`;
  const words = (
    <>
      <span className="truncate">{cite.title}</span>
      <span className="shrink-0 whitespace-pre">, p. {cite.page}</span>
    </>
  );
  return (
    <div className="pointer-events-none absolute inset-x-1 bottom-1 z-10 flex">
      {live ? (
        <a
          className={cn(CHIP, "pointer-events-auto hover:underline")}
          href={`/library/${encodeURIComponent(cite.docId)}#doc-page-${cite.page}`}
          target="_blank"
          rel="noopener"
          aria-label={label}
          title={label}
          data-cite-chip
          // The browser's own link drag would drop its address on the canvas, and the shape under it must not take the press.
          draggable={false}
          onPointerDown={(event) => {
            if (event.button === 0) event.stopPropagation();
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {words}
        </a>
      ) : (
        <span className={CHIP} data-cite-chip>
          {words}
        </span>
      )}
    </div>
  );
}

function Picture({ shape }: { shape: Shape }) {
  return <div className="pointer-events-none absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${shape.image})` }} aria-hidden />;
}

/** `ShapeView` draws its children itself, because they are interactive, so it gives its face no list to find them in. */
const NO_SHAPES: readonly Shape[] = [];

export function ShapeView({ shape, readOnly, zoom, parentRotation = 0, lockedAbove = false }: { shape: Shape; readOnly: boolean; zoom: number; parentRotation?: number; lockedAbove?: boolean }) {
  const select = useSpace((state) => state.select);
  const toggleSelect = useSpace((state) => state.toggleSelect);
  const patch = useSpace((state) => state.patch);
  const patchMany = useSpace((state) => state.patchMany);
  const commit = useSpace((state) => state.commit);
  const closeEdit = useSpace((state) => state.closeEdit);
  const board = useSpace((state) => state.board);
  const layout = useSpace(selectLayout);
  const selected = useSpace((state) => state.selectedIds.includes(shape.id));
  // Handles show for a lone selection only: moving or resizing several at once is not built yet.
  const alone = useSpace((state) => state.selectedIds.length === 1);
  const children = board?.shapes.filter((item) => item.parentId === shape.id) ?? [];
  const textLike = isTextLike(shape);
  const picture = isPicture(shape);
  const [editingState, setEditing] = useState(false);
  // Deselecting ends a text edit. Derived at render so no effect has to sync it.
  const editing = editingState && selected;
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const scale = zoom || 1;
  const rotation = rotationOf(shape);
  /** A locked shape, or one inside a locked parent, ignores the pointer. */
  const locked = lockedAbove || shape.locked === true;
  /** Frames and groups hold other shapes, so they are groups, not buttons (axe nested-interactive). */
  const container = shape.kind === "frame" || shape.kind === "group";
  /** A cited shape holds a link, so it is a group too. */
  const holds = container || Boolean(shape.cite);
  /** In Slides a slide's place is its order, so it has no drag, resize or turn handles. Freeform asks nothing, which keeps a big board cheap. */
  const placeEditable = layout === "free" || !placeIsFixed(board?.shapes ?? [], layout, shape.id);
  /** A drawing is its polyline alone: no border, fill or text. */
  const drawing = shape.kind === "draw";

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

  function startResize(corner: Corner, event: React.PointerEvent<HTMLSpanElement>) {
    event.stopPropagation();
    if (!board || !placeEditable) return;
    const before = snapshot(board);
    const start = { x: event.clientX, y: event.clientY, sx: shape.x, sy: shape.y, w: shape.w, h: shape.h };
    const sign = cornerSign[corner];
    // The opposite corner stays put, in parent space, while the dragged one follows the pointer.
    const anchor = rotateVec((-sign.x * start.w) / 2, (-sign.y * start.h) / 2, rotation);
    const anchorX = start.sx + start.w / 2 + anchor.x;
    const anchorY = start.sy + start.h / 2 + anchor.y;
    // Only Freeform snaps, and only a box that is straight: a rotated shape, or one in a rotated parent, has no edge to line up.
    const snap = layout !== "free" || rotation !== 0 ? null : snapTargets(board.shapes, [shape.id]);
    const world = snap ? { x: snap.moving.x - start.sx, y: snap.moving.y - start.sy } : { x: 0, y: 0 };
    const edges = { left: sign.x < 0, right: sign.x > 0, top: sign.y < 0, bottom: sign.y > 0 };
    trackGesture(before, { element: event.currentTarget, pointerId: event.pointerId }, (ev, skipSnap) => {
      const parent = toParent(ev.clientX - start.x, ev.clientY - start.y);
      const local = rotateVec(parent.x, parent.y, -rotation);
      const w = Math.max(MIN_W, start.w + sign.x * local.x);
      const h = Math.max(MIN_H, start.h + sign.y * local.y);
      const offset = rotateVec((-sign.x * w) / 2, (-sign.y * h) / 2, rotation);
      const next = { x: anchorX - offset.x - w / 2, y: anchorY - offset.y - h / 2, w, h };
      if (snap && !skipSnap) {
        const hit = snapResize({ ...next, x: next.x + world.x, y: next.y + world.y }, edges, snap.others, SNAP_PX / scale);
        // A snap never takes the box below its smallest size.
        if (hit.rect.w >= MIN_W && hit.rect.h >= MIN_H) {
          useSpace.getState().setGuides(hit.guides);
          patch(shape.id, { x: hit.rect.x - world.x, y: hit.rect.y - world.y, w: hit.rect.w, h: hit.rect.h });
          return;
        }
      }
      useSpace.getState().setGuides([]);
      patch(shape.id, next);
    });
  }

  function startRotate(event: React.PointerEvent<HTMLSpanElement>) {
    event.stopPropagation();
    const host = event.currentTarget.parentElement;
    if (!board || !host || !placeEditable) return;
    const before = snapshot(board);
    const rect = host.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angleAt = (x: number, y: number) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
    const startAngle = angleAt(event.clientX, event.clientY);
    trackGesture(before, { element: event.currentTarget, pointerId: event.pointerId }, (ev) => {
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
      ref={boxRef}
      role={editing || holds ? "group" : "button"}
      tabIndex={editing ? -1 : 0}
      // The name carries the full visible text so it matches what is on screen (axe label-content-name-mismatch).
      aria-label={picture ? "Picture" : drawing ? "Drawing" : (shape.text || (shape.kind === "frame" ? "Frame" : shape.kind)).replace(/\s+/g, " ").trim()}
      aria-pressed={editing || holds ? undefined : selected}
      data-shape-id={shape.id}
      data-selected={selected ? "true" : undefined}
      className={cn(
        faceClass(shape, selected),
        selected && "outline outline-2 outline-[#3b82f6]",
        !selected && over && shape.kind !== "frame" && "outline outline-1 outline-[#3b82f6]",
      )}
      style={{ ...faceStyle(shape), zIndex: selected ? 2 : 1 }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        // A phone is view-only. A locked shape is not edited, and a shape inside a group is not edited from the canvas (the group is the target).
        if (readOnly || locked || !board || resolveTarget(board.shapes, shape.id, scopeOf(useSpace.getState().selectedIds, board.shapes)) !== shape.id) return;
        if (picture) fileRef.current?.click();
        else if (textLike) startTextEdit();
      }}
      onKeyDown={(event) => {
        // Keys from a shape inside this one (a child, or its text box) are theirs. Only Enter on the shape itself acts here.
        if (event.target !== event.currentTarget || editing || event.key !== "Enter" || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        if (!board) return;
        // The same target a click would hit: a group is opaque, and a locked shape is left alone (Layers can still select it).
        const { selectedIds } = useSpace.getState();
        const target = resolveTarget(board.shapes, shape.id, scopeOf(selectedIds, board.shapes));
        if (isLocked(board.shapes, target)) return;
        if (event.shiftKey && !readOnly) toggleSelect(target);
        // Enter on the one selected text shape edits it, like a double-click.
        else if (!readOnly && target === shape.id && textLike && selectedIds.length === 1 && selectedIds[0] === shape.id) startTextEdit();
        else select([target]);
      }}
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
      onPointerDown={(event) => {
        if (editing) return;
        // The right button opens the menu (the canvas handles it); only the primary button selects and drags.
        if (event.button === 2) return;
        event.stopPropagation();
        if (!board) return;
        // A group is opaque: a hit anywhere inside it is the group, unless the selection is already inside.
        const { selectedIds } = useSpace.getState();
        const target = resolveTarget(board.shapes, shape.id, scopeOf(selectedIds, board.shapes));
        if (isLocked(board.shapes, target)) return;
        if (event.shiftKey && !readOnly) {
          toggleSelect(target);
          return;
        }
        if (readOnly) {
          select([target]);
          return;
        }
        // Pressing one of several selected shapes drags them all; any other shape is selected first and drags alone.
        const inSelection = selectedIds.includes(target);
        if (!inSelection) select([target]);
        // Each selected object moves once, the locked ones stay, and every one moves in its own parent's space (it may be rotated).
        const movers = selectionRoots(board.shapes, inSelection ? selectedIds : [target])
          .filter((id) => !isLocked(board.shapes, id) && (layout === "free" || !placeIsFixed(board.shapes, layout, id)))
          .flatMap((id) => {
            const found = board.shapes.find((item) => item.id === id);
            return found ? [{ id, x: found.x, y: found.y }] : [];
          });
        // A slide in Slides is selected by a press but does not move: there is nothing to drag.
        if (!movers.length) return;
        const before = snapshot(board);
        const origin = { x: event.clientX, y: event.clientY };
        // Only Freeform snaps. The selection snaps as one box, and the snapped delta is what every mover gets.
        const snap = layout !== "free" ? null : snapTargets(board.shapes, movers.map((mover) => mover.id));
        trackGesture(
          before,
          { element: event.currentTarget, pointerId: event.pointerId },
          (ev, skipSnap) => {
            let dx = (ev.clientX - origin.x) / scale;
            let dy = (ev.clientY - origin.y) / scale;
            if (snap && !skipSnap) {
              const hit = snapMove({ ...snap.moving, x: snap.moving.x + dx, y: snap.moving.y + dy }, snap.others, SNAP_PX / scale);
              dx += hit.dx;
              dy += hit.dy;
              useSpace.getState().setGuides(hit.guides);
            } else useSpace.getState().setGuides([]);
            patchMany(
              new Map(
                movers.map((mover) => {
                  const delta = worldDeltaToLocal(board.shapes, mover.id, dx, dy);
                  return [mover.id, { x: mover.x + delta.dx, y: mover.y + delta.dy }];
                }),
              ),
            );
          },
          // A click that did not drag one of several selected shapes narrows the selection to it.
          (up) => {
            if (inSelection && selectedIds.length > 1 && Math.hypot(up.clientX - origin.x, up.clientY - origin.y) < 4) select([target]);
          },
        );
      }}
    >
      {container ? children.map((child) => <ShapeView key={child.id} zoom={zoom} shape={child} readOnly={readOnly} parentRotation={parentRotation + rotation} lockedAbove={locked} />) : null}
      {textLike && editing ? (
        <>
          {picture ? <Picture shape={shape} /> : null}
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
              // The shape gets focus back, so a keyboard user is not left on the page.
              if (event.key === "Escape") boxRef.current?.focus({ preventScroll: true });
            }}
          />
        </>
      ) : (
        <ShapeFace shape={shape} shapes={NO_SHAPES} live />
      )}
      {selected && alone && !readOnly && !locked && !editing && placeEditable ? (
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

/** A drawing's stroke. Its points are relative to the shape's box, and the polyline scales with the box when the shape is resized. */
function Polyline({ shape }: { shape: Shape }) {
  const points = shape.points ?? [];
  const extent = strokeExtent(points, STROKE_WIDTH);
  return (
    <svg className="pointer-events-none absolute left-0 top-0 size-full overflow-visible" viewBox={`0 0 ${extent.w} ${extent.h}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline
        points={points.map((p) => `${p.x},${p.y}`).join(" ")}
        fill="none"
        strokeWidth={STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
        // A style, not an attribute, so the ink token (a CSS variable) resolves.
        style={{ stroke: shape.stroke }}
      />
    </svg>
  );
}
