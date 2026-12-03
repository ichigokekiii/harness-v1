"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "@/api/client";
import { enqueue } from "@/components/space/save-queue";
import { useToast } from "@/components/providers";
import { type Draft, contentOf, selectUnsaved, selectUnsynced, useSpace } from "@/components/space-store";
import type { Board, BoardContent, LibraryDocument } from "@/lib/domain";

/** Autosave waits this long after the last change, so a drag or a burst of typing is one request. */
export const AUTOSAVE_MS = 1000;
/** Browsers refuse a keepalive request with a body over 64 KB. */
const KEEPALIVE_LIMIT = 60_000;

type BoardData = { board: Board; documents: LibraryDocument[] };

export type BoardSync = {
  /** A request is running. */
  saving: boolean;
  /** The last request failed and nothing has been sent since. */
  failed: boolean;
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
  const [failed, setFailed] = useState(false);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const running = useRef(0);
  const board = useSpace((state) => state.board);
  const unsynced = useSpace((state) => state.board?.id === id && selectUnsynced(state));
  const gesturing = useSpace((state) => state.gesturing);

  const persist = useCallback(
    (checkpoint: boolean, flush?: { content: Draft; titleBefore: string | undefined }) => {
      running.current += 1;
      setSaving(true);
      const run = enqueue(chain.current, async () => {
        // A flush on leaving carries its own copy: by the time this runs, the store may already hold the next board.
        let content = flush?.content;
        let titleBefore = flush?.titleBefore;
        if (!content) {
          const state = useSpace.getState();
          if (state.board?.id !== id) return;
          // An earlier request in the queue may already have sent this content.
          if (checkpoint ? !selectUnsaved(state) : !selectUnsynced(state)) return;
          content = contentOf(state.board);
          titleBefore = state.synced?.title;
        }
        const body = checkpoint ? { ...content, checkpoint: true } : content;
        const result = await call<{ saved?: BoardContent }>(`/api/harness/boards/${id}`, { method: "PUT", body, keepalive: flush !== undefined && JSON.stringify(body).length < KEEPALIVE_LIMIT });
        // Read the answer before anything is marked as sent: a reply we cannot read counts as a failed save.
        const serverSaved = result.saved;
        setFailed(false);
        const live = useSpace.getState();
        const here = live.board?.id === id;
        if (here) {
          if (checkpoint) live.markSaved(content);
          else live.markSynced(content);
        }
        // The cache mirrors the server, so a board opened again later reads the same saved version the server holds.
        client.setQueryData<BoardData>(["board", id], (old) => (old ? { ...old, board: { ...old.board, ...content, saved: serverSaved ?? old.board.saved } } : old));
        if (content.title !== titleBefore) void client.invalidateQueries({ queryKey: ["boards"] });
        if (checkpoint) push.current("Board saved");
      }, () => {
        // Whatever threw, this content may not be on the server: stay unsynced, and the next edit tries again.
        setFailed(true);
        push.current("Could not save the board. Try again.");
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
    // A gesture in progress holds the autosave. When it ends the debounce starts over.
    if (!board || !unsynced || gesturing) return;
    const timer = window.setTimeout(() => void persist(false), AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
  }, [board, unsynced, gesturing, persist]);

  // Leaving the board sends what is pending. There is no dialog: the edit is not lost.
  useEffect(
    () => () => {
      // Read the store now, not later: switching to a cached board loads it before the request starts.
      const state = useSpace.getState();
      if (state.board?.id === id && selectUnsynced(state)) void persist(false, { content: contentOf(state.board), titleBefore: state.synced?.title });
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
  return { saving, failed, save };
}
