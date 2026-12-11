/* The keys of a menu whose items are out of the Tab order (tabIndex -1), so its opener is the one Tab stop. */

const ITEMS = "[role^=menuitem]:not(:disabled)";

export function focusMenuItem(menu: HTMLElement | null, to: "first" | "last" | 1 | -1) {
  const items = [...(menu?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];
  const at = items.findIndex((item) => item === document.activeElement);
  const next = to === "first" ? 0 : to === "last" ? items.length - 1 : at < 0 ? (to === 1 ? 0 : items.length - 1) : (at + to + items.length) % items.length;
  items[next]?.focus();
}

const moves = new Map<string, "first" | "last" | 1 | -1>([
  ["ArrowDown", 1],
  ["ArrowUp", -1],
  ["Home", "first"],
  ["End", "last"],
]);

/**
 * Arrows, Home and End move between the items. Tab closes: `close` puts focus on the opener at once, and the key
 * is left alone, so the browser carries on from there to the next or previous control.
 */
export function menuKeys(event: React.KeyboardEvent<HTMLElement>, close: () => void) {
  if (event.key === "Tab") {
    close();
    return;
  }
  const to = moves.get(event.key);
  if (to === undefined) return;
  event.preventDefault();
  focusMenuItem(event.currentTarget, to);
}
