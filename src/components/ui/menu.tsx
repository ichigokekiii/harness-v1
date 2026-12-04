"use client";

import { Check } from "@phosphor-icons/react";
import { useId, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/cn";

export type MenuEntry =
  | { type: "item"; label: string; shortcut?: string; onSelect: () => void; disabled?: boolean; tone?: "danger"; checked?: boolean; title?: string }
  | { type: "separator" };

type MenuAt = { x: number; y: number } | { anchor: HTMLElement } | null;

const EDGE = 8;
const GAP = 4;
/** Every item, disabled ones too: the arrows reach a disabled item so its reason (aria-describedby) can be read, but it never runs. */
const ITEMS = "[role=menuitem], [role=menuitemcheckbox]";
const ENABLED = "[role=menuitem]:not([aria-disabled=true]), [role=menuitemcheckbox]:not([aria-disabled=true])";

/** Whether the native popover API exists here. Without it the menu is shown and hidden by style, and the `:popover-open` selector (a syntax error there) is never asked. */
const hasPopover = () => typeof HTMLElement !== "undefined" && typeof HTMLElement.prototype.showPopover === "function";

function isShown(el: HTMLElement): boolean {
  if (!hasPopover()) return el.style.display !== "none";
  try {
    return el.matches(":popover-open");
  } catch {
    return false;
  }
}

function show(el: HTMLElement) {
  if (hasPopover()) el.showPopover();
  else el.style.display = "block";
}

function hide(el: HTMLElement) {
  if (hasPopover()) el.hidePopover();
  else el.style.display = "none";
}

/**
 * A menu that opens at the pointer (a context menu) or under an anchor button. It uses the native popover
 * so it sits in the top layer; it is opened imperatively, so the caller only holds `at` (null = closed).
 * Esc, Tab, a pointer press outside and a resize close it; focus goes to the first enabled item on open (the first item when none is enabled,
 * so Esc still reaches the menu) and back to `restoreFocus` on close. Arrows reach disabled items; Enter, Space and a click on one do nothing. A press on the anchor itself is left to the caller, so a button can toggle it.
 */
export function Menu({
  label,
  at,
  entries,
  onClose,
  restoreFocus,
}: {
  label: string;
  at: MenuAt;
  entries: MenuEntry[];
  onClose: () => void;
  restoreFocus?: HTMLElement | null;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const reasonId = useId();
  const close = useRef(onClose);
  const restore = useRef(restoreFocus);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    close.current = onClose;
    // Keep the last target while open: a caller that clears it together with `at` must not lose the focus return.
    if (at !== null) restore.current = restoreFocus;
  });

  const open = at !== null;
  const x = at && "x" in at ? at.x : null;
  const y = at && "y" in at ? at.y : null;
  const anchor = at && "anchor" in at ? at.anchor : null;

  // Without the popover API the menu starts hidden by style (not in the markup: the server cannot tell, and the two must match).
  useLayoutEffect(() => {
    if (panel.current && !hasPopover()) panel.current.style.display = "none";
  }, []);

  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (!open) {
      if (wasOpen.current) {
        wasOpen.current = false;
        // Give focus back only if the menu still holds it (or nothing does); an item that moved focus keeps it.
        const active = document.activeElement;
        const holdsFocus = !active || active === document.body || el.contains(active);
        if (isShown(el)) hide(el);
        if (holdsFocus) restore.current?.focus({ preventScroll: true });
      }
      return;
    }
    wasOpen.current = true;
    if (!isShown(el)) show(el);
    const view = document.documentElement;
    const maxHeight = view.clientHeight - EDGE * 2;
    el.style.maxHeight = `${maxHeight}px`;
    const width = el.offsetWidth;
    const height = Math.min(el.offsetHeight, maxHeight);
    let left: number;
    let top: number;
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      left = rect.left + width > view.clientWidth - EDGE ? rect.right - width : rect.left;
      top = rect.bottom + GAP + height > view.clientHeight - EDGE ? rect.top - height - GAP : rect.bottom + GAP;
    } else {
      const px = x ?? 0;
      const py = y ?? 0;
      left = px + width > view.clientWidth - EDGE ? px - width : px;
      top = py + height > view.clientHeight - EDGE ? py - height : py;
    }
    el.style.left = `${Math.max(EDGE, Math.min(left, view.clientWidth - width - EDGE))}px`;
    el.style.top = `${Math.max(EDGE, Math.min(top, view.clientHeight - height - EDGE))}px`;
    (el.querySelector<HTMLElement>(ENABLED) ?? el.querySelector<HTMLElement>(ITEMS))?.focus({ preventScroll: true });
  }, [open, x, y, anchor]);

  useLayoutEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panel.current?.contains(target) || anchor?.contains(target)) return;
      close.current();
    }
    const dismiss = () => close.current();
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [open, anchor]);

  function move(to: "first" | "last" | 1 | -1) {
    const items = [...(panel.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];
    if (!items.length) return;
    const index = items.findIndex((item) => item === document.activeElement);
    let next: number;
    if (to === "first") next = 0;
    else if (to === "last") next = items.length - 1;
    else if (index < 0) next = to === 1 ? 0 : items.length - 1;
    else next = (index + to + items.length) % items.length;
    items[next]?.focus({ preventScroll: true });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      move("first");
    } else if (event.key === "End") {
      event.preventDefault();
      move("last");
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const target = event.target;
      if (target instanceof HTMLElement) target.closest<HTMLElement>("[role^=menuitem]")?.click();
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const letter = event.key.toLowerCase();
      const match = [...(panel.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])].find((item) => item.dataset.label?.toLowerCase().startsWith(letter));
      if (match) {
        event.preventDefault();
        match.focus({ preventScroll: true });
      }
    }
  }

  const hasChecks = entries.some((entry) => entry.type === "item" && entry.checked !== undefined);

  return (
    <div
      ref={panel}
      popover="manual"
      role="menu"
      aria-label={label}
      className="fixed m-0 w-56 overflow-y-auto rounded-xl bg-elevated p-1.5 text-ink shadow-popover"
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {entries.map((entry, index) => {
        if (entry.type === "separator") return <div key={index} role="separator" className="-mx-1.5 my-1.5 h-px bg-line" />;
        const disabled = entry.disabled === true;
        // The title is a pointer tooltip only, so the reason is also attached to the item for keyboard and screen-reader users.
        const reason = entry.title ? `${reasonId}-${index}` : undefined;
        return (
          <button
            key={index}
            type="button"
            role={entry.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={entry.checked}
            aria-disabled={disabled || undefined}
            data-label={entry.label}
            title={entry.title}
            aria-describedby={reason}
            tabIndex={-1}
            className={cn(
              "flex h-7 w-full items-center gap-2 rounded-lg px-2.5 text-left text-14 focus:bg-soft focus:outline-none",
              entry.tone === "danger" && "text-danger",
              disabled && "opacity-50",
            )}
            onPointerMove={(event) => {
              if (!disabled && document.activeElement !== event.currentTarget) event.currentTarget.focus({ preventScroll: true });
            }}
            onClick={() => {
              if (disabled) return;
              entry.onSelect();
              onClose();
            }}
          >
            {hasChecks ? <span className="inline-flex size-4 shrink-0 items-center justify-center">{entry.checked ? <Check size={14} weight="bold" aria-hidden /> : null}</span> : null}
            <span className="flex-1 truncate">{entry.label}</span>
            {entry.shortcut ? <span className="shrink-0 text-13 text-muted">{entry.shortcut}</span> : null}
          </button>
        );
      })}
      {/* The reasons the items above point at. Hidden, so they are read only as descriptions and are not menu content. */}
      {entries.map((entry, index) =>
        entry.type === "item" && entry.title ? (
          <span key={index} id={`${reasonId}-${index}`} hidden>
            {entry.title}
          </span>
        ) : null,
      )}
    </div>
  );
}
