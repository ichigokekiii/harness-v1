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
 * and a new board resets it. The text is derived while rendering, with no timer. Each line is a new element in the region,
 * so a screen reader hears it again when the words are the same: one object picked after another, or a note said twice.
 */
export function SpaceAnnouncer() {
  const epoch = useSpace((state) => state.epoch);
  const selectedIds = useSpace((state) => state.selectedIds);
  const message = useSpace((state) => state.message);
  const said = useSpace((state) => state.said);
  const key = selectedIds.join("|");
  const [seen, setSeen] = useState({ epoch, key, said });
  const [line, setLine] = useState({ text: "", turn: 0 });
  if (seen.epoch !== epoch || seen.key !== key || seen.said !== said) {
    setSeen({ epoch, key, said });
    const next = (text: string) => setLine({ text, turn: line.turn + 1 });
    if (seen.epoch !== epoch) next("");
    else if (seen.said !== said && message !== null) next(message);
    else if (seen.key !== key) next(announcement(selectedIds.length));
  }
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true" data-space-announcer>
      <span key={line.turn}>{line.text}</span>
    </div>
  );
}
