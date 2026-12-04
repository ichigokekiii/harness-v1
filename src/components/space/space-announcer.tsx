"use client";

import { useState } from "react";
import { useSpace } from "@/components/space-store";

/** What a screen reader hears when the selection changes. */
export function announcement(count: number): string {
  if (count === 0) return "Nothing selected";
  return count === 1 ? "1 object selected" : `${count} objects selected`;
}

/**
 * A visually hidden polite live region that says how many objects are selected when the selection changes. Loading a board
 * (which also picks the first shape) says nothing: the region starts empty and a new board resets it. The message is derived while rendering, with no timer.
 */
export function SpaceAnnouncer() {
  const epoch = useSpace((state) => state.epoch);
  const selectedIds = useSpace((state) => state.selectedIds);
  const key = selectedIds.join("|");
  const [seen, setSeen] = useState({ epoch, key });
  const [message, setMessage] = useState("");
  if (seen.epoch !== epoch) {
    setSeen({ epoch, key });
    setMessage("");
  } else if (seen.key !== key) {
    setSeen({ epoch, key });
    setMessage(announcement(selectedIds.length));
  }
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true" data-space-announcer>
      {message}
    </div>
  );
}
