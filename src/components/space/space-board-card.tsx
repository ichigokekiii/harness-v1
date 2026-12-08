import Link from "next/link";
import { SlideThumb } from "@/components/space/space-thumb";
import { Badge } from "@/components/ui";
import { relativeTime } from "@/lib/dates";
import type { Board } from "@/lib/domain";
import { needsReview, slides } from "@/lib/space-slides";
import { templates } from "@/lib/space-templates";

/** One recent board as one link: its first slide, its name, how many slides it has and when it changed. `now` is when the list was read. */
export function SpaceBoardCard({ board, now }: { board: Board; now: string }) {
  const deck = slides(board.shapes);
  const first = deck[0];
  const count = `${deck.length} ${deck.length === 1 ? "slide" : "slides"}`;
  const draft = deck.some((slide) => needsReview(board.shapes, board.saved?.shapes ?? null, slide.id));
  return (
    <Link className="block h-full overflow-hidden rounded-panel border border-line bg-panel transition-colors hover:border-ink/20" href={`/space/${board.id}`}>
      <div className="border-b border-line">
        {first ? (
          <SlideThumb shapes={board.shapes} frameId={first.id} />
        ) : (
          <div className="flex aspect-video w-full items-center justify-center bg-soft" data-empty-thumb aria-hidden>
            <div className="h-1/2 w-2/3 rounded-md border border-dashed border-muted/50" />
          </div>
        )}
      </div>
      <div className="px-3.5 py-3">
        <p className="truncate text-14 font-medium">{board.title}</p>
        <p className="mt-0.5 text-12 text-muted">{board.templateId ? `${templates[board.templateId].name} template, ${count}` : count}</p>
        <div className="mt-1 flex min-h-5 items-center justify-between gap-2">
          <span className="text-12 text-muted">{relativeTime(board.updatedAt, now)}</span>
          {draft ? <Badge>Draft-AI</Badge> : null}
        </div>
      </div>
    </Link>
  );
}
