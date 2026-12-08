"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isMacPlatform } from "@/components/space/space-shortcuts";

export type ToastAction = { label: string; onClick: () => void };
export type Toast = { id: number; text: string; action?: ToastAction };

/** The space left between the toast and what it moved off. */
const GAP = 8;

/**
 * WCAG 2.4.11. Moves the toast up off every `[data-keep-clear]` bar it would cover, and off the control that has focus.
 * Inside a modal dialog only that dialog's bars count: the rest of the page is behind it.
 */
function lift(card: HTMLElement) {
  card.style.marginBottom = "";
  const base = card.getBoundingClientRect();
  const keep = [...(card.closest("dialog") ?? document).querySelectorAll("[data-keep-clear]")];
  const focused = document.activeElement;
  // A region as tall as a canvas or a page scroller is not a control: no place would clear it.
  if (focused && !card.contains(focused) && focused.getBoundingClientRect().height < window.innerHeight / 4) keep.push(focused);
  let up = 0;
  // Lowest first, so a bar stacked on another is met after the toast has moved onto it.
  for (const box of keep.map((node) => node.getBoundingClientRect()).sort((a, b) => b.top - a.top)) {
    if (box.right > base.left && box.left < base.right && box.top < base.bottom - up && box.bottom > base.top - up) up = base.bottom - box.top + GAP;
  }
  if (up > 0) card.style.marginBottom = `${Math.min(up, base.top - GAP)}px`;
}

/**
 * One toast. It leaves after a few seconds, and the count stops while the pointer or focus is on it (WCAG 2.2.1).
 * Alt+T moves focus to its action from anywhere, and running the action from there puts focus back.
 */
export function ToastCard({ toast, onDone }: { toast: Toast; onDone: (id: number) => void }) {
  const { id, text, action } = toast;
  const card = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const cameFrom = useRef<Element | null>(null);
  const left = useRef(action ? 5000 : 2800);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;

  useEffect(() => {
    if (held) return;
    const started = Date.now();
    const timer = window.setTimeout(() => onDone(id), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [held, id, onDone]);

  useEffect(() => {
    if (!action) return;
    function onKey(event: KeyboardEvent) {
      // `code`, because Option+T on a Mac types a dagger.
      if (!event.altKey || event.ctrlKey || event.metaKey || event.code !== "KeyT" || !button.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (document.activeElement === button.current) return;
      cameFrom.current = document.activeElement;
      button.current.focus();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [action]);

  useLayoutEffect(() => {
    const node = card.current;
    if (!node) return;
    // Never from under a pointer or a focus that is already on it.
    const place = () => {
      if (!node.matches(":hover") && !node.contains(document.activeElement)) lift(node);
    };
    // The bars grow (the composer, a wrapped action bar) and come and go (the next review page).
    const sizes = new ResizeObserver(place);
    const watch = () => {
      for (const bar of document.querySelectorAll("[data-keep-clear]")) sizes.observe(bar);
      place();
    };
    const tree = new MutationObserver(watch);
    tree.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("focusin", place);
    lift(node);
    watch();
    return () => {
      sizes.disconnect();
      tree.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("focusin", place);
    };
  }, []);

  return (
    <div
      ref={card}
      // `transition-none`: reduced motion gives every property a tiny transition, and `lift` must read where it is now.
      className="pointer-events-auto flex transition-none items-center gap-3 rounded-panel bg-primary px-4 py-2.5 text-13 text-primary-ink shadow-popover"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span>{text}</span>
      {action ? (
        <>
          <button
            ref={button}
            // The page's focus ring is the toast's own colour, and Chrome shows none after Alt+T. A click leaves with the toast,
            // so `focus` is enough.
            className="font-semibold underline underline-offset-2 focus:outline-2 focus:outline-offset-2 focus:outline-primary-ink focus:outline-solid"
            type="button"
            aria-keyshortcuts="Alt+T"
            onClick={() => {
              action.onClick();
              onDone(id);
              if (cameFrom.current instanceof HTMLElement && cameFrom.current.isConnected) cameFrom.current.focus();
            }}
          >
            {action.label}
          </button>
          <span className="sr-only">{`Press ${isMacPlatform() ? "Option" : "Alt"}+T for ${action.label}.`}</span>
        </>
      ) : null}
    </div>
  );
}
