"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { call } from "@/api/client";
import { Shell, StateMessage } from "@/components/shell";
import { useSpace } from "@/components/space-store";
import { SpaceCanvas } from "@/components/space/space-canvas";
import { PrintDeck, SpaceHeader } from "@/components/space/space-header";
import { SpaceInspector } from "@/components/space/space-inspector";
import { SpaceSidePanel } from "@/components/space/space-side-panel";
import { useAgentDraft } from "@/components/space/use-agent-draft";
import { useSpaceKeys } from "@/components/space/use-space-keys";
import type { Board, LibraryDocument } from "@/lib/domain";
import { cn } from "@/lib/cn";

export { SpaceHome } from "@/components/space/space-home";

export function SpaceBoard({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ["board", id],
    queryFn: () => call<{ board: Board; documents: LibraryDocument[] }>(`/api/harness/boards/${id}`),
  });
  const load = useSpace((state) => state.load);
  const board = useSpace((state) => state.board);
  useEffect(() => {
    if (query.data?.board) load(query.data.board);
  }, [load, query.data?.board]);
  useEffect(() => {
    if (!board || board.id !== id) return;
    const timer = window.setTimeout(() => {
      void call(`/api/harness/boards/${board.id}`, {
        method: "PUT",
        body: { title: board.title, mode: board.mode, shapes: board.shapes, log: board.log },
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [board, id]);
  return (
    <Shell>
      {query.isLoading || !board ? <p className="p-8 text-sm" role="status">Loading the board</p> : null}
      {query.isError ? <StateMessage title="Board missing" body="It may have been removed." /> : null}
      {board && board.id === id ? <Workspace documents={query.data?.documents ?? []} /> : null}
    </Shell>
  );
}

type Pane = "agent" | "canvas" | "inspector";

/** Three-column board: side panel (agent, library, layers), canvas, inspector. Below 1024px the columns become panes. */
function Workspace({ documents }: { documents: LibraryDocument[] }) {
  const [compact, setCompact] = useState(false);
  const [phone, setPhone] = useState(false);
  const [mobilePane, setMobilePane] = useState<Pane>("canvas");
  const agent = useAgentDraft();
  useSpaceKeys({ phone });

  useEffect(() => {
    const compactMedia = window.matchMedia("(max-width: 1023px)");
    const phoneMedia = window.matchMedia("(max-width: 767px)");
    const apply = () => {
      setCompact(compactMedia.matches);
      setPhone(phoneMedia.matches);
    };
    apply();
    compactMedia.addEventListener("change", apply);
    phoneMedia.addEventListener("change", apply);
    return () => {
      compactMedia.removeEventListener("change", apply);
      phoneMedia.removeEventListener("change", apply);
    };
  }, []);

  return (
    <div className="flex h-[calc(100dvh-48px)] min-h-0 flex-col md:h-dvh md:min-h-[600px]">
      <SpaceHeader />
      {compact ? (
        <div className="flex gap-0.5 border-b border-line p-1.5">
          {(["agent", "canvas", "inspector"] as const).map((pane) => (
            <button
              key={pane}
              className={cn("h-11 flex-1 rounded-md text-[13px] capitalize", mobilePane === pane ? "bg-soft font-medium text-ink" : "text-secondary")}
              type="button"
              aria-pressed={mobilePane === pane}
              onClick={() => setMobilePane(pane)}
            >
              {pane}
            </button>
          ))}
        </div>
      ) : null}
      <div className="grid min-h-0 flex-1 lg:grid-cols-[300px_minmax(0,1fr)_264px]">
        <SpaceSidePanel
          documents={documents}
          phone={phone}
          hidden={compact && mobilePane !== "agent"}
          prompt={agent.prompt}
          onPromptChange={agent.setPrompt}
          onDraft={() => agent.generate(false)}
        />
        <SpaceCanvas phone={phone} hidden={compact && mobilePane !== "canvas"} />
        <SpaceInspector hidden={compact && mobilePane !== "inspector"} onRevise={() => agent.generate(true)} />
      </div>
      <PrintDeck />
    </div>
  );
}
