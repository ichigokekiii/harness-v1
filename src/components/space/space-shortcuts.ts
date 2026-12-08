/**
 * The one shortcut table. The key handler finds the row an event matches and dispatches by `id`, so a row with no handler fails to compile
 * (the `never` check in `runShortcut`). Menu hints, tooltips and the shortcut sheet read the same rows, so they cannot drift from the handlers.
 *
 * `keys` is `+`-joined. `Mod` is ⌘ on macOS and Ctrl elsewhere; `Shift` and `Alt` are as named; the last part is the key.
 * Letters match `event.key` (the typed letter), so tool keys follow the layout; digits match `event.code`.
 * `Drag` after a key only labels a pointer gesture that the key switches on.
 */
export type ShortcutGroup = "Tools" | "Camera" | "Edit" | "View";

type Row = { id: string; label: string; keys: string; group: ShortcutGroup };

export const shortcuts = [
  { id: "tool-select", label: "Select tool", keys: "V", group: "Tools" },
  { id: "tool-frame", label: "Frame tool", keys: "F", group: "Tools" },
  { id: "tool-rect", label: "Rectangle tool", keys: "R", group: "Tools" },
  { id: "tool-ellipse", label: "Ellipse tool", keys: "O", group: "Tools" },
  { id: "tool-text", label: "Text tool", keys: "T", group: "Tools" },
  { id: "tool-draw", label: "Draw tool", keys: "P", group: "Tools" },
  { id: "tool-comment", label: "Comment tool", keys: "C", group: "Tools" },
  { id: "tool-hand", label: "Hand tool", keys: "H", group: "Tools" },
  { id: "place-armed", label: "Place the armed tool's shape at the center of the view", keys: "Enter", group: "Tools" },
  { id: "fit-all", label: "Fit all", keys: "Shift+1", group: "Camera" },
  { id: "fit-selection", label: "Fit selection", keys: "Shift+2", group: "Camera" },
  { id: "zoom-100", label: "Zoom to 100%", keys: "Mod+0", group: "Camera" },
  { id: "zoom-in", label: "Zoom in", keys: "Mod+=", group: "Camera" },
  { id: "zoom-out", label: "Zoom out", keys: "Mod+-", group: "Camera" },
  { id: "undo", label: "Undo", keys: "Mod+Z", group: "Edit" },
  { id: "redo", label: "Redo", keys: "Mod+Shift+Z", group: "Edit" },
  { id: "redo-alt", label: "Redo", keys: "Mod+Y", group: "Edit" },
  { id: "save", label: "Save", keys: "Mod+S", group: "Edit" },
  { id: "copy", label: "Copy", keys: "Mod+C", group: "Edit" },
  { id: "cut", label: "Cut", keys: "Mod+X", group: "Edit" },
  { id: "paste", label: "Paste", keys: "Mod+V", group: "Edit" },
  { id: "duplicate", label: "Duplicate", keys: "Mod+D", group: "Edit" },
  { id: "group", label: "Group", keys: "Mod+G", group: "Edit" },
  { id: "ungroup", label: "Ungroup", keys: "Mod+Shift+G", group: "Edit" },
  { id: "bring-forward", label: "Bring forward", keys: "Mod+]", group: "Edit" },
  { id: "send-backward", label: "Send backward", keys: "Mod+[", group: "Edit" },
  { id: "bring-to-front", label: "Bring to front", keys: "Mod+Alt+]", group: "Edit" },
  { id: "send-to-back", label: "Send to back", keys: "Mod+Alt+[", group: "Edit" },
  { id: "lock", label: "Lock", keys: "Mod+Shift+L", group: "Edit" },
  { id: "hide", label: "Hide", keys: "Mod+Shift+H", group: "Edit" },
  { id: "select-all", label: "Select all", keys: "Mod+A", group: "Edit" },
  { id: "delete", label: "Delete", keys: "Delete", group: "Edit" },
  { id: "deselect", label: "Deselect", keys: "Esc", group: "Edit" },
  { id: "context-menu", label: "Open the menu for the selection", keys: "Shift+F10", group: "View" },
  { id: "context-menu-alt", label: "Open the menu for the selection", keys: "ContextMenu", group: "View" },
  { id: "nudge", label: "Nudge the selection, or pan the view when nothing is selected", keys: "Arrows", group: "View" },
  { id: "nudge-large", label: "Nudge by 10, or pan by 200", keys: "Shift+Arrows", group: "View" },
  { id: "slide-earlier", label: "Move slide earlier", keys: "Alt+ArrowUp", group: "View" },
  { id: "slide-later", label: "Move slide later", keys: "Alt+ArrowDown", group: "View" },
  { id: "pan-hold", label: "Pan while held", keys: "Space+Drag", group: "View" },
  { id: "present", label: "Present", keys: "Mod+Alt+Enter", group: "View" },
  { id: "shortcuts", label: "Show or hide this list", keys: "?", group: "View" },
] as const satisfies readonly Row[];

export type ShortcutId = (typeof shortcuts)[number]["id"];

type Parsed = { id: ShortcutId; mod: boolean; shift: boolean; alt: boolean; key: string };

function parse(row: (typeof shortcuts)[number]): Parsed {
  const parts = row.keys.split("+").filter((part) => part !== "Drag");
  const key = parts.at(-1) ?? "";
  return { id: row.id, mod: parts.includes("Mod"), shift: parts.includes("Shift"), alt: parts.includes("Alt"), key };
}

const parsed = shortcuts.map(parse);

type KeyEvent = Pick<KeyboardEvent, "key" | "code" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">;

const arrowKeys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

function keyMatches(key: string, event: KeyEvent, mod: boolean) {
  switch (key) {
    case "Arrows":
      return arrowKeys.includes(event.key);
    case "Delete":
      return event.key === "Delete" || event.key === "Backspace";
    case "Esc":
      return event.key === "Escape";
    case "Space":
      return event.key === " ";
    // Brackets by position: under Option a Mac types another character, and other layouts put them elsewhere.
    case "]":
      return event.code === "BracketRight" || (!event.altKey && event.key === "]");
    case "[":
      return event.code === "BracketLeft" || (!event.altKey && event.key === "[");
    case "ContextMenu":
      return event.key === "ContextMenu";
    case "Enter":
      return event.key === "Enter";
    // Cmd+= and Cmd++ (Shift+= on most keyboards) both zoom in; the typed character covers layouts that put them elsewhere.
    case "=":
      return event.code === "Equal" || event.code === "NumpadAdd" || event.key === "=" || event.key === "+";
    case "-":
      return event.code === "Minus" || event.code === "NumpadSubtract" || event.key === "-";
    default:
  }
  if (/^[0-9]$/.test(key)) return event.code === `Digit${key}` || event.code === `Numpad${key}`;
  // A letter is the typed letter; under Cmd or Ctrl the physical key counts too, so chords work on any layout.
  return event.key.toLowerCase() === key.toLowerCase() || (mod && event.code === `Key${key.toUpperCase()}`);
}

/** The shortcut an event is, or null. Tool keys never match with a modifier held. */
export function shortcutFor(event: KeyEvent): ShortcutId | null {
  const mod = event.metaKey || event.ctrlKey;
  for (const row of parsed) {
    if (row.mod !== mod || row.alt !== event.altKey) continue;
    // Shift is part of the chord, except that zoom in and out accept it (Cmd++).
    // The ? key is Shift plus another key on most layouts and its own key on others, so Shift is not part of it.
    const lax = (row.mod && (row.key === "=" || row.key === "-")) || row.key === "?";
    if (!lax && row.shift !== event.shiftKey) continue;
    if (keyMatches(row.key, event, mod)) return row.id;
  }
  return null;
}

export function isMacPlatform() {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
}

/** `Mod+Shift+Z` as "⌘⇧Z" on macOS and "Ctrl+Shift+Z" elsewhere. Delete is "⌫" and the up and down arrows are glyphs on macOS. */
export function formatKeys(keys: string, mac: boolean): string {
  const parts = keys.split("+");
  if (!mac) return parts.map((part) => (part === "Mod" ? "Ctrl" : part)).join("+");
  const glyph: Record<string, string> = { Mod: "⌘", Shift: "⇧", Alt: "⌥" };
  const keyGlyph: Record<string, string> = { Delete: "⌫", ArrowUp: "↑", ArrowDown: "↓" };
  let lead = "";
  let index = 0;
  while (index < parts.length - 1 && glyph[parts[index]]) {
    lead += glyph[parts[index]];
    index += 1;
  }
  // The key itself, as a Mac shows it.
  return lead + parts.slice(index).map((part) => keyGlyph[part] ?? part).join("+");
}

/** The keys of a row as shown to people: "F", "⌘Z" on macOS, "Ctrl+Z" elsewhere. */
export function keysFor(id: ShortcutId): string {
  const row = shortcuts.find((item) => item.id === id);
  return row ? formatKeys(row.keys, isMacPlatform()) : "";
}

/** A tooltip for a control: "Frame (F)", "Undo (⌘Z)". */
export function hintFor(label: string, id: ShortcutId): string {
  return `${label} (${keysFor(id)})`;
}
