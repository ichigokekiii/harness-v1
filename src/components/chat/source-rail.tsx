"use client";

import { CaretLeft, CaretRight, X } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { call } from "@/api/client";
import { Button, buttonClass } from "@/components/ui/button";
import type { Citation, LibraryDocument } from "@/lib/domain";

type DocumentRead = { document: LibraryDocument; pages: string[]; citedBy: { threadId: string; title: string }[] };

/** A page's text. On the cited page the matched passage is shaded, the only yellow in the rail. */
function PageText({ text, snippet, matched }: { text: string; snippet: string; matched: boolean }) {
  const at = matched ? text.indexOf(snippet) : -1;
  if (at < 0) return <p className="mt-4 whitespace-pre-line">{text}</p>;
  return (
    <p className="mt-4 whitespace-pre-line">
      {text.slice(0, at)}
      <mark className="rounded-sm bg-cite px-0.5 text-cite-ink">{snippet}</mark>
      {text.slice(at + snippet.length)}
    </p>
  );
}

export function SourceRail({ citation, onClose }: { citation: Citation; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();
  const overlay = useSyncExternalStore(
    (onStoreChange) => {
      const media = window.matchMedia("(max-width: 1023px)");
      media.addEventListener("change", onStoreChange);
      return () => media.removeEventListener("change", onStoreChange);
    },
    () => window.matchMedia("(max-width: 1023px)").matches,
    () => false,
  );
  // The page being read. A different citation starts on its own page again.
  const [view, setView] = useState({ id: citation.id, page: citation.page });
  const page = view.id === citation.id ? view.page : citation.page;
  const goTo = (next: number) => setView({ id: citation.id, page: next });
  // The page text is fetched once per document. The answer already holds title, page and quote, so the rail opens at once.
  const document_ = useQuery({
    queryKey: ["library-doc", citation.docId],
    queryFn: () => call<DocumentRead>(`/api/harness/library/${citation.docId}`),
    staleTime: 60_000,
  });
  const pages = document_.data?.pages ?? [];
  const total = pages.length;
  const text = pages[page - 1];

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // Esc in a dialog above the rail (the palette, the help sheet) is that dialog's own.
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <motion.aside
      className="fixed inset-0 z-30 flex flex-col bg-panel shadow-popover lg:static lg:w-[440px] lg:shrink-0 lg:border-l lg:border-line lg:shadow-none"
      data-mp-def="source-rail"
      data-mp-id={`source-${citation.id}`}
      role="dialog"
      aria-modal={overlay || undefined}
      aria-label="Source"
      initial={reduceMotion ? false : { opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
        // A modal sheet keeps Tab inside it: past the last control it wraps to the first, and back.
        if (!overlay || event.key !== "Tab") return;
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]")];
        const first = items[0];
        const last = items.at(-1);
        if (!first || !last) return;
        const at = document.activeElement;
        if (event.shiftKey ? at === first : at === last) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (!(at instanceof HTMLElement) || !items.includes(at)) {
          event.preventDefault();
          first.focus();
        }
      }}
    >
      <div className="flex h-[52px] shrink-0 items-center justify-between pl-5 pr-2">
        <h2 className="text-15 font-medium">Sources</h2>
        <button ref={closeRef} className="inline-flex size-9 items-center justify-center rounded-lg text-secondary hover:bg-soft hover:text-ink" type="button" aria-label="Close sources" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
        <p className="text-15 font-medium">{citation.title}</p>
        <div className="mt-2 flex items-center gap-2">
          <Button variant="secondary" size="sm" className="size-8 px-0" aria-label="Previous page" disabled={total === 0 || page <= 1} onClick={() => goTo(page - 1)}>
            <CaretLeft size={14} />
          </Button>
          <p className="min-w-[88px] text-center text-13 text-muted" aria-live="polite">
            {total > 0 ? `Page ${page} of ${total}` : `Page ${page}`}
          </p>
          <Button variant="secondary" size="sm" className="size-8 px-0" aria-label="Next page" disabled={total === 0 || page >= total} onClick={() => goTo(page + 1)}>
            <CaretRight size={14} />
          </Button>
          <Link className={buttonClass("secondary", "sm", "ml-auto")} href={`/library/${citation.docId}`}>
            Open document
          </Link>
        </div>
        {citation.note ? <p className="mt-3 text-14 leading-6 text-secondary">{citation.note}</p> : null}
        <article className="relative mt-5 min-h-[360px] rounded-lg bg-white px-7 py-8 text-13 leading-6 text-[#26251e] shadow-[0_1px_2px_rgb(38_37_30/8%),0_8px_24px_-12px_rgb(38_37_30/25%)] ring-1 ring-black/5">
          <p className="text-11 font-medium text-[#67665f]">Page {page}</p>
          <p className="mt-6 font-medium">{citation.title}</p>
          {text !== undefined ? (
            <PageText text={text} snippet={citation.snippet} matched={page === citation.page} />
          ) : page === citation.page ? (
            // Until the page text arrives, or if it cannot be read, the matched passage stands on its own.
            <PageText text={citation.snippet} snippet={citation.snippet} matched />
          ) : null}
        </article>
        <div className="mt-4 rounded-lg bg-soft p-3">
          <p className="text-12 font-medium text-muted">Matched passage</p>
          <p className="mt-1 text-14 leading-6">{citation.snippet}</p>
          <p className="mt-1 text-12 text-muted">Page {citation.page}</p>
        </div>
      </div>
      <p className="shrink-0 border-t border-line px-5 py-3 text-12 text-muted">Answers stay inside approved documents</p>
    </motion.aside>
  );
}
