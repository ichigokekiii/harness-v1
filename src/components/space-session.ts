"use client";

import { resetClipboard } from "@/components/space-clipboard";
import { resetSpace } from "@/components/space-store";

/** Everything Space keeps in memory between pages (the open board and the copied shapes). Cleared when someone signs out or in, so the next person starts clean. */
export function resetSpaceSession(): void {
  resetSpace();
  resetClipboard();
}
