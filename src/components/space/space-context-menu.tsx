"use client";

import { useToast } from "@/components/providers";
import { useSpaceClipboard } from "@/components/space-clipboard";
import { selectLayout, selectionRoots, slideRefusal, useSpace } from "@/components/space-store";
import { type CommandId, deleteSelection, noteFor, refusalNote, runCommand, toolRefusalNow } from "@/components/space/space-commands";
import { keysFor } from "@/components/space/space-shortcuts";
import { FREEFORM_ONLY_NOTE, frameEntryLabel, shapeTools } from "@/components/space/space-utils";
import { reviseTargets } from "@/components/space/use-agent-draft";
import { Menu, type MenuEntry } from "@/components/ui/menu";
import { groupShapes, isHidden, isLocked, lockHolders, moveSiblings, ungroupShapes } from "@/lib/space-ops";
import { framePresets } from "@/lib/space-templates";

/** The group id used only to ask whether a group could be made: a taken id would refuse, a free one never lands in the board. */
const PROBE_ID = "group-probe";

/** The right-click menu of the canvas. It shows the selection's actions, or on the empty canvas Paste, Select all and what the pill's carets offer. */
export function SpaceContextMenu({ onRevise }: { onRevise: () => void }) {
  const menu = useSpace((state) => state.contextMenu);
  const close = useSpace((state) => state.closeContextMenu);
  const board = useSpace((state) => state.board);
  const selectedIds = useSpace((state) => state.selectedIds);
  const pasteable = useSpaceClipboard((state) => state.roots.length > 0);
  const layout = useSpace(selectLayout);
  const toast = useToast();
  const entries: MenuEntry[] = menu && board ? entriesFor() : [];

  function run(id: CommandId) {
    if (id === "delete") {
      deleteSelection(toast.push);
      return;
    }
    const note = noteFor(id, runCommand(id));
    if (note) toast.push(note);
  }

  function entriesFor(): MenuEntry[] {
    if (!menu || !board) return [];
    const { shapes, mode } = board;
    const paste: MenuEntry = { type: "item", label: "Paste", shortcut: keysFor("paste"), onSelect: () => run("paste"), disabled: !pasteable };
    if (!menu.onShape) return [paste, { type: "item", label: "Select all", shortcut: keysFor("select-all"), onSelect: () => run("select-all"), disabled: shapes.length === 0 }, ...addEntries()];
    const roots = selectionRoots(shapes, selectedIds);
    const slides = mode === "slides";
    const held = lockHolders(shapes);
    const deletable = roots.some((id) => !held.has(id));
    const locked = roots.length > 0 && roots.every((id) => isLocked(shapes, id));
    const hidden = roots.length > 0 && roots.every((id) => isHidden(shapes, id));
    const item = (label: string, id: CommandId, disabled = false, title?: string): MenuEntry => ({
      type: "item",
      label,
      shortcut: keysFor(id),
      onSelect: () => run(id),
      disabled,
      title,
    });
    const separator: MenuEntry = { type: "separator" };
    // Group says what its key says: on the grid, that frames stay at the top level.
    const refused = slideRefusal(shapes, layout, selectedIds);
    const groupNote = refused ? (refusalNote(refused) ?? undefined) : undefined;
    const groupable = !slides && groupShapes(shapes, selectedIds, PROBE_ID) !== shapes;
    const ungroupable = !slides && ungroupShapes(shapes, selectedIds) !== shapes;
    return [
      item("Cut", "cut", !deletable),
      item("Copy", "copy", !roots.length),
      paste,
      item("Duplicate", "duplicate", !roots.length),
      item("Delete", "delete", !deletable),
      separator,
      item("Group", "group", !groupable, groupNote),
      item("Ungroup", "ungroup", !ungroupable, slides ? FREEFORM_ONLY_NOTE : undefined),
      separator,
      item("Bring forward", "bring-forward", moveSiblings(shapes, selectedIds, "forward") === shapes),
      item("Send backward", "send-backward", moveSiblings(shapes, selectedIds, "backward") === shapes),
      item("Bring to front", "bring-to-front", moveSiblings(shapes, selectedIds, "front") === shapes),
      item("Send to back", "send-to-back", moveSiblings(shapes, selectedIds, "back") === shapes),
      separator,
      item(locked ? "Unlock" : "Lock", "lock", !roots.length),
      item(hidden ? "Show" : "Hide", "hide", !roots.length),
      separator,
      { type: "item", label: "Generate from this", onSelect: onRevise, disabled: reviseTargets(shapes, selectedIds).length === 0 },
    ];
  }

  /**
   * The sizes and shapes behind the pill's two carets, here on full-size targets because the carets are 16 px wide (WCAG 2.5.8).
   * A tool that is off here is left out, so the grid of slides keeps the two items.
   */
  function addEntries(): MenuEntry[] {
    const { pickFramePreset, setTool } = useSpace.getState();
    const frames: MenuEntry[] = toolRefusalNow("frame") ? [] : framePresets.map((item) => ({ type: "item", label: frameEntryLabel(item.label), onSelect: () => pickFramePreset(item.id) }));
    const shapeItems: MenuEntry[] = shapeTools
      .filter((item) => !toolRefusalNow(item.id))
      .map((item) => ({ type: "item", label: item.label, shortcut: keysFor(item.shortcut), onSelect: () => setTool(item.id) }));
    const added = [...frames, ...shapeItems];
    return added.length ? [{ type: "separator" }, ...added] : [];
  }

  return <Menu label="Canvas menu" at={menu ? { x: menu.x, y: menu.y } : null} entries={entries} onClose={close} restoreFocus={menu?.from ?? null} />;
}
