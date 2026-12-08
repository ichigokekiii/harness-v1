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
 * and a new board resets it. The text is derived while rendering, with no timer.
 */
export function SpaceAnnouncer() {
  const epoch = useSpace((state) => state.epoch);
  const selectedIds = useSpace((state) => state.selectedIds);
  const message = useSpace((state) => state.message);
  const key = selectedIds.join("|");
  const [seen, setSeen] = useState({ epoch, key, message });
  const [text, setText] = useState("");
  if (seen.epoch !== epoch || seen.key !== key || seen.message !== message) {
    setSeen({ epoch, key, message });
    if (seen.epoch !== epoch) setText("");
    else if (message !== null && message !== seen.message) setText(message);
    else if (seen.key !== key) setText(announcement(selectedIds.length));
  }
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true" data-space-announcer>
      {text}
    </div>
  );
}
