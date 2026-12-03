"use client";

import { useEffect, useRef, useState } from "react";
import { useSpace } from "@/components/space-store";
import { ShapeView } from "@/components/space/space-shape";
import { CanvasToolbar, ZoomControls } from "@/components/space/space-toolbar";
import { type Camera, clampZoom, newShape, zoomAround } from "@/components/space/space-utils";
import { cn } from "@/lib/cn";

export function SpaceCanvas({ phone, hidden }: { phone: boolean; hidden: boolean }) {
  const board = useSpace((state) => state.board)!;
  const tool = useSpace((state) => state.tool);
  const setTool = useSpace((state) => state.setTool);
  const addShape = useSpace((state) => state.addShape);
  const [cam, setCam] = useState<Camera>({ x: 48, y: 48, z: 1 });
  const stageRef = useRef<HTMLElement>(null);
  const camRef = useRef(cam);
  useEffect(() => {
    camRef.current = cam;
  }, [cam]);

  // Fit the board's content into view once, on the first real layout.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let fitted = false;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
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
      setCam({ x: (width - (maxX - minX) * z) / 2 - minX * z, y: Math.max(56, (height - 80 - (maxY - minY) * z) / 2) - minY * z, z });
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // Wheel pans; ctrl+wheel (and trackpad pinch) zooms about the pointer.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const current = camRef.current;
      const next = event.ctrlKey
        ? (() => {
            const rect = stage!.getBoundingClientRect();
            return zoomAround(current, event.clientX - rect.left, event.clientY - rect.top, clampZoom(current.z * Math.exp(-event.deltaY * 0.01)));
          })()
        : { ...current, x: current.x - event.deltaX, y: current.y - event.deltaY };
      camRef.current = next;
      setCam(next);
    }
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, []);

  function zoomBy(delta: number) {
    const rect = stageRef.current?.getBoundingClientRect();
    const current = camRef.current;
    const z = clampZoom(Math.round((current.z + delta) * 10) / 10);
    const next = rect ? zoomAround(current, rect.width / 2, rect.height / 2, z) : { ...current, z };
    camRef.current = next;
    setCam(next);
  }

  function toBoard(event: { clientX: number; clientY: number; currentTarget: Element }) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left - cam.x) / cam.z, y: (event.clientY - rect.top - cam.y) / cam.z };
  }

  const visible = board.mode === "slides" ? board.shapes.filter((shape) => shape.kind === "frame" && !shape.parentId) : board.shapes.filter((shape) => !shape.parentId);

  return (
    <section ref={stageRef} className={cn("relative min-h-[480px] overflow-hidden bg-root", hidden && "hidden")} aria-label="Canvas">
      <div
        className="dots absolute inset-0"
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (phone) return;
          if (tool !== "select" && tool !== "draw") {
            const at = toBoard(event);
            addShape(newShape(tool === "rect" ? "rect" : tool === "text" ? "text" : tool === "comment" ? "comment" : "frame", at.x, at.y));
            setTool("select");
            return;
          }
          const start = { x: event.clientX, y: event.clientY, cx: cam.x, cy: cam.y };
          function move(ev: PointerEvent) {
            setCam((current) => ({ ...current, x: start.cx + ev.clientX - start.x, y: start.cy + ev.clientY - start.y }));
          }
          function up() {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
          }
          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", up);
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
          {visible.map((shape, index) => (
            <ShapeView key={shape.id} zoom={cam.z} shape={board.mode === "slides" ? { ...shape, x: 40 + index * 700, y: 40, w: 640, h: 360 } : shape} readOnly={phone} />
          ))}
        </div>
      </div>
      <ZoomControls zoom={cam.z} onZoomBy={zoomBy} />
      <CanvasToolbar />
    </section>
  );
}
