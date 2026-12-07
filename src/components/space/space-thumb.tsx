"use client";

import { useEffect, useRef, useState } from "react";
import { StaticShape } from "@/components/space/space-shape";
import type { Shape } from "@/lib/domain";
import { nestParts } from "@/lib/space-parts";

/**
 * One slide drawn to fit a 16:9 tile: read-only and inert. A frame of another shape is centered inside the tile.
 * The slide sits upright whatever its stored place and turn. With a `label` the tile is a named image, without one it is hidden from readers.
 */
export function SlideThumb({ shapes, frameId, label }: { shapes: readonly Shape[]; frameId: string; label?: string }) {
  const tileRef = useRef<HTMLDivElement>(null);
  const [tile, setTile] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const element = tileRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setTile({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A board that has not been opened in the editor still holds its text on the frame.
  const parts = nestParts([...shapes]);
  const frame = parts.find((shape) => shape.id === frameId);
  const scale = frame ? Math.min(tile.w / frame.w, tile.h / frame.h) : 0;

  return (
    <div ref={tileRef} className="relative aspect-video w-full overflow-hidden bg-soft" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} data-slide-thumb>
      {frame && scale > 0 ? (
        // The type settings are the canvas's, so a tile inside smaller or tighter text still wraps like the slide.
        <div
          inert
          className="pointer-events-none absolute select-none text-left font-normal leading-normal tracking-normal"
          style={{ left: (tile.w - frame.w * scale) / 2, top: (tile.h - frame.h * scale) / 2, width: frame.w, height: frame.h, transform: `scale(${scale})`, transformOrigin: "0 0" }}
        >
          <StaticShape shape={{ ...frame, x: 0, y: 0, rotation: undefined }} shapes={parts} />
        </div>
      ) : null}
    </div>
  );
}
