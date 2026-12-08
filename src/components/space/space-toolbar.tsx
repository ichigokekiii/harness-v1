"use client";

import { ArrowClockwise, ArrowCounterClockwise, CaretDown, ChatCenteredText, Sparkle } from "@phosphor-icons/react";
import { useState } from "react";
import { selectLayout, selectOpenSlide, useSpace } from "@/components/space-store";
import { toolRefusal } from "@/components/space/space-commands";
import { hintFor, keysFor, type ShortcutId } from "@/components/space/space-shortcuts";
import { ToolIcon } from "@/components/space/tool-icon";
import { frameEntryLabel, frameTool, moveTool, type ShapeToolId, shapeTools, textTools, ZOOM_STEP } from "@/components/space/space-utils";
import { Menu, type MenuEntry } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Tool } from "@/lib/domain";
import { isLocked } from "@/lib/space-ops";
import { framePresets } from "@/lib/space-templates";

const buttonClass = "inline-flex size-9 items-center justify-center rounded-lg transition-colors";
const quiet = "text-secondary hover:bg-soft hover:text-ink";
/** A tool that is off still shows its title, which says why. */
const off = "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";
/** The narrow button beside a tool that opens its menu. It stays 16 px: the canvas menu offers the same on full-size targets. */
const caretClass = "inline-flex h-9 w-4 items-center justify-center rounded-lg transition-colors";

/**
 * The pill is centered; the cluster sits 16 px from the right edge. They share a row until the gap between them would drop under
 * CLUSTER_GAP: the canvas needs pill + 2 * (cluster + inset + gap) = 429 + 2 * (172 + 16 + 8) = 821 px. Widths are the rendered ones
 * (the ten pill buttons, and the five cluster buttons), so change them together with the buttons.
 */
const PILL_WIDTH = 429;
const CLUSTER_WIDTH = 172;
const CLUSTER_INSET = 16;
const CLUSTER_GAP = 8;
const SIDE_BY_SIDE = PILL_WIDTH + 2 * (CLUSTER_WIDTH + CLUSTER_INSET + CLUSTER_GAP);

/**
 * The tool pill: Move, Frame and Shape (each with a menu), Text, Draw, Comment, then Chat and Generate. On a phone the board is view-only,
 * so only Move and Chat stay. H, the hand tool, has no button: the pill shows nothing pressed while it is on.
 */
export function CanvasToolbar({ phone, onGenerate }: { phone: boolean; onGenerate: () => void }) {
  const tool = useSpace((state) => state.tool);
  const setTool = useSpace((state) => state.setTool);
  const focusAgent = useSpace((state) => state.focusAgent);
  const pickFramePreset = useSpace((state) => state.pickFramePreset);
  const layout = useSpace(selectLayout);
  const slideLocked = useSpace((state) => {
    const openId = selectOpenSlide(state);
    return Boolean(openId && state.board && isLocked(state.board.shapes, openId));
  });
  const [shape, setShape] = useState<ShapeToolId>("rect");
  const [menu, setMenu] = useState<{ list: "frames" | "shapes"; anchor: HTMLElement } | null>(null);
  // The Shape button shows the last shape tool picked, by key or by menu.
  if ((tool === "rect" || tool === "ellipse") && tool !== shape) setShape(tool);
  const chosen = shapeTools.find((item) => item.id === shape) ?? shapeTools[0];

  const toolButton = (item: { id: Tool; label: string; shortcut: ShortcutId }) => {
    const refusal = toolRefusal(item.id, layout, slideLocked);
    return (
      <button
        key={item.id}
        className={cn(buttonClass, tool === item.id ? "bg-primary text-primary-ink" : quiet, off)}
        type="button"
        aria-label={item.label}
        title={refusal ?? hintFor(item.label, item.shortcut)}
        aria-pressed={tool === item.id}
        disabled={refusal !== null}
        onClick={() => setTool(item.id)}
      >
        <ToolIcon tool={item.id} />
      </button>
    );
  };
  /** A caret goes off with its tool button. */
  const caret = (list: "frames" | "shapes", label: string, tool: Tool) => {
    const offers = list === "frames" ? framePresets.map((item) => frameEntryLabel(item.label)) : shapeTools.map((item) => item.label);
    const refusal = toolRefusal(tool, layout, slideLocked);
    const open = menu?.list === list;
    return (
      <button
        className={cn(caretClass, quiet, off, open && "bg-soft text-ink")}
        type="button"
        aria-label={label}
        title={refusal ?? label}
        disabled={refusal !== null}
        aria-haspopup="menu"
        aria-expanded={open}
        data-equivalent={`Canvas menu: ${offers.join("; ")}`}
        onClick={(event) => {
          const anchor = event.currentTarget;
          setMenu((current) => (current?.list === list ? null : { list, anchor }));
        }}
      >
        <CaretDown size={12} weight="bold" />
      </button>
    );
  };

  const frameEntries: MenuEntry[] = framePresets.map((item) => ({ type: "item", label: item.label, onSelect: () => pickFramePreset(item.id) }));
  const shapeEntries: MenuEntry[] = shapeTools.map((item) => ({ type: "item", label: item.label, shortcut: keysFor(item.shortcut), onSelect: () => setTool(item.id) }));

  return (
    <>
      <div className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-xl bg-elevated p-1 shadow-pop" role="toolbar" aria-label="Canvas tools" data-keep-clear>
        {toolButton(moveTool)}
        {phone ? null : (
          <>
            {toolButton(frameTool)}
            {caret("frames", "Frame sizes", frameTool.id)}
            {toolButton(chosen)}
            {caret("shapes", "More shapes", chosen.id)}
            {textTools.map(toolButton)}
          </>
        )}
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <button className={cn(buttonClass, quiet)} type="button" aria-label="Chat" title="Chat" onClick={focusAgent}>
          <ChatCenteredText size={18} />
        </button>
        {phone ? null : (
          <button
            className="ml-0.5 inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 text-13 font-medium text-primary-ink transition-colors hover:bg-primary-hover"
            type="button"
            title="Generate. Sample draft, teacher review required."
            onClick={onGenerate}
          >
            <Sparkle size={16} weight="fill" aria-hidden />
            Generate
          </button>
        )}
      </div>
      <Menu label="Frame sizes" at={menu?.list === "frames" ? menu : null} entries={frameEntries} onClose={() => setMenu(null)} restoreFocus={menu?.anchor ?? null} />
      <Menu label="Shape" at={menu?.list === "shapes" ? menu : null} entries={shapeEntries} onClose={() => setMenu(null)} restoreFocus={menu?.anchor ?? null} />
    </>
  );
}

/** One pill at the bottom right: Undo, Redo, then the zoom. A phone is view-only, so it keeps the zoom alone. The grid has no zoom. */
export function ZoomControls({ phone }: { phone: boolean }) {
  const zoom = useSpace((state) => state.camera.z);
  const zoomBy = useSpace((state) => state.zoomBy);
  const zoomTo = useSpace((state) => state.zoomTo);
  const undo = useSpace((state) => state.undo);
  const redo = useSpace((state) => state.redo);
  const canUndo = useSpace((state) => state.past.length > 0);
  const canRedo = useSpace((state) => state.future.length > 0);
  const width = useSpace((state) => state.viewport.w);
  const grid = useSpace(selectLayout) === "grid";
  if (grid && phone) return null;
  const button = "inline-flex size-7 items-center justify-center rounded-md text-secondary hover:bg-soft hover:text-ink disabled:pointer-events-none disabled:opacity-40";
  // Too narrow for the pill and the cluster side by side: the cluster lifts above the pill.
  const lifted = !phone && width > 0 && width < SIDE_BY_SIDE;
  return (
    <div className={cn("absolute right-4 flex items-center gap-0.5 rounded-lg bg-elevated p-0.5 shadow-pop", lifted ? "bottom-18" : "bottom-5")} role="group" aria-label="History and zoom" data-keep-clear>
      {phone ? null : (
        <>
          <button className={button} type="button" aria-label="Undo" title={hintFor("Undo", "undo")} disabled={!canUndo} onClick={undo}>
            <ArrowCounterClockwise size={16} />
          </button>
          <button className={button} type="button" aria-label="Redo" title={hintFor("Redo", "redo")} disabled={!canRedo} onClick={redo}>
            <ArrowClockwise size={16} />
          </button>
          {grid ? null : <span className="mx-0.5 h-4 w-px bg-line" aria-hidden />}
        </>
      )}
      {grid ? null : (
        <>
          <button className={button} type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)}>
            −
          </button>
          <button className="h-7 rounded-md px-1.5 text-11 tabular-nums text-muted hover:bg-soft hover:text-ink" type="button" aria-label={`Reset zoom from ${Math.round(zoom * 100)}%`} onClick={() => zoomTo(100)}>
            {Math.round(zoom * 100)}%
          </button>
          <button className={button} type="button" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)}>
            +
          </button>
        </>
      )}
    </div>
  );
}
