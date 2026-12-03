"use client";

import { ArrowClockwise } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { normalizeDeg, rotationOf, selectPrimary, snapshot, useSpace } from "@/components/space-store";
import { MIN_H, MIN_W, kindName, layerName } from "@/components/space/space-utils";
import { cn } from "@/lib/cn";
import type { Shape } from "@/lib/domain";

const inspectorField =
  "h-8 w-full min-w-0 rounded-md border border-transparent bg-soft px-2 text-13 text-ink hover:border-line focus:border-ink/30 focus-visible:outline-none";

/** Figma-style right rail: layout first, then the fields the selected kind actually has. */
export function SpaceInspector({ hidden, onRevise }: { hidden: boolean; onRevise: () => void }) {
  const board = useSpace((state) => state.board)!;
  const selectedIds = useSpace((state) => state.selectedIds);
  const primary = useSpace(selectPrimary);
  const patch = useSpace((state) => state.patch);
  const remember = useSpace((state) => state.remember);
  const selected = board.shapes.find((shape) => shape.id === primary) ?? null;
  const frameText = selected?.kind === "frame" ? board.shapes.find((item) => item.parentId === selected.id && item.kind === "text") ?? null : null;

  return (
    <aside className={cn("min-w-0 overflow-y-auto overflow-x-hidden border-l border-line bg-sidebar", hidden && "hidden")} aria-label="Inspector">
      <h2 className="px-4 pb-1 pt-4 text-13 font-medium">Inspector</h2>
      {selectedIds.length > 1 ? (
        <div className="px-4 pt-3 text-13">
          <p className="font-medium text-ink">{selectedIds.length} objects selected</p>
          <p className="mt-1 text-12 text-muted">Edit one object to see its fields.</p>
        </div>
      ) : selected ? (
        <div className="text-12 text-muted">
          <p className="flex items-baseline gap-2 px-4 pt-3 text-13 font-medium text-ink">
            <span className="min-w-0 truncate">{layerName(selected)}</span>
            <span className="shrink-0 text-12 font-normal text-muted">{kindName(selected)}</span>
          </p>
          <InspectorGroup title="Layout">
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="X" name="X position" value={selected.x} onValue={(x) => patch(selected.id, { x })} />
              <NumberField label="Y" name="Y position" value={selected.y} onValue={(y) => patch(selected.id, { y })} />
              <NumberField label="W" name="Width" value={selected.w} onValue={(w) => patch(selected.id, { w: Math.max(MIN_W, w) })} />
              <NumberField label="H" name="Height" value={selected.h} onValue={(h) => patch(selected.id, { h: Math.max(MIN_H, h) })} />
              <NumberField label={<ArrowClockwise size={12} />} name="Rotation in degrees" value={rotationOf(selected)} step={15} onValue={(deg) => patch(selected.id, { rotation: normalizeDeg(deg) })} />
            </div>
          </InspectorGroup>
          {selected.kind === "text" || selected.kind === "comment" || frameText ? (
            <InspectorGroup title="Text">
              <TextField shape={frameText ?? selected} />
            </InspectorGroup>
          ) : null}
          {selected.kind === "text" || selected.kind === "comment" ? (
            <InspectorGroup title="Typography">
              <div className="grid grid-cols-2 gap-2">
                <label className="block min-w-0">
                  Size
                  <input className={cn(inspectorField, "mt-1 tabular-nums")} type="number" value={selected.fontSize} onChange={(event) => patch(selected.id, { fontSize: Number(event.target.value) })} />
                </label>
                <label className="block min-w-0">
                  Weight
                  <select className={cn(inspectorField, "mt-1")} value={selected.fontWeight} onChange={(event) => patch(selected.id, { fontWeight: Number(event.target.value) as 400 | 600 | 700 })}>
                    <option value={400}>Regular</option>
                    <option value={600}>Semibold</option>
                    <option value={700}>Bold</option>
                  </select>
                </label>
              </div>
              <label className="mt-2 block">
                Align
                <select className={cn(inspectorField, "mt-1")} value={selected.align} onChange={(event) => patch(selected.id, { align: event.target.value as Shape["align"] })}>
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </label>
              <ColorField label="Color" value={selected.color.startsWith("#") ? selected.color : "#26251e"} onChange={(value) => patch(selected.id, { color: value })} />
            </InspectorGroup>
          ) : null}
          {selected.image && !selected.text ? (
            <InspectorGroup title="Picture">
              <label className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-line bg-panel px-2.5 text-13 text-ink hover:bg-soft focus-within:border-ink/30">
                Replace picture
                <input
                  className="sr-only"
                  aria-label="Replace picture"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    const before = snapshot(board);
                    const reader = new FileReader();
                    reader.onload = () => {
                      patch(selected.id, { image: String(reader.result) });
                      remember(before);
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </InspectorGroup>
          ) : null}
          {selected.kind === "frame" || (selected.kind === "rect" && !selected.image) ? (
            <InspectorGroup title="Fill">
              <ColorField label="Fill" value={selected.fill.startsWith("#") ? selected.fill : "#ffffff"} onChange={(value) => patch(selected.id, { fill: value })} />
            </InspectorGroup>
          ) : null}
          <InspectorGroup title="Effects">
            <label className="block">
              <span className="flex justify-between">
                Opacity <span className="tabular-nums text-ink">{Math.round(selected.opacity * 100)}%</span>
              </span>
              <input className="mt-1.5 w-full accent-[var(--text-primary)]" type="range" min={0.2} max={1} step={0.05} value={selected.opacity} onChange={(event) => patch(selected.id, { opacity: Number(event.target.value) })} />
            </label>
          </InspectorGroup>
          {selected.kind === "text" || selected.kind === "frame" ? (
            <div className="p-4">
              <button className="h-11 w-full rounded-lg border border-line bg-panel text-13 text-ink hover:bg-soft sm:h-8" type="button" onClick={onRevise}>
                Revise this section
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="px-4 pt-2 text-13 text-muted">
          <p>Select an object on the canvas to edit it.</p>
          <p className="mt-3 text-12">
            {board.shapes.filter((shape) => !shape.parentId).length} objects, <span className="capitalize">{board.mode}</span>. Arrow keys nudge, Shift+arrow nudges 10px, Delete removes, Escape deselects.
          </p>
        </div>
      )}
    </aside>
  );
}

/**
 * Numeric field that patches on every valid keystroke and records one undo step per focus session.
 * The draft string lets people type "-" or clear the field without the value snapping back.
 */
function NumberField({ label, name, value, step = 1, onValue }: { label: React.ReactNode; name: string; value: number; step?: number; onValue: (value: number) => void }) {
  const remember = useSpace((state) => state.remember);
  const [draft, setDraft] = useState<string | null>(null);
  const before = useRef<ReturnType<typeof snapshot> | null>(null);
  const dirty = useRef(false);
  return (
    <label className="flex min-w-0 items-center gap-1.5 rounded-md bg-soft pl-2 focus-within:ring-1 focus-within:ring-ink/30">
      <span className="flex w-3 shrink-0 justify-center text-12 text-muted" aria-hidden>
        {label}
      </span>
      <input
        className="h-8 w-full min-w-0 bg-transparent pr-2 text-13 tabular-nums text-ink focus-visible:outline-none"
        type="number"
        inputMode="decimal"
        step={step}
        aria-label={name}
        value={draft ?? String(Math.round(value))}
        onFocus={() => {
          const board = useSpace.getState().board;
          before.current = board ? snapshot(board) : null;
          dirty.current = false;
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          const next = Number.parseFloat(event.target.value);
          if (Number.isFinite(next)) {
            dirty.current = true;
            onValue(next);
          }
        }}
        onBlur={() => {
          setDraft(null);
          if (dirty.current && before.current) remember(before.current);
          before.current = null;
          dirty.current = false;
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </label>
  );
}

function TextField({ shape }: { shape: Shape }) {
  const patch = useSpace((state) => state.patch);
  return (
    <label className="block">
      <span className="sr-only">Text</span>
      <textarea aria-label="Text" className={cn(inspectorField, "min-h-16 py-1.5 leading-5")} value={shape.text} onChange={(event) => patch(shape.id, { text: event.target.value })} />
    </label>
  );
}

function InspectorGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-3">
      <h3 className="mb-2 text-12 font-medium text-ink">{title}</h3>
      {children}
    </section>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="mt-2 flex items-center gap-2 first:mt-0">
      <span className="w-16 shrink-0">{label}</span>
      <span className={cn(inspectorField, "flex items-center gap-2")}>
        <input className="size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0" type="color" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
        <span className="font-mono text-12 uppercase">{value.replace("#", "")}</span>
      </span>
    </label>
  );
}
