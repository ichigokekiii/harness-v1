"use client";

import { Eye, EyeSlash, LockSimple, LockSimpleOpen } from "@phosphor-icons/react";
import { useMemo } from "react";
import { LayerIcon } from "@/components/space/tool-icon";
import { layerName } from "@/components/space/space-utils";
import { cn } from "@/lib/cn";
import type { Shape } from "@/lib/domain";
import { flaggedIds } from "@/lib/space-geometry";

type Flag = "locked" | "hidden";

const LOCKED_ABOVE = "Locked by its group. Unlock the group first.";
const HIDDEN_ABOVE = "Hidden by its group. Show the group first.";

const flagButton = "inline-flex size-6 shrink-0 items-center justify-center rounded-md";

/** A flag the shape holds itself: shown on hover and focus, and at full strength while on. */
const ownFlag =
  "text-secondary hover:bg-soft hover:text-ink aria-pressed:text-ink opacity-0 focus-visible:opacity-100 group-focus-within/layer:opacity-100 group-hover/layer:opacity-100 aria-pressed:opacity-100 pointer-coarse:opacity-100";

/** A flag its group imposes: always shown, dimmer than an own one, and not a control (it does nothing). */
const inheritedFlag = "cursor-default text-muted opacity-50";

/**
 * The Layers list: topmost first, so each parent's children are the array order reversed (the store keeps array order, later is on top).
 * A row is a wrapper with three sibling buttons: select, Lock and Hide. Lock and Hide show on hover and focus, and stay shown while on.
 */
export function LayerTree({
  shapes,
  selectedIds,
  onSelect,
  onToggle,
}: {
  shapes: Shape[];
  selectedIds: string[];
  onSelect: (id: string, additive: boolean) => void;
  onToggle: (id: string, flag: Flag) => void;
}) {
  const locked = useMemo(() => flaggedIds(shapes, "locked"), [shapes]);
  const hidden = useMemo(() => flaggedIds(shapes, "hidden"), [shapes]);
  const kidsOf = useMemo(() => {
    const map = new Map<string | null, Shape[]>();
    for (const shape of shapes) {
      const key = shape.parentId ?? null;
      map.set(key, [shape, ...(map.get(key) ?? [])]);
    }
    return map;
  }, [shapes]);

  function render(shape: Shape, depth: number) {
    const kids = kidsOf.get(shape.id) ?? [];
    const name = layerName(shape);
    const selected = selectedIds.includes(shape.id);
    const isLocked = locked.has(shape.id);
    const isHidden = hidden.has(shape.id);
    // A flag the parent imposes cannot be flipped from the child: the button stays, named and pressed, and does nothing.
    const lockedAbove = isLocked && shape.parentId !== undefined && locked.has(shape.parentId);
    const hiddenAbove = isHidden && shape.parentId !== undefined && hidden.has(shape.parentId);
    return (
      <li key={shape.id}>
        <div className={cn("group/layer flex h-8 min-w-0 items-center rounded-md pr-1 hover:bg-soft/70", selected && "bg-soft")}>
          <button
            type="button"
            aria-label={`Layer ${name}`}
            aria-pressed={selected}
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md pr-1 text-left text-13 text-ink"
            style={{ paddingLeft: 8 + depth * 12 }}
            onClick={(event) => onSelect(shape.id, event.shiftKey)}
            onKeyDown={(event) => {
              // A keyboard click does not always carry Shift, so Shift+Enter toggles here and the click that follows is stopped.
              if (event.key !== "Enter" || !event.shiftKey) return;
              event.preventDefault();
              onSelect(shape.id, true);
            }}
          >
            <span className={cn("shrink-0", isHidden && "opacity-60")}>
              <LayerIcon shape={shape} />
            </span>
            <span className={cn("truncate", isHidden && "text-muted")}>{name}</span>
          </button>
          <button
            type="button"
            aria-label={`Lock ${name}`}
            aria-pressed={isLocked}
            aria-disabled={lockedAbove || undefined}
            aria-describedby={lockedAbove ? `${shape.id}-lock-why` : undefined}
            title={lockedAbove ? LOCKED_ABOVE : undefined}
            className={cn(flagButton, lockedAbove ? inheritedFlag : ownFlag)}
            onClick={() => {
              if (!lockedAbove) onToggle(shape.id, "locked");
            }}
          >
            {isLocked ? <LockSimple size={14} /> : <LockSimpleOpen size={14} />}
          </button>
          <button
            type="button"
            aria-label={`Hide ${name}`}
            aria-pressed={isHidden}
            aria-disabled={hiddenAbove || undefined}
            aria-describedby={hiddenAbove ? `${shape.id}-hide-why` : undefined}
            title={hiddenAbove ? HIDDEN_ABOVE : undefined}
            className={cn(flagButton, hiddenAbove ? inheritedFlag : ownFlag)}
            onClick={() => {
              if (!hiddenAbove) onToggle(shape.id, "hidden");
            }}
          >
            {isHidden ? <EyeSlash size={14} /> : <Eye size={14} />}
          </button>
          {/* The reasons the two buttons above point at, for keyboard and screen-reader users (the title is a pointer tooltip). */}
          {lockedAbove ? (
            <span id={`${shape.id}-lock-why`} className="sr-only">
              {LOCKED_ABOVE}
            </span>
          ) : null}
          {hiddenAbove ? (
            <span id={`${shape.id}-hide-why`} className="sr-only">
              {HIDDEN_ABOVE}
            </span>
          ) : null}
        </div>
        {kids.length ? <ul>{kids.map((child) => render(child, depth + 1))}</ul> : null}
      </li>
    );
  }
  return <ul className="m-0 list-none overflow-auto p-1">{(kidsOf.get(null) ?? []).map((shape) => render(shape, 0))}</ul>;
}
