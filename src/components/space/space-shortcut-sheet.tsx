"use client";

import { X } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { useSpace } from "@/components/space-store";
import { closeShortcutSheet } from "@/components/space/space-commands";
import { formatKeys, isMacPlatform, shortcuts } from "@/components/space/space-shortcuts";

/** The table's groups in the order they first appear. */
const groups = shortcuts.reduce<(typeof shortcuts)[number]["group"][]>((found, row) => (found.includes(row.group) ? found : [...found, row.group]), []);

/**
 * Every shortcut in the one table, grouped, with the keys for this platform. Not modal: the board stays usable behind it, like the review screen's list.
 * `?` or Esc closes it (the key handler does both), and so does the button. Focus goes to the button on open, and back to where it was on close.
 */
export function SpaceShortcutSheet() {
  const open = useSpace((state) => state.shortcutSheet !== null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true });
  }, [open]);
  // Leaving the board must not leave the sheet open for the next one.
  useEffect(() => () => useSpace.getState().closeShortcutSheet(), []);
  if (!open) return null;
  const mac = isMacPlatform();
  return (
    <div
      role="dialog"
      aria-label="Keyboard shortcuts"
      className="fixed bottom-6 right-6 z-30 w-80 overflow-y-auto rounded-panel bg-elevated p-4 shadow-popover"
      style={{ maxHeight: "calc(100dvh - 8rem)" }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-14 font-semibold">Keyboard shortcuts</h2>
        <button
          ref={closeRef}
          type="button"
          aria-label="Close"
          title="Close (Esc)"
          className="inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-soft hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ink/40"
          onClick={closeShortcutSheet}
        >
          <X size={14} aria-hidden />
        </button>
      </div>
      {groups.map((group) => (
        <section key={group} className="mt-3">
          <h3 className="mb-1 text-12 font-medium text-muted">{group}</h3>
          <dl className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 text-13">
            {shortcuts
              .filter((row) => row.group === group)
              .map((row) => (
                <div key={row.id} className="contents" data-shortcut={row.id}>
                  <dt className="text-secondary">{row.label}</dt>
                  <dd>
                    <kbd className="inline-flex h-5 min-w-5 items-center justify-center whitespace-nowrap rounded border border-line px-1 font-sans text-11 text-muted">{formatKeys(row.keys, mac)}</kbd>
                  </dd>
                </div>
              ))}
          </dl>
        </section>
      ))}
      <p className="mt-3 text-12 text-muted">Shortcuts pause while you type in a field.</p>
    </div>
  );
}
