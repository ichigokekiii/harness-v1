"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { call } from "@/api/client";
import { useToast } from "@/components/providers";
import { Shell, StateMessage } from "@/components/shell";
import { shouldLoad, useSpace } from "@/components/space-store";
import { SpaceAnnouncer } from "@/components/space/space-announcer";
import { SpaceCanvas } from "@/components/space/space-canvas";
import { PrintDeck, SpaceHeader } from "@/components/space/space-header";
import { SpaceInspector } from "@/components/space/space-inspector";
import { SpacePresent } from "@/components/space/space-present";
import { SpaceShortcutSheet } from "@/components/space/space-shortcut-sheet";
import { SpaceSidePanel } from "@/components/space/space-side-panel";
import { useAgentDraft } from "@/components/space/use-agent-draft";
import { type BoardSync, useBoardSync } from "@/components/space/use-board-sync";
import { useSpaceKeys } from "@/components/space/use-space-keys";
import type { Board, LibraryDocument } from "@/lib/domain";
import { cn } from "@/lib/cn";

export { SpaceHome } from "@/components/space/space-home";

export function SpaceBoard({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ["board", id],
    queryFn: () => call<{ board: Board; documents: LibraryDocument[] }>(`/api/harness/boards/${id}`),
    // The store holds the live copy. A refetch on focus or reconnect could only replace it with an older one.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const load = useSpace((state) => state.load);
  const board = useSpace((state) => state.board);
  const sync = useBoardSync(id);
  useEffect(() => {
    const incoming = query.data?.board;
    if (incoming && shouldLoad(useSpace.getState(), incoming)) load(incoming);
  }, [load, query.data?.board]);
  return (
    <Shell>
      {query.isLoading || !board ? <p className="p-8 text-sm" role="status">Loading the board</p> : null}
      {query.isError ? <StateMessage title="Board missing" body="It may have been removed." /> : null}
      {board && board.id === id ? <Workspace documents={query.data?.documents ?? []} sync={sync} /> : null}
    </Shell>
  );
}

type Pane = "agent" | "canvas" | "inspector";

/** Three-column board: side panel (agent, library, layers), canvas, inspector. Below 1024px the columns become panes. */
function Workspace({ documents, sync }: { documents: LibraryDocument[]; sync: BoardSync }) {
  const [compact, setCompact] = useState(false);
  const [phone, setPhone] = useState(false);
  const [mobilePane, setMobilePane] = useState<Pane>("canvas");
  const agent = useAgentDraft();
  const toast = useToast();
  useSpaceKeys({ phone, onSave: sync.save, onNotify: toast.push });
  // The toolbar's Chat button asks for the Agent. On a compact screen the Agent pane is shown in the same render, so the prompt can take focus.
  const agentFocus = useSpace((state) => state.agentFocus);
  const [seenFocus, setSeenFocus] = useState(agentFocus);
  if (seenFocus !== agentFocus) {
    setSeenFocus(agentFocus);
    if (compact) setMobilePane("agent");
  }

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
      <SpaceHeader sync={sync} />
      <p className="shrink-0 border-b border-line px-3 py-1.5 text-12 text-muted md:hidden">Use a larger screen to edit.</p>
      {compact ? (
        <div className="flex gap-0.5 border-b border-line p-1.5">
          {(["agent", "canvas", "inspector"] as const).map((pane) => (
            <button
              key={pane}
              className={cn("h-11 flex-1 rounded-md text-13 capitalize", mobilePane === pane ? "bg-soft font-medium text-ink" : "text-secondary")}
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
        <SpaceCanvas documents={documents} phone={phone} hidden={compact && mobilePane !== "canvas"} onGenerate={agent.generateFromToolbar} onRevise={() => agent.generate(true)} />
        <SpaceInspector hidden={compact && mobilePane !== "inspector"} sync={sync} onRevise={() => agent.generate(true)} />
      </div>
      <PrintDeck />
      <SpaceShortcutSheet />
      <SpaceAnnouncer />
      {/* After the canvas, so the focus it puts back on exit is the last word. */}
      <SpacePresent />
    </div>
  );
}
