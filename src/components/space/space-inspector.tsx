"use client";

import { AlignBottom, AlignCenterHorizontal, AlignCenterVertical, AlignLeft, AlignRight, AlignTop, ArrowClockwise } from "@phosphor-icons/react";
import { useState } from "react";
import { useToast } from "@/components/providers";
import { type Draft, normalizeDeg, rotationOf, selectLayout, selectPrimary, selectUnsaved, slideRefusal, useSpace, withShape } from "@/components/space-store";
import { refusalNote } from "@/components/space/space-commands";
import { FREEFORM_ONLY_NOTE, LOCKED_NOTE, MIN_H, MIN_W, SLIDE_PLACE_NOTE, kindName, layerName } from "@/components/space/space-utils";
import type { BoardSync } from "@/components/space/use-board-sync";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Shape } from "@/lib/domain";
import { boundsOf, placeIsFixed, worldOf } from "@/lib/space-geometry";
import { MAX_TEXT } from "@/lib/space-limits";
import { type Align, hiddenIds, isTopFrame, lockSource, lockedIds, selectionRoots } from "@/lib/space-ops";
import { framePresets } from "@/lib/space-templates";

const inspectorField =
  "h-8 w-full min-w-0 rounded-md border border-transparent bg-soft px-2 text-13 text-ink hover:border-line";

/** Figma-style right rail: layout first, then the fields the selected kind actually has. */
export function SpaceInspector({ hidden, onRevise, sync }: { hidden: boolean; onRevise: () => void; sync: BoardSync }) {
  const board = useSpace((state) => state.board)!;
  const selectedIds = useSpace((state) => state.selectedIds);
  const primary = useSpace(selectPrimary);
  const commit = useSpace((state) => state.commit);
  const closeEdit = useSpace((state) => state.closeEdit);
  const toggleLock = useSpace((state) => state.toggleLock);
  const selected = board.shapes.find((shape) => shape.id === primary) ?? null;
  const layout = useSpace(selectLayout);
  /** In Slides a slide's place is its order, so X, Y and rotation are off. Its size is its own. */
  const fixed = selected ? placeIsFixed(board.shapes, layout, selected.id) : false;
  const slide = fixed && isTopFrame(selected ?? undefined);
  /** Anything else with no place in Slides is never drawn there, so its size waits for Freeform too. */
  const undrawn = fixed && !slide;
  /** The shape whose lock applies here: the selection itself, or the nearest locked parent. */
  const lockedBy = selected ? lockSource(board.shapes, selected.id) : null;
  /** One undo step per control: a drag or a run of typing coalesces until the field loses focus. */
  const edit = (partial: Partial<Shape>, key: string) => {
    if (selected && !lockedBy) commit((draft) => withShape(draft, selected.id, partial), { key: `${key}:${selected.id}` });
  };
  const preset = selected?.kind === "frame" ? framePresets.find((item) => item.w === selected.w && item.h === selected.h) : undefined;
  const frameText = selected?.kind === "frame" ? board.shapes.find((item) => item.parentId === selected.id && item.kind === "text") ?? null : null;

  return (
    <aside className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden border-l border-line bg-sidebar", hidden && "hidden")} aria-label="Inspector">
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <h2 className="px-4 pb-1 pt-4 text-13 font-medium">Inspector</h2>
      {selectedIds.length > 1 ? (
        <MultiInspector />
      ) : selected ? (
        <div className="text-12 text-muted">
          <p className="flex items-baseline gap-2 px-4 pt-3 text-13 font-medium text-ink">
            <span className="min-w-0 truncate">{layerName(selected)}</span>
            <span className="shrink-0 text-12 font-normal text-muted">{kindName(selected)}</span>
          </p>
          {lockedBy ? (
            <div className="flex items-center gap-2 px-4 pt-2">
              <p className="min-w-0 flex-1 text-12">{lockedBy.id === selected.id ? LOCKED_NOTE : `Locked with its ${kindName(lockedBy).toLowerCase()}. Unlock to edit.`}</p>
              <Button className="max-sm:h-11" size="sm" variant="secondary" onClick={() => toggleLock()}>
                Unlock
              </Button>
            </div>
          ) : null}
          {/* A locked selection is read only: every field below is switched off together. */}
          <fieldset className="m-0 contents min-w-0 border-0 p-0" disabled={Boolean(lockedBy)}>
          <InspectorGroup title="Layout">
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="X" name="X position" value={selected.x} disabled={fixed} onValue={(x) => edit({ x }, "x")} />
              <NumberField label="Y" name="Y position" value={selected.y} disabled={fixed} onValue={(y) => edit({ y }, "y")} />
              <NumberField label="W" name="Width" value={selected.w} disabled={undrawn} readOnly={selected.kind === "group"} onValue={(w) => edit({ w: Math.max(MIN_W, w) }, "w")} />
              <NumberField label="H" name="Height" value={selected.h} disabled={undrawn} readOnly={selected.kind === "group"} onValue={(h) => edit({ h: Math.max(MIN_H, h) }, "h")} />
              <NumberField label={<ArrowClockwise size={12} />} name="Rotation in degrees" value={rotationOf(selected)} step={15} disabled={fixed} onValue={(deg) => edit({ rotation: normalizeDeg(deg) }, "rotation")} />
            </div>
            {preset ? <p className="mt-2 text-12">{preset.label}</p> : null}
            {fixed ? <p className="mt-2 text-12">{slide ? SLIDE_PLACE_NOTE : FREEFORM_ONLY_NOTE}</p> : null}
            {selected.kind === "group" ? <p className="mt-2 text-12">Group size follows its contents.</p> : null}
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
                  <input className={cn(inspectorField, "mt-1 tabular-nums")} type="number" value={selected.fontSize} onChange={(event) => edit({ fontSize: Number(event.target.value) }, "size")} onBlur={closeEdit} />
                </label>
                <label className="block min-w-0">
                  Weight
                  <select className={cn(inspectorField, "mt-1")} value={selected.fontWeight} onChange={(event) => edit({ fontWeight: Number(event.target.value) as 400 | 600 | 700 }, "weight")} onBlur={closeEdit}>
                    <option value={400}>Regular</option>
                    <option value={600}>Semibold</option>
                    <option value={700}>Bold</option>
                  </select>
                </label>
              </div>
              <label className="mt-2 block">
                Align
                <select className={cn(inspectorField, "mt-1")} value={selected.align} onChange={(event) => edit({ align: event.target.value as Shape["align"] }, "align")} onBlur={closeEdit}>
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </label>
              <ColorField label="Color" value={selected.color.startsWith("#") ? selected.color : "#26251e"} onChange={(value) => edit({ color: value }, "color")} onDone={closeEdit} />
            </InspectorGroup>
          ) : null}
          {selected.image && !selected.text ? (
            <InspectorGroup title="Picture">
              <label className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-line bg-panel px-2.5 text-13 text-ink hover:bg-soft focus-within:ring-2 focus-within:ring-focus focus-within:ring-offset-2">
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
                    const reader = new FileReader();
                    reader.onload = () => commit((draft) => withShape(draft, selected.id, { image: String(reader.result) }));
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </InspectorGroup>
          ) : null}
          {selected.kind === "frame" || ((selected.kind === "rect" || selected.kind === "ellipse") && !selected.image) ? (
            <InspectorGroup title="Fill">
              <ColorField label="Fill" value={selected.fill.startsWith("#") ? selected.fill : "#ffffff"} onChange={(value) => edit({ fill: value }, "fill")} onDone={closeEdit} />
            </InspectorGroup>
          ) : null}
          {selected.kind === "draw" ? (
            <InspectorGroup title="Stroke">
              {/* The default stroke is the ink token, which a color input cannot hold; it shows the ink color until one is picked. */}
              <ColorField label="Stroke" value={selected.stroke.startsWith("#") ? selected.stroke : "#26251e"} onChange={(value) => edit({ stroke: value }, "stroke")} onDone={closeEdit} />
            </InspectorGroup>
          ) : null}
          {selected.cite ? (
            <InspectorGroup title="Source">
              <p className="break-words text-ink">
                {selected.cite.title}, p. {selected.cite.page}
              </p>
              <Button className="mt-2 max-sm:h-11" size="sm" variant="secondary" onClick={() => commit((draft) => withoutCite(draft, selected.id))}>
                Remove source
              </Button>
            </InspectorGroup>
          ) : null}
          <InspectorGroup title="Effects">
            <label className="block">
              <span className="flex justify-between">
                Opacity <span className="tabular-nums text-ink">{Math.round(selected.opacity * 100)}%</span>
              </span>
              <input className="mt-1.5 w-full accent-[var(--text-primary)]" type="range" min={0.2} max={1} step={0.05} value={selected.opacity} onChange={(event) => edit({ opacity: Number(event.target.value) }, "opacity")} onBlur={closeEdit} onPointerUp={closeEdit} />
            </label>
          </InspectorGroup>
          {selected.kind === "text" || selected.kind === "frame" ? (
            <div className="p-4">
              <button className="h-11 w-full rounded-lg border border-line bg-panel text-13 text-ink hover:bg-soft disabled:pointer-events-none disabled:opacity-50 sm:h-8" type="button" onClick={onRevise}>
                Revise this section
              </button>
            </div>
          ) : null}
          </fieldset>
        </div>
      ) : (
        <div className="px-4 pt-2 text-13 text-muted">
          <p>Select an object on the canvas to edit it.</p>
          <p className="mt-3 text-12">
            {board.shapes.filter((shape) => !shape.parentId).length} objects, <span className="capitalize">{board.mode}</span>.
            {/* No key works on a phone, and on the grid an arrow moves between slides instead of nudging one. */}
            <span className="max-md:hidden">{layout === "grid" ? null : " Arrow keys nudge, Shift+arrow nudges 10px,"} Delete removes, Escape deselects.</span>
          </p>
          {/* The ? key does nothing on a phone, so the hint is not shown there. */}
          <p className="mt-2 text-12 max-md:hidden">Press ? for all shortcuts.</p>
        </div>
      )}
      </div>
      <InspectorFooter sync={sync} />
    </aside>
  );
}

/** The shape without its source. The key is deleted: a stored `cite` is never null. */
function withoutCite(draft: Draft, id: string): Draft {
  return {
    ...draft,
    shapes: draft.shapes.map((shape) => {
      if (shape.id !== id) return shape;
      const next = { ...shape };
      delete next.cite;
      return next;
    }),
  };
}

const alignButtons = [
  { how: "left", name: "Align left", Icon: AlignLeft },
  { how: "centerX", name: "Align horizontal centers", Icon: AlignCenterHorizontal },
  { how: "right", name: "Align right", Icon: AlignRight },
  { how: "top", name: "Align top", Icon: AlignTop },
  { how: "centerY", name: "Align vertical centers", Icon: AlignCenterVertical },
  { how: "bottom", name: "Align bottom", Icon: AlignBottom },
] as const satisfies readonly { how: Align; name: string; Icon: typeof AlignLeft }[];

/**
 * Two or more selected: align, and X and Y for the selection's box. Editing X or Y moves every selected root by the difference.
 * The other fields wait until one object is selected. Align and X and Y are off in Slides, with the note.
 */
function MultiInspector() {
  const board = useSpace((state) => state.board);
  const selectedIds = useSpace((state) => state.selectedIds);
  const alignSelected = useSpace((state) => state.alignSelected);
  const moveSelected = useSpace((state) => state.moveSelected);
  const layout = useSpace(selectLayout);
  if (!board) return null;
  const refused = slideRefusal(board.shapes, layout, selectedIds);
  const roots = selectionRoots(board.shapes, selectedIds);
  const bounds = boundsOf(roots, worldOf(board.shapes));
  const locked = lockedIds(board.shapes);
  const hidden = hiddenIds(board.shapes);
  // With every root locked or hidden there is nothing to move.
  const frozen = refused !== null || roots.every((id) => locked.has(id) || hidden.has(id));
  const key = roots.join(",");
  return (
    <div className="text-12 text-muted">
      <div className="px-4 pt-3 text-13">
        <p className="font-medium text-ink">{selectedIds.length} objects selected</p>
        <p className="mt-1 text-12 text-muted">Edit one object to see its fields.</p>
      </div>
      <InspectorGroup title="Align">
        <div className="flex gap-1" role="group" aria-label="Align">
          {alignButtons.map(({ how, name, Icon }) => (
            <button
              key={how}
              type="button"
              title={name}
              aria-label={name}
              disabled={frozen}
              className="inline-flex h-8 min-w-8 flex-1 items-center justify-center rounded-md border border-line bg-panel text-ink hover:bg-soft disabled:pointer-events-none disabled:opacity-50 max-sm:h-11"
              onClick={() => alignSelected(how)}
            >
              <Icon size={16} aria-hidden />
            </button>
          ))}
        </div>
        {refused ? <p className="mt-2 text-12">{refusalNote(refused)}</p> : null}
      </InspectorGroup>
      {bounds ? (
        <InspectorGroup title="Layout">
          <fieldset className="m-0 min-w-0 border-0 p-0" disabled={frozen}>
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="X" name="X position" value={bounds.x} onValue={(x) => moveSelected(x - bounds.x, 0, `x:${key}`)} />
              <NumberField label="Y" name="Y position" value={bounds.y} onValue={(y) => moveSelected(0, y - bounds.y, `y:${key}`)} />
            </div>
          </fieldset>
        </InspectorGroup>
      ) : null}
    </div>
  );
}

/** Save edits records the saved version, Discard goes back to it. Both wait for an edit since the last save. */
function InspectorFooter({ sync }: { sync: BoardSync }) {
  const unsaved = useSpace(selectUnsaved);
  const discard = useSpace((state) => state.discard);
  const undo = useSpace((state) => state.undo);
  const toast = useToast();
  return (
    <div className="flex shrink-0 gap-2 border-t border-line p-3">
      <Button className="max-sm:h-11" size="sm" disabled={!unsaved || sync.saving} onClick={sync.save}>
        Save edits
      </Button>
      <Button
        className="max-sm:h-11"
        size="sm"
        variant="secondary"
        disabled={!unsaved}
        onClick={() => {
          discard();
          // Undo takes back the Discard only while nothing newer was committed: any later edit, undo or board change replaces the board object.
          const after = useSpace.getState().board;
          toast.push("Edits discarded", { label: "Undo", onClick: () => (useSpace.getState().board === after ? undo() : undefined) });
        }}
      >
        Discard
      </Button>
    </div>
  );
}

/**
 * Numeric field that edits on every valid keystroke. The caller commits with a key, so a run of typing is one undo step
 * that closes on blur. The draft string lets people type "-" or clear the field without the value snapping back.
 */
function NumberField({ label, name, value, step = 1, readOnly = false, disabled = false, onValue }: { label: React.ReactNode; name: string; value: number; step?: number; readOnly?: boolean; disabled?: boolean; onValue: (value: number) => void }) {
  const closeEdit = useSpace((state) => state.closeEdit);
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="field-ring flex min-w-0 items-center gap-1.5 rounded-md bg-soft pl-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
      <span className="flex w-3 shrink-0 justify-center text-12 text-muted" aria-hidden>
        {label}
      </span>
      <input
        className="h-8 w-full min-w-0 bg-transparent pr-2 text-13 tabular-nums text-ink focus-visible:outline-none disabled:cursor-not-allowed"
        type="number"
        inputMode="decimal"
        step={step}
        aria-label={name}
        readOnly={readOnly}
        disabled={disabled}
        value={draft ?? String(Math.round(value))}
        onChange={(event) => {
          setDraft(event.target.value);
          const next = Number.parseFloat(event.target.value);
          if (Number.isFinite(next)) onValue(next);
        }}
        onBlur={() => {
          setDraft(null);
          closeEdit();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </label>
  );
}

function TextField({ shape }: { shape: Shape }) {
  const commit = useSpace((state) => state.commit);
  const closeEdit = useSpace((state) => state.closeEdit);
  return (
    <label className="block">
      <span className="sr-only">Text</span>
      <textarea aria-label="Text" maxLength={MAX_TEXT} className={cn(inspectorField, "min-h-16 py-1.5 leading-5")} value={shape.text} onChange={(event) => commit((draft) => withShape(draft, shape.id, { text: event.target.value }), { key: `text:${shape.id}` })} onBlur={closeEdit} />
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

function ColorField({ label, value, onChange, onDone }: { label: string; value: string; onChange: (value: string) => void; onDone: () => void }) {
  return (
    <label className="mt-2 flex items-center gap-2 first:mt-0">
      <span className="w-16 shrink-0">{label}</span>
      <span className={cn(inspectorField, "flex items-center gap-2")}>
        <input className="size-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0" type="color" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} onBlur={onDone} />
        <span className="font-mono text-12 uppercase">{value.replace("#", "")}</span>
      </span>
    </label>
  );
}
