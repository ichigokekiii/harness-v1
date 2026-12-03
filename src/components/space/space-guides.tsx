"use client";

import { useSpace } from "@/components/space-store";

/**
 * The smart guides of a move or resize in progress, drawn in stage pixels over the shapes. A line is 1 screen pixel wide at any zoom,
 * and its label gives the empty distance between the two boxes in board pixels. Nothing here takes the pointer or reaches a screen reader.
 */
export function SpaceGuides() {
  const guides = useSpace((state) => state.guides);
  const cam = useSpace((state) => state.camera);
  if (guides.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
      {guides.map((line) => {
        const at = (line.axis === "x" ? cam.x : cam.y) + line.at * cam.z;
        const start = (line.axis === "x" ? cam.y : cam.x) + line.from * cam.z;
        const length = (line.to - line.from) * cam.z;
        const style = line.axis === "x" ? { left: at, top: start, width: 1, height: length } : { top: at, left: start, height: 1, width: length };
        return (
          <div key={`${line.axis}:${line.at}`} className="absolute bg-guide" style={style} data-guide={line.axis}>
            {line.gap === null ? null : (
              <span
                className={
                  line.axis === "x"
                    ? "absolute left-1.5 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-sm border border-guide bg-elevated px-1 text-11 tabular-nums text-ink"
                    : "absolute left-1/2 top-1.5 -translate-x-1/2 whitespace-nowrap rounded-sm border border-guide bg-elevated px-1 text-11 tabular-nums text-ink"
                }
              >
                {Math.round(line.gap)} px
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
