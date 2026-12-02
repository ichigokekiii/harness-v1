import { cn } from "@/lib/cn";

export function FileCard({
  title,
  detail,
  preview,
  image,
  slide,
  fit = "cover",
  compact = false,
  paper = false,
  lift = false,
  layered = false,
  faded = false,
}: {
  title: string;
  detail?: string;
  preview: string;
  image?: string;
  slide?: { kicker: string; title: string };
  fit?: "cover" | "contain";
  compact?: boolean;
  /** The preview is a page's own text: laid out as a paper page, with no placeholder lines. */
  paper?: boolean;
  /** On hover the sheet lifts and the folder darkens one step. There is no shadow at rest. */
  lift?: boolean;
  /** A second sheet peeks out behind the first (a document with more than one version). */
  layered?: boolean;
  /** A document that a newer one replaced. */
  faded?: boolean;
}) {
  const folder = lift ? "transition-colors group-hover:bg-[color-mix(in_srgb,var(--bg-soft),black_7%)] group-focus-within:bg-[color-mix(in_srgb,var(--bg-soft),black_7%)]" : "";
  return (
    <div className="group w-full min-w-0" data-sheets={layered ? 2 : 1} data-faded={faded || undefined}>
      <div className={cn("ml-2.5 rounded-t-md bg-soft", compact ? "h-2 w-10" : "h-2.5 w-14", folder, faded && "opacity-70")} aria-hidden />
      <div className={cn("rounded-xl rounded-tl-sm bg-soft", compact ? "p-1.5" : "p-2", folder, faded && "opacity-70")}>
        <div aria-hidden={paper || undefined} className={cn("relative", lift && "transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:drop-shadow-md motion-reduce:transition-none")}>
          {layered ? <div className="absolute inset-x-2 -top-1.5 h-4 rounded-t-md bg-white/80 ring-1 ring-black/5" aria-hidden /> : null}
          <div
            className={cn(
              "relative overflow-hidden rounded-md bg-white text-[#26251e]",
              !lift && "shadow-[0_1px_2px_rgb(38_37_30/8%)]",
              compact ? "h-14" : "aspect-[5/3]",
              !image && (compact ? "px-2 py-1.5" : "px-3 py-2.5"),
            )}
          >
            {slide && image ? (
              <div className="grid h-full grid-cols-[1.15fr_0.85fr] bg-[#26251e] text-white">
                <div className="flex flex-col justify-center px-3">
                  <p className="text-9 text-white/70">{slide.kicker}</p>
                  <p className="mt-1 text-14 font-semibold leading-4">{slide.title}</p>
                </div>
                <div className="h-full w-full bg-cover bg-center" style={{ backgroundImage: `url(${image})` }} aria-hidden />
              </div>
            ) : image ? (
              <div
                className={cn("h-full w-full bg-center", fit === "contain" ? "bg-contain bg-no-repeat" : "bg-cover")}
                style={{ backgroundImage: `url(${image})` }}
                aria-hidden
              />
            ) : paper ? (
              <p className={cn("leading-4", compact ? "line-clamp-4 text-10" : "line-clamp-6 text-11")}>{preview}</p>
            ) : (
              <>
                <p className={cn("line-clamp-3 font-medium leading-4", compact ? "text-10" : "text-11")}>{preview}</p>
                {compact ? null : (
                  <div className="mt-2 space-y-1.5" aria-hidden>
                    <div className="h-1 w-full rounded-full bg-black/10" />
                    <div className="h-1 w-10/12 rounded-full bg-black/10" />
                    <div className="h-1 w-7/12 rounded-full bg-black/[0.07]" />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <p className={cn("truncate px-0.5 font-medium", compact ? "mt-1.5 text-12" : "mt-2 text-13")}>{title}</p>
      {detail ? <p className="truncate px-0.5 text-12 text-muted">{detail}</p> : null}
    </div>
  );
}
