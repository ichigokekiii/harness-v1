"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type ComponentProps } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Citation } from "@/lib/domain";
import { remarkCitations } from "@/lib/markdown-citations";

/** react-markdown passes the hast `node` to every component; keep it off the DOM element. */
function bare<P extends { node?: unknown }>(props: P): Omit<P, "node"> {
  const rest = { ...props };
  delete rest.node;
  return rest;
}

type CitationContext = { citations: Citation[]; onOpen: (index: number) => void };
const CitationsContext = createContext<CitationContext>({ citations: [], onOpen: () => undefined });

/**
 * The numbered marker. Hover or keyboard focus shows a preview of the source (title, page, a two-line quote) from the
 * citation itself, so there is no request. It uses the native popover like the kit's RowMenu, so no overflow clips it.
 * The pointer can move onto the preview and it stays (WCAG 1.4.13): it shares the wrapper that hears the pointer leave,
 * and the marker's hit area and the preview's own edges bridge the 6 px between them. Esc or leaving closes it, keyboard
 * focus keeps it, and a click opens the rail instead.
 */
function CitationMarker({ cite, citation, onOpen }: { cite: number; citation: Citation; onOpen: (index: number) => void }) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  // A click with a pointer opens the rail. When the rail closes and gives focus back, that is not a keyboard visit, so no preview.
  const openedByPointer = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    // The preview is fixed to the viewport, so it closes when the page moves under it.
    const close = () => setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  function place(tip: HTMLElement | null) {
    const marker = anchor.current;
    if (!tip || !marker) return;
    if (!tip.matches(":popover-open")) tip.showPopover();
    const box = marker.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - tip.offsetWidth - 8))}px`;
    const below = box.bottom + 6;
    tip.style.top = below + tip.offsetHeight > window.innerHeight - 8 ? `${Math.max(8, box.top - tip.offsetHeight - 6)}px` : `${below}px`;
  }

  return (
    <span
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen((shown) => shown && Boolean(anchor.current?.matches(":focus-visible")))}
    >
      <button
        ref={anchor}
        className="relative mx-0.5 inline-flex h-[20px] min-w-[20px] -translate-y-px items-center justify-center rounded-full bg-primary px-1.5 align-middle text-11 font-semibold text-primary-ink after:absolute after:-inset-3 hover:bg-primary-hover"
        type="button"
        aria-label={`Source ${cite}, ${citation.title}, page ${citation.page}`}
        aria-describedby={open ? tipId : undefined}
        onClick={(event) => {
          openedByPointer.current = event.detail > 0;
          setOpen(false);
          onOpen(cite);
        }}
        // Focus from a click or a tap shows nothing (the click opens the rail); keyboard focus shows the preview.
        onFocus={(event) => setOpen(!openedByPointer.current && event.currentTarget.matches(":focus-visible"))}
        // Any key on the marker is a keyboard visit again.
        onKeyDown={() => {
          openedByPointer.current = false;
        }}
        onBlur={() => setOpen(false)}
      >
        {cite}
      </button>
      {open ? (
        <span
          ref={place}
          id={tipId}
          role="tooltip"
          popover="manual"
          className="fixed m-0 block w-64 max-w-[calc(100vw-16px)] overflow-visible rounded-xl bg-elevated p-3 text-left text-ink shadow-popover before:absolute before:inset-x-0 before:bottom-full before:h-1.5 after:absolute after:inset-x-0 after:top-full after:h-1.5"
        >
          <span className="block text-13 font-medium">{citation.title}</span>
          <span className="block text-12 text-muted">Page {citation.page}</span>
          <span className="mt-1.5 line-clamp-2 block text-13 leading-5 text-secondary">{citation.snippet}</span>
        </span>
      ) : null}
    </span>
  );
}

/** The sentence a marker supports, plus its numbered button. Reads the citations from context so this component keeps one identity across renders (a new one would remount the buttons and lose focus). */
function CitedSentence(props: ComponentProps<"mark"> & { node?: unknown; "data-cite"?: string | number }) {
  const { citations, onOpen } = useContext(CitationsContext);
  const { children } = props;
  const cite = Number(props["data-cite"]);
  const citation = citations[cite - 1];
  return (
    <>
      {children ? <mark className="rounded-sm bg-cite px-0.5 text-cite-ink">{children}</mark> : null}
      {citation ? <CitationMarker cite={cite} citation={citation} onOpen={onOpen} /> : null}
    </>
  );
}

const components: Components = {
  p: (props) => <p {...bare(props)} className="text-16 leading-7 [&:not(:first-child)]:mt-3" />,
  h1: (props) => <h3 {...bare(props)} className="mt-5 text-lg font-semibold first:mt-0" />,
  h2: (props) => <h3 {...bare(props)} className="mt-5 text-lg font-semibold first:mt-0" />,
  h3: (props) => <h4 {...bare(props)} className="mt-4 text-16 font-semibold first:mt-0" />,
  h4: (props) => <h4 {...bare(props)} className="mt-4 text-16 font-semibold first:mt-0" />,
  h5: (props) => <h5 {...bare(props)} className="mt-4 text-16 font-semibold first:mt-0" />,
  h6: (props) => <h5 {...bare(props)} className="mt-4 text-16 font-semibold first:mt-0" />,
  ul: (props) => <ul {...bare(props)} className="mt-3 list-disc space-y-1 pl-6 text-16 leading-7 first:mt-0" />,
  ol: (props) => <ol {...bare(props)} className="mt-3 list-decimal space-y-1 pl-6 text-16 leading-7 first:mt-0" />,
  blockquote: (props) => <blockquote {...bare(props)} className="mt-3 border-l-2 border-line pl-4 text-secondary" />,
  hr: () => <hr className="my-4 border-line" />,
  code: (props) => <code {...bare(props)} className="rounded-sm bg-soft px-1 py-0.5 font-mono text-14" />,
  pre: (props) => <pre {...bare(props)} className="mt-3 overflow-x-auto rounded-lg bg-soft p-3 text-14 [&_code]:bg-transparent [&_code]:p-0" />,
  a: ({ href, children }) =>
    href ? (
      <a className="underline underline-offset-2 hover:text-secondary" href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      // react-markdown blanks a link it will not trust, such as javascript:. Keep the words, drop the link.
      <span>{children}</span>
    ),
  table: (props) => (
    <div className="mt-3 overflow-x-auto first:mt-0">
      <table {...bare(props)} className="w-full border-collapse text-left text-15" />
    </div>
  ),
  th: (props) => <th {...bare(props)} className="border-b border-line px-3 py-2 text-14 font-semibold" />,
  td: (props) => <td {...bare(props)} className="border-b border-line px-3 py-2 align-top" />,
  // Markdown images would make the browser fetch a remote URL from document-influenced text. Drop them.
  img: () => null,
  mark: CitedSentence,
};

/** Answer markdown. No raw HTML is parsed, and unsafe link targets are dropped by react-markdown's default URL handling. */
export function ChatMarkdown({ content, citations, onOpen }: { content: string; citations: Citation[]; onOpen: (index: number) => void }) {
  return (
    <CitationsContext.Provider value={{ citations, onOpen }}>
      <ReactMarkdown remarkPlugins={[remarkGfm, [remarkCitations, { count: citations.length }]]} components={components}>
        {content}
      </ReactMarkdown>
    </CitationsContext.Provider>
  );
}
