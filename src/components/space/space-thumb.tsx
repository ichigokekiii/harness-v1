"use client";

import { useEffect, useRef, useState } from "react";
import { StaticShape } from "@/components/space/space-shape";
import type { Shape } from "@/lib/domain";
import { nestParts } from "@/lib/space-parts";

/**
 * One slide contain-fit and centered in the box that `props` styles, so a frame of another shape is letterboxed. The slide sits upright
 * whatever its stored place and turn. `still` makes the drawing inert. `children` lie over the slide, at screen size.
 */
export function SlideFit({ shapes, frameId, still, children, ...props }: { shapes: readonly Shape[]; frameId: string; still?: boolean } & React.ComponentProps<"div">) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setBox({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A board that has not been opened in the editor still holds its text on the frame.
  const parts = nestParts([...shapes]);
  const frame = parts.find((shape) => shape.id === frameId);
  const scale = frame ? Math.min(box.w / frame.w, box.h / frame.h) : 0;
  const place = frame ? { left: (box.w - frame.w * scale) / 2, top: (box.h - frame.h * scale) / 2 } : null;

  return (
    <div ref={boxRef} {...props}>
      {frame && place && scale > 0 ? (
        <>
          {/* The type settings are the canvas's, so a box with smaller or tighter text still wraps like the slide. */}
          <div
            inert={still}
            className="pointer-events-none absolute select-none text-left font-normal leading-normal tracking-normal"
            style={{ ...place, width: frame.w, height: frame.h, transform: `scale(${scale})`, transformOrigin: "0 0" }}
            data-slide-face
          >
            <StaticShape shape={{ ...frame, x: 0, y: 0, rotation: undefined }} shapes={parts} />
          </div>
          {children ? (
            <div className="pointer-events-none absolute" style={{ ...place, width: frame.w * scale, height: frame.h * scale }}>
              {children}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** One slide drawn to fit a 16:9 tile: read-only and inert. With a `label` the tile is a named image, without one it is hidden from readers. */
export function SlideThumb({ shapes, frameId, label }: { shapes: readonly Shape[]; frameId: string; label?: string }) {
  return <SlideFit shapes={shapes} frameId={frameId} still className="relative aspect-video w-full overflow-hidden bg-soft" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} data-slide-thumb />;
}
