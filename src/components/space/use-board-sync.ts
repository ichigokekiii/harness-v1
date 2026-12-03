"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "@/api/client";
import { useToast } from "@/components/providers";
import { contentOf, selectUnsaved, selectUnsynced, useSpace } from "@/components/space-store";
import type { Board, LibraryDocument } from "@/lib/domain";

/** Autosave waits this long after the last change, so a drag or a burst of typing is one request. */
export const AUTOSAVE_MS = 1000;
/** Browsers refuse a keepalive request with a body over 64 KB. */
const KEEPALIVE_LIMIT = 60_000;

type BoardData = { board: Board; documents: LibraryDocument[] };

export type BoardSync = {
  /** A request is running. */
  saving: boolean;
  /** Save: sends the current content as the saved version. A pending autosave goes out in the same request. */
  save: () => void;
};

/**
 * Persists the open board: an autosave 1000 ms after the last change, and an explicit Save that records the saved version.
 * Opening a board sends nothing, because `load()` is not an edit. Requests run one at a time, in order.
 */
export function useBoardSync(id: string): BoardSync {
  const client = useQueryClient();
  const toast = useToast();
  const push = useRef(toast.push);
  useEffect(() => {
    push.current = toast.push;
  });
  const [saving, setSaving] = useState(false);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const running = useRef(0);
  const board = useSpace((state) => state.board);
  const unsynced = useSpace((state) => state.board?.id === id && selectUnsynced(state));

  const persist = useCallback(
    (checkpoint: boolean, keepalive = false) => {
      running.current += 1;
      setSaving(true);
      const run = chain.current.then(async () => {
        const state = useSpace.getState();
        if (state.board?.id !== id) return;
        // An earlier request in the queue may already have sent this content.
        if (checkpoint ? !selectUnsaved(state) : !selectUnsynced(state)) return;
        const content = contentOf(state.board);
        const body = checkpoint ? { ...content, checkpoint: true } : content;
        const titleBefore = state.synced?.title;
        try {
          await call(`/api/harness/boards/${id}`, { method: "PUT", body, keepalive: keepalive && JSON.stringify(body).length < KEEPALIVE_LIMIT });
        } catch {
          push.current("Could not save the board. Try again.");
          return;
        }
        const live = useSpace.getState();
        if (live.board?.id === id) {
          if (checkpoint) live.markSaved(content);
          else live.markSynced(content);
        }
        const saved = useSpace.getState().saved ?? undefined;
        client.setQueryData<BoardData>(["board", id], (old) => (old ? { ...old, board: { ...old.board, ...content, saved } } : old));
        if (content.title !== titleBefore) void client.invalidateQueries({ queryKey: ["boards"] });
        if (checkpoint) push.current("Board saved");
      });
      chain.current = run.finally(() => {
        running.current -= 1;
        if (running.current === 0) setSaving(false);
      });
      return chain.current;
    },
    [client, id],
  );

  useEffect(() => {
    if (!board || !unsynced) return;
    const timer = window.setTimeout(() => void persist(false), AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
  }, [board, unsynced, persist]);

  // Leaving the board sends what is pending. There is no dialog: the edit is not lost.
  useEffect(
    () => () => {
      const state = useSpace.getState();
      if (state.board?.id === id && selectUnsynced(state)) void persist(false, true);
    },
    [id, persist],
  );

  // A reload would drop an autosave that has not gone out, so only then does the browser ask.
  useEffect(() => {
    if (!unsynced && !saving) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsynced, saving]);

  const save = useCallback(() => void persist(true), [persist]);
  return { saving, save };
}
