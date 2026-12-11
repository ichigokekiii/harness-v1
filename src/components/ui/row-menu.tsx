"use client";

import { DotsThree } from "@phosphor-icons/react";
import { useId, useRef } from "react";
import { cn } from "@/lib/cn";
import { focusMenuItem, menuKeys } from "./menu-keys";

export type RowMenuItem = { label: string; onSelect: () => void; tone?: "danger"; disabled?: boolean };

/**
 * A row's "more actions" menu. It uses the native popover, so it sits in the top layer and a table's
 * overflow can't clip it; Esc and a click outside close it for free. The button is its one Tab stop: arrows,
 * Home and End move between items, and Tab closes it.
 */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  function place() {
    const anchor = button.current?.getBoundingClientRect();
    const panel = menu.current;
    if (!anchor || !panel) return;
    const width = panel.offsetWidth || 220;
    panel.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`;
    const below = anchor.bottom + 4;
    panel.style.top = below + panel.offsetHeight > window.innerHeight - 8 ? `${Math.max(8, anchor.top - panel.offsetHeight - 4)}px` : `${below}px`;
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        aria-label={label}
        aria-haspopup="menu"
        className="inline-flex size-8 items-center justify-center rounded-lg text-secondary hover:bg-soft hover:text-ink"
      >
        <DotsThree size={20} weight="bold" />
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className="fixed m-0 w-56 rounded-xl bg-elevated p-1.5 text-ink shadow-popover"
        onToggle={(event) => {
          if ((event as unknown as { newState: string }).newState === "open") {
            place();
            focusMenuItem(menu.current, "first");
          }
        }}
        onKeyDown={(event) =>
          menuKeys(event, () => {
            menu.current?.hidePopover();
            button.current?.focus();
          })
        }
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={item.disabled}
            className={cn(
              "flex h-9 w-full items-center rounded-lg px-2.5 text-left text-14 hover:bg-soft focus-visible:bg-soft focus-visible:outline-none disabled:opacity-50",
              item.tone === "danger" && "text-danger",
            )}
            onClick={() => {
              menu.current?.hidePopover();
              button.current?.focus();
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </>
  );
}
