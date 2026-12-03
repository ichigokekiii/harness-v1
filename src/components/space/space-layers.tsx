"use client";

import { ToolIcon } from "@/components/space/tool-icon";
import { layerName, layerTool } from "@/components/space/space-utils";
import { cn } from "@/lib/cn";
import type { Shape } from "@/lib/domain";

export function LayerTree({ shapes, selectedIds, onSelect }: { shapes: Shape[]; selectedIds: string[]; onSelect: (id: string, additive: boolean) => void }) {
  const roots = shapes.filter((shape) => !shape.parentId);
  function render(shape: Shape, depth: number) {
    const kids = shapes.filter((item) => item.parentId === shape.id);
    const name = layerName(shape);
    return (
      <li key={shape.id}>
        <button
          type="button"
          aria-label={`Layer ${name}`}
          aria-pressed={selectedIds.includes(shape.id)}
          className={cn("flex h-8 w-full min-w-0 items-center gap-2 rounded-md pr-2 text-left text-13 text-ink hover:bg-soft/70", selectedIds.includes(shape.id) && "bg-soft")}
          style={{ paddingLeft: 8 + depth * 12 }}
          onClick={(event) => onSelect(shape.id, event.shiftKey)}
        >
          <ToolIcon tool={layerTool(shape)} size={14} />
          <span className="truncate">{name}</span>
        </button>
        {kids.length ? <ul>{kids.map((child) => render(child, depth + 1))}</ul> : null}
      </li>
    );
  }
  return <ul className="m-0 list-none overflow-auto p-1">{roots.map((shape) => render(shape, 0))}</ul>;
}
