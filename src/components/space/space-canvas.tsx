"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/providers";
import { useSpace } from "@/components/space-store";
import { focusToReturn } from "@/components/space/space-commands";
import { SpaceContextMenu } from "@/components/space/space-context-menu";
import { SpaceGuides } from "@/components/space/space-guides";
import { ShapeView } from "@/components/space/space-shape";
import { CanvasToolbar, ZoomControls } from "@/components/space/space-toolbar";
import { DRAW_FREEFORM_NOTE, FREEFORM_ONLY_NOTE, MAX_STROKE_POINTS, STROKE_STEP, STROKE_WIDTH, creationKind, newShape } from "@/components/space/space-utils";
import { usePointerDrag } from "@/components/space/use-pointer-drag";
import { cn } from "@/lib/cn";
import { displayLayout, marqueeHits, resolveTarget, scopeOf } from "@/lib/space-geometry";
import { isLocked, simplifyStroke, strokeToShape } from "@/lib/space-ops";

/** A press that travels less than this many screen pixels is a click, not a drag. */
const DRAG_SLOP = 4;

export function SpaceCanvas({ phone, hidden, onGenerate, onRevise }: { phone: boolean; hidden: boolean; onGenerate: () => void; onRevise: () => void }) {
  const board = useSpace((state) => state.board)!;
  const tool = useSpace((state) => state.tool);
  const setTool = useSpace((state) => state.setTool);
  const addShape = useSpace((state) => state.addShape);
  const cam = useSpace((state) => state.camera);
  const setCamera = useSpace((state) => state.setCamera);
  const select = useSpace((state) => state.select);
  const spaceHeld = useSpace((state) => state.spaceHeld);
  const stageRef = useRef<HTMLElement>(null);
  const drag = usePointerDrag();
  const toast = useToast();
  /** The Freeform note is said once per canvas, on the first empty drag in Slides. */
  const toldFreeform = useRef(false);
  const toldDraw = useRef(false);
  /** The stroke being drawn, in board coordinates, while the Draw tool drags. */
  const [stroke, setStroke] = useState<{ x: number; y: number }[] | null>(null);
  /** The marquee in stage pixels while one is being dragged. */
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  // Fit the board's content into view once, on the first real layout.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let fitted = false;
    // The camera lives in the store, so a new board starts from the default again before it is fitted.
    setCamera({ x: 48, y: 48, z: 1 });
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0) useSpace.getState().setViewport({ w: width, h: height });
      if (fitted || width === 0) return;
      fitted = true;
      const current = useSpace.getState().board;
      if (!current) return;
      const shapes = current.mode === "slides" ? current.shapes.filter((shape) => shape.kind === "frame").slice(0, 1).map(() => ({ x: 40, y: 40, w: 640, h: 360 })) : current.shapes;
      if (!shapes.length) return;
      const minX = Math.min(...shapes.map((shape) => shape.x));
      const minY = Math.min(...shapes.map((shape) => shape.y));
      const maxX = Math.max(...shapes.map((shape) => shape.x + shape.w));
      const maxY = Math.max(...shapes.map((shape) => shape.y + shape.h));
      const z = Math.min(1, Math.max(0.4, Math.min((width - 96) / (maxX - minX), (height - 180) / (maxY - minY))));
      setCamera({ x: (width - (maxX - minX) * z) / 2 - minX * z, y: Math.max(56, (height - 80 - (maxY - minY) * z) / 2) - minY * z, z });
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [setCamera]);

  // Wheel pans; ctrl+wheel (and trackpad pinch) zooms about the pointer.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      // The view moves under an open menu, so the menu would point at the wrong place: it closes.
      useSpace.getState().closeContextMenu();
      const { camera, zoomBy, setCamera: pan } = useSpace.getState();
      if (event.ctrlKey) {
        const rect = stage!.getBoundingClientRect();
        zoomBy(Math.exp(-event.deltaY * 0.01), { x: event.clientX - rect.left, y: event.clientY - rect.top });
      } else pan({ ...camera, x: camera.x - event.deltaX, y: camera.y - event.deltaY });
    }
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, []);

  function toBoard(event: { clientX: number; clientY: number; currentTarget: Element }) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left - cam.x) / cam.z, y: (event.clientY - rect.top - cam.y) / cam.z };
  }

  /** Moves the camera with the pointer. `onTap` runs for a press that did not travel; `onTravel` once, when it first does. */
  function startPan(event: React.PointerEvent<HTMLDivElement>, opts: { onTap?: () => void; onTravel?: () => void } = {}) {
    const origin = { x: event.clientX, y: event.clientY };
    const first = useSpace.getState().camera;
    let travelled = false;
    drag(
      {
        onMove: (ev) => {
          if (!travelled) {
            if (Math.hypot(ev.clientX - origin.x, ev.clientY - origin.y) < DRAG_SLOP) return;
            travelled = true;
            opts.onTravel?.();
          }
          setCamera({ ...useSpace.getState().camera, x: first.x + ev.clientX - origin.x, y: first.y + ev.clientY - origin.y });
        },
        onEnd: ({ released }) => {
          if (released && !travelled) opts.onTap?.();
        },
      },
      { element: event.currentTarget, pointerId: event.pointerId },
    );
  }

  /** Drag on empty canvas: a rectangle that selects what it touches at the selection's scope. Shift keeps the current selection. A click clears it. */
  function startMarquee(event: React.PointerEvent<HTMLDivElement>) {
    const start = useSpace.getState();
    const scope = scopeOf(start.selectedIds, start.board?.shapes ?? []);
    const before = start.selectedIds;
    const base = event.shiftKey ? before : [];
    const stage = event.currentTarget.getBoundingClientRect();
    const origin = { x: event.clientX, y: event.clientY };
    let active = false;
    drag(
      {
        onMove: (ev) => {
          if (!active) {
            if (Math.hypot(ev.clientX - origin.x, ev.clientY - origin.y) < DRAG_SLOP) return;
            active = true;
          }
          const { camera, board: current } = useSpace.getState();
          const world = (x: number, y: number) => ({ x: (x - stage.left - camera.x) / camera.z, y: (y - stage.top - camera.y) / camera.z });
          const a = world(origin.x, origin.y);
          const b = world(ev.clientX, ev.clientY);
          const hits = marqueeHits({ x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, current?.shapes ?? [], scope);
          select([...base, ...hits.filter((id) => !base.includes(id))]);
          setMarquee({ x: Math.min(origin.x, ev.clientX) - stage.left, y: Math.min(origin.y, ev.clientY) - stage.top, w: Math.abs(ev.clientX - origin.x), h: Math.abs(ev.clientY - origin.y) });
        },
        onEnd: ({ released }) => {
          setMarquee(null);
          if (!active && released && !event.shiftKey) select([]);
        },
        onCancel: () => {
          setMarquee(null);
          if (active) select(before);
        },
        onLost: () => setMarquee(null),
      },
      { element: event.currentTarget, pointerId: event.pointerId },
    );
  }

  /**
   * The Draw tool: records the pointer in board space (the camera at each move), one point per STROKE_STEP screen pixels, up to
   * MAX_STROKE_POINTS. Release makes one drawing and hands the tool back to Move. Esc, a lost pointer or another board drops it.
   * A press that never travels DRAG_SLOP makes nothing.
   */
  function startStroke(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const world = (x: number, y: number) => {
      const { camera } = useSpace.getState();
      return { x: (x - rect.left - camera.x) / camera.z, y: (y - rect.top - camera.y) / camera.z };
    };
    const origin = { x: event.clientX, y: event.clientY };
    let last = origin;
    let travelled = false;
    const points = [world(origin.x, origin.y)];
    const onKey = (key: KeyboardEvent) => {
      if (key.key === "Escape") cancel();
    };
    const clear = () => {
      window.removeEventListener("keydown", onKey, true);
      setStroke(null);
    };
    const cancel = drag(
      {
        onMove: (ev) => {
          if (Math.hypot(ev.clientX - origin.x, ev.clientY - origin.y) >= DRAG_SLOP) travelled = true;
          if (Math.hypot(ev.clientX - last.x, ev.clientY - last.y) < STROKE_STEP || points.length >= MAX_STROKE_POINTS) return;
          last = { x: ev.clientX, y: ev.clientY };
          points.push(world(ev.clientX, ev.clientY));
          if (travelled) setStroke([...points]);
        },
        onEnd: ({ event: up }) => {
          clear();
          if (!travelled) return;
          // The last bit of the stroke can fall inside the step, so the release point closes it.
          const end = up ? world(up.clientX, up.clientY) : null;
          const tail = points[points.length - 1];
          if (end && tail && (end.x !== tail.x || end.y !== tail.y)) {
            if (points.length < MAX_STROKE_POINTS) points.push(end);
            else points[points.length - 1] = end;
          }
          const { camera } = useSpace.getState();
          const box = strokeToShape(simplifyStroke(points, 0.5 / camera.z), STROKE_WIDTH);
          addShape({ ...newShape("draw", box.x, box.y), w: box.w, h: box.h, points: box.points });
          setTool("select");
        },
        onCancel: clear,
        onLost: clear,
      },
      { element: event.currentTarget, pointerId: event.pointerId },
    );
    window.addEventListener("keydown", onKey, true);
  }

  const visible = displayLayout(board.shapes, board.mode).filter((shape) => !shape.parentId);
  const panning = tool === "hand" || spaceHeld;

  return (
    <section ref={stageRef} tabIndex={-1} className={cn("relative min-h-[480px] overflow-hidden bg-root focus:outline-none", hidden && "hidden")} aria-label="Canvas" data-tool={tool}>
      <div
        className={cn("dots absolute inset-0 select-none", panning && "cursor-grab")}
        // Middle button, the hand tool and Space-hold pan from anywhere, over a shape too, so this runs before the shape sees the press.
        onPointerDownCapture={(event) => {
          if (phone) return;
          const now = useSpace.getState();
          if (event.button !== 1 && !(event.button === 0 && (now.tool === "hand" || now.spaceHeld))) {
            // Draw draws from anywhere, over a shape too. Slides only shows frames, so there the drag pans and says why once.
            if (event.button !== 0 || now.tool !== "draw") return;
            event.preventDefault();
            event.stopPropagation();
            if (board.mode !== "slides") {
              startStroke(event);
              return;
            }
            startPan(event, {
              onTravel: () => {
                if (toldDraw.current) return;
                toldDraw.current = true;
                toast.push(DRAW_FREEFORM_NOTE);
              },
            });
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          startPan(event);
        }}
        // The browser's middle-click autoscroll starts on mousedown.
        onMouseDown={(event) => {
          if (event.button === 1) event.preventDefault();
        }}
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (phone || event.button !== 0) return;
          // Draw and the hand tool start from the capture handler above.
          if (tool === "draw" || tool === "hand") return;
          if (tool !== "select") {
            const at = toBoard(event);
            addShape(newShape(creationKind(tool) ?? "frame", at.x, at.y));
            setTool("select");
            return;
          }
          if (board.mode === "slides") {
            // Slides has no marquee: the drag pans, and says why once.
            startPan(event, {
              // Shift keeps the selection, like the Freeform marquee.
              onTap: () => {
                if (!event.shiftKey) select([]);
              },
              onTravel: () => {
                if (toldFreeform.current) return;
                toldFreeform.current = true;
                toast.push(FREEFORM_ONLY_NOTE);
              },
            });
            return;
          }
          startMarquee(event);
        }}
        // Right-click: an unselected shape is selected first, like Figma; a shape that is locked, and the empty canvas, get the short menu.
        onContextMenu={(event) => {
          if (phone) return;
          event.preventDefault();
          const { board: current, selectedIds, select, openContextMenu } = useSpace.getState();
          if (!current) return;
          const hit = event.target instanceof Element ? event.target.closest("[data-shape-id]")?.getAttribute("data-shape-id") : null;
          let onShape = false;
          if (hit) {
            const target = resolveTarget(current.shapes, hit, scopeOf(selectedIds, current.shapes));
            if (selectedIds.includes(target)) onShape = true;
            else if (!isLocked(current.shapes, target)) {
              select([target]);
              onShape = true;
            }
          }
          openContextMenu({ x: event.clientX, y: event.clientY, from: focusToReturn(), onShape });
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (phone) return;
          const at = toBoard(event);
          addShape(newShape("frame", at.x, at.y, event.dataTransfer.getData("text/plain") || "Source"));
        }}
      >
        <div style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`, transformOrigin: "0 0" }}>
          {visible.map((shape) => (
            <ShapeView key={shape.id} zoom={cam.z} shape={shape} readOnly={phone} />
          ))}
          {stroke ? (
            <svg className="pointer-events-none absolute left-0 top-0 z-10 overflow-visible text-ink" width={1} height={1} aria-hidden="true" data-stroke-preview>
              <polyline points={stroke.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : null}
        </div>
      </div>
      {marquee ? <div className="pointer-events-none absolute border border-ink bg-ink/5" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} data-marquee aria-hidden="true" /> : null}
      <SpaceGuides />
      <ZoomControls phone={phone} />
      <CanvasToolbar phone={phone} onGenerate={onGenerate} />
      <SpaceContextMenu onRevise={onRevise} />
    </section>
  );
}
