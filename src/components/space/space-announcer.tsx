"use client";

import { useState } from "react";
import { useSpace } from "@/components/space-store";

/** What a screen reader hears when the selection changes. */
export function announcement(count: number): string {
  if (count === 0) return "Nothing selected";
  return count === 1 ? "1 object selected" : `${count} objects selected`;
}

/**
 * A visually hidden polite live region that says how many objects are selected when the selection changes, or the store's `message`
 * when an edit has something better to say. Loading a board (which also picks the first shape) says nothing: the region starts empty
 * and a new board resets it. The text is derived while rendering, with no timer. Each `say` puts a new element in the region,
 * so a screen reader hears a line again when it is said again.
 */
export function SpaceAnnouncer() {
  const epoch = useSpace((state) => state.epoch);
  const selectedIds = useSpace((state) => state.selectedIds);
  const message = useSpace((state) => state.message);
  const said = useSpace((state) => state.said);
  const key = selectedIds.join("|");
  const [seen, setSeen] = useState({ epoch, key, said });
  const [line, setLine] = useState({ text: "", said });
  if (seen.epoch !== epoch || seen.key !== key || seen.said !== said) {
    setSeen({ epoch, key, said });
    if (seen.epoch !== epoch) setLine({ text: "", said });
    else if (seen.said !== said && message !== null) setLine({ text: message, said });
    else if (seen.key !== key) setLine({ text: announcement(selectedIds.length), said: line.said });
  }
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true" data-space-announcer>
      <span key={line.said}>{line.text}</span>
    </div>
  );
}
