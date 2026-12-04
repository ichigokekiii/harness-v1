"use client";

import { Plus } from "@phosphor-icons/react";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { call } from "@/api/client";
import { Panel, Shell, StateMessage } from "@/components/shell";
import type { Board } from "@/lib/domain";
import { LOCAL_MODEL } from "@/lib/model";
import { MAX_TEXT } from "@/lib/space-limits";
import { DEFAULT_BOARD_TITLE } from "@/lib/space-log";

export function SpaceHome() {
  const router = useRouter();
  const boards = useQuery({ queryKey: ["boards"], queryFn: () => call<{ boards: Board[] }>("/api/harness/boards") });
  const [prompt, setPrompt] = useState("");
  const create = useMutation({
    mutationFn: () => call<{ boardId: string }>("/api/harness/boards", { method: "POST", body: { title: prompt.trim().slice(0, 48) || DEFAULT_BOARD_TITLE, prompt } }),
    onSuccess: (result) => router.push(`/space/${result.boardId}`),
  });
  return (
    <Shell>
      <Panel title="Space">
        <form
          className="rounded-composer bg-panel px-3 pb-2.5 pt-3.5 shadow-composer"
          onSubmit={(event) => {
            event.preventDefault();
            if (prompt.trim()) create.mutate();
          }}
        >
          <label className="sr-only" htmlFor="space-prompt">
            What should the board hold?
          </label>
          <textarea
            id="space-prompt"
            rows={2}
            maxLength={MAX_TEXT}
            aria-describedby="space-prompt-note"
            className="block w-full resize-none bg-transparent px-1.5 text-16 leading-7 [field-sizing:content] focus-visible:outline-none"
            placeholder="What should the board hold?"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
          <div className="mt-2 flex items-center">
            <span className="px-1.5 text-13 text-muted">{LOCAL_MODEL}</span>
            <button className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-14 font-medium text-primary-ink hover:bg-primary-hover disabled:bg-soft disabled:text-muted" type="submit" disabled={!prompt.trim() || create.isPending}>
              <Plus size={16} />
              Make a board
            </button>
          </div>
        </form>
        <p id="space-prompt-note" className="mt-2 px-1 text-13 text-muted">
          New boards start from sample frames. No file is read yet, so check every frame before class.
        </p>
        <h2 className="mb-3 mt-10 text-13 font-medium text-muted">Boards</h2>
        {boards.isLoading ? <p className="text-14 text-muted" role="status">Loading boards</p> : null}
        {boards.isError ? <StateMessage title="Boards unavailable" body="Try again." onRetry={() => void boards.refetch()} /> : null}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(boards.data?.boards ?? []).map((board) => (
            <li key={board.id}>
              <Link className="group block overflow-hidden rounded-panel border border-line bg-panel transition-colors hover:border-ink/20" href={`/space/${board.id}`}>
                <div className="dots aspect-[16/9] border-b border-line bg-root" aria-hidden>
                  <div className="mx-auto mt-[12%] h-1/2 w-2/3 rounded-md border border-line bg-panel" />
                </div>
                <div className="px-3.5 py-3">
                  <p className="truncate text-14 font-medium">{board.title}</p>
                  <p className="mt-0.5 text-12 capitalize text-muted">
                    {board.shapes.length} objects, {board.mode}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        {(boards.data?.boards.length ?? 0) === 0 && !boards.isLoading ? <StateMessage title="No boards yet" body="Start with a prompt." /> : null}
      </Panel>
    </Shell>
  );
}
