"use client";

import { ArrowClockwise, ArrowCounterClockwise } from "@phosphor-icons/react";
import { useSpace } from "@/components/space-store";
import { ToolIcon } from "@/components/space/tool-icon";
import { tools, ZOOM_STEP } from "@/components/space/space-utils";
import { cn } from "@/lib/cn";

export function CanvasToolbar() {
  const tool = useSpace((state) => state.tool);
  const setTool = useSpace((state) => state.setTool);
  const undo = useSpace((state) => state.undo);
  const redo = useSpace((state) => state.redo);
  return (
    <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-xl bg-elevated p-1 shadow-pop" role="toolbar" aria-label="Canvas tools">
      {tools.map((item) => (
        <button
          key={item.id}
          className={cn("inline-flex size-9 items-center justify-center rounded-lg transition-colors", tool === item.id ? "bg-primary text-primary-ink" : "text-secondary hover:bg-soft hover:text-ink")}
          type="button"
          aria-label={item.label}
          title={item.label}
          aria-pressed={tool === item.id}
          onClick={() => setTool(item.id)}
        >
          <ToolIcon tool={item.id} />
        </button>
      ))}
      <span className="mx-1 h-5 w-px bg-line" aria-hidden />
      <button className="inline-flex size-9 items-center justify-center rounded-lg text-secondary hover:bg-soft hover:text-ink" type="button" aria-label="Undo" title="Undo  ⌘Z or Ctrl+Z" onClick={undo}>
        <ArrowCounterClockwise size={18} />
      </button>
      <button className="inline-flex size-9 items-center justify-center rounded-lg text-secondary hover:bg-soft hover:text-ink" type="button" aria-label="Redo" title="Redo  ⇧⌘Z or Ctrl+Y" onClick={redo}>
        <ArrowClockwise size={18} />
      </button>
    </div>
  );
}

export function ZoomControls() {
  const zoom = useSpace((state) => state.camera.z);
  const zoomBy = useSpace((state) => state.zoomBy);
  const zoomTo = useSpace((state) => state.zoomTo);
  return (
    <div className="absolute bottom-5 right-4 flex items-center gap-0.5 rounded-lg bg-elevated p-0.5 shadow-pop">
      <button className="inline-flex size-7 items-center justify-center rounded-md text-secondary hover:bg-soft hover:text-ink" type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>
        −
      </button>
      <button className="h-7 rounded-md px-1.5 text-11 tabular-nums text-muted hover:bg-soft hover:text-ink" type="button" aria-label={`Reset zoom from ${Math.round(zoom * 100)}%`} onClick={() => zoomTo(100)}>
        {Math.round(zoom * 100)}%
      </button>
      <button className="inline-flex size-7 items-center justify-center rounded-md text-secondary hover:bg-soft hover:text-ink" type="button" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>
        +
      </button>
    </div>
  );
}
