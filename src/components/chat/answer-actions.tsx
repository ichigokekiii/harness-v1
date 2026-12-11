"use client";

import { ArrowsClockwise, CaretLeft, CaretRight, Check, Copy, PencilSimple, ThumbsDown, ThumbsUp } from "@phosphor-icons/react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useToast } from "@/components/providers";
import { Button } from "@/components/ui/button";
import { focusMenuItem, menuKeys } from "@/components/ui/menu-keys";
import { feedbackReasons } from "@/lib/audit";
import { cn } from "@/lib/cn";
import type { ChatMessage, Citation, FeedbackReason } from "@/lib/domain";
import { copyWithSources } from "@/lib/markdown-citations";

const iconButton = "inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-soft hover:text-ink disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40";

/** `‹ 2/2 ›` under an answer that was regenerated. Earlier versions are read-only. */
export function VersionPager({ index, total, onChange }: { index: number; total: number; onChange: (index: number) => void }) {
  return (
    <div className="flex items-center" role="group" aria-label={`Version ${index + 1} of ${total}`}>
      <button className={iconButton} type="button" aria-label="Previous version" disabled={index === 0} onClick={() => onChange(index - 1)}>
        <CaretLeft size={14} />
      </button>
      <span className="min-w-8 text-center text-13 tabular-nums text-muted" aria-hidden>
        {index + 1}/{total}
      </span>
      <button className={iconButton} type="button" aria-label="Next version" disabled={index === total - 1} onClick={() => onChange(index + 1)}>
        <CaretRight size={14} />
      </button>
    </div>
  );
}

export type AnswerFeedback = {
  rating: "up" | "down" | undefined;
  onRate: (rating: "up" | "down" | null, reason?: FeedbackReason) => void;
  disabled: boolean;
};

/**
 * Thumbs under a saved answer. A thumbs up sends at once. A thumbs down asks for a reason first. The active thumb takes
 * the rating back. The reason picker is a native popover, so it sits in the top layer and the chat column cannot clip it.
 * While a rating is saving the thumbs are aria-disabled, not disabled: a disabled button drops the focus it holds.
 */
function FeedbackButtons({ rating, onRate, disabled }: AnswerFeedback) {
  const id = useId();
  const down = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // The menu is only in the page while it is open: the composer reads an open `[role=menu]` to let Esc close it before Esc stops a stream.
  const [open, setOpen] = useState(false);

  function place() {
    const anchor = down.current?.getBoundingClientRect();
    const panel = menu.current;
    if (!anchor || !panel) return;
    const width = panel.offsetWidth || 220;
    panel.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))}px`;
    const below = anchor.bottom + 4;
    panel.style.top = below + panel.offsetHeight > window.innerHeight - 8 ? `${Math.max(8, anchor.top - panel.offsetHeight - 4)}px` : `${below}px`;
  }

  // Shown and placed in the same frame, so it never flashes at the page corner.
  useLayoutEffect(() => {
    if (!open) return;
    menu.current?.showPopover();
    place();
    focusMenuItem(menu.current, "first");
  }, [open]);

  return (
    <>
      <button
        className={cn(iconButton, rating === "up" && "bg-soft text-ink")}
        type="button"
        aria-label="Good answer"
        aria-pressed={rating === "up"}
        title="Good answer"
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) onRate(rating === "up" ? null : "up");
        }}
      >
        <ThumbsUp size={16} weight={rating === "up" ? "fill" : "regular"} />
      </button>
      <button
        ref={down}
        className={cn(iconButton, rating === "down" && "bg-soft text-ink")}
        type="button"
        aria-label="Bad answer"
        aria-pressed={rating === "down"}
        aria-haspopup={rating === "down" ? undefined : "menu"}
        aria-expanded={rating === "down" ? undefined : open}
        title="Bad answer"
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (disabled) return;
          if (rating === "down") onRate(null);
          else setOpen(true);
        }}
      >
        <ThumbsDown size={16} weight={rating === "down" ? "fill" : "regular"} />
      </button>
      {open ? (
        <div
          ref={menu}
          id={id}
          popover="auto"
          role="menu"
          aria-label="Why was it not helpful?"
          className="fixed m-0 w-56 rounded-xl bg-elevated p-1.5 text-ink shadow-popover"
          onToggle={(event) => {
            // Esc or a click outside closed it.
            if ((event as unknown as { newState: string }).newState === "closed") setOpen(false);
          }}
          onKeyDown={(event) =>
            menuKeys(event, () => {
              down.current?.focus();
              setOpen(false);
            })
          }
        >
          {(Object.keys(feedbackReasons) as FeedbackReason[]).map((reason) => (
            <button
              key={reason}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="flex h-9 w-full items-center rounded-lg px-2.5 text-left text-14 hover:bg-soft focus-visible:bg-soft focus-visible:outline-none"
              onClick={() => {
                setOpen(false);
                down.current?.focus();
                onRate("down", reason);
              }}
            >
              {feedbackReasons[reason]}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** The row under an answer: version pager, Copy (with the sources), Regenerate, and the missing-document report. */
export function AnswerActions({
  content,
  citations,
  version,
  onRegenerate,
  regenerateDisabled,
  feedback,
  report,
}: {
  /** The body being shown, which may be an earlier version. */
  content: string;
  citations: Citation[];
  version: { index: number; total: number; onChange: (index: number) => void } | null;
  /** Only the latest body of the last answer can be regenerated. */
  onRegenerate: (() => void) | null;
  regenerateDisabled: boolean;
  /** Only the latest body of a saved, finished answer can be rated. */
  feedback: AnswerFeedback | null;
  report: { onTicket: () => void; done: boolean; pending: boolean } | null;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const toast = useToast();

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyWithSources(content, citations));
    } catch {
      toast.push("Couldn't copy the answer. Select the text and copy it instead.");
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1400);
  }

  return (
    <div className="mt-2 flex items-center gap-1">
      {version ? <VersionPager {...version} /> : null}
      <button className={iconButton} type="button" aria-label={copied ? "Copied" : "Copy answer"} title={copied ? "Copied" : "Copy"} onClick={() => void copy()}>
        {copied ? <Check size={16} /> : <Copy size={16} />}
      </button>
      {feedback ? <FeedbackButtons {...feedback} /> : null}
      {onRegenerate ? (
        <button className={iconButton} type="button" aria-label="Regenerate" title="Regenerate" disabled={regenerateDisabled} onClick={onRegenerate}>
          <ArrowsClockwise size={16} />
        </button>
      ) : null}
      {report ? (
        <button
          className="inline-flex h-8 items-center rounded-full border border-line px-3 text-13 hover:bg-soft disabled:text-muted"
          type="button"
          disabled={report.done || report.pending}
          onClick={report.onTicket}
        >
          {report.done ? "Reported to your school's admins" : "Report missing document"}
        </button>
      ) : null}
    </div>
  );
}

/** A teacher's question. A pencil on hover opens it for editing; saving replaces every message after it. */
export function QuestionBubble({
  message,
  canEdit,
  editing,
  replacesAfter,
  onEdit,
  onCancel,
  onSave,
}: {
  message: ChatMessage;
  canEdit: boolean;
  editing: boolean;
  /** Messages follow this one, so saving drops them. */
  replacesAfter: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (text: string) => void;
}) {
  if (editing) return <QuestionEditor message={message} replacesAfter={replacesAfter} onCancel={onCancel} onSave={onSave} />;
  return (
    <div className="flex items-center justify-end gap-1">
      {canEdit ? (
        <button
          className={`${iconButton} opacity-0 transition-opacity focus-visible:opacity-100 group-hover/question:opacity-100 [@media(hover:none)]:opacity-100`}
          type="button"
          title="Edit"
          onClick={onEdit}
        >
          <PencilSimple size={16} />
          <span className="sr-only">Edit message</span>
        </button>
      ) : null}
      <p className="max-w-[78%] whitespace-pre-wrap rounded-[22px] bg-bubble px-4 py-2.5 text-15 leading-6">{message.content}</p>
    </div>
  );
}

function QuestionEditor({ message, replacesAfter, onCancel, onSave }: { message: ChatMessage; replacesAfter: boolean; onCancel: () => void; onSave: (text: string) => void }) {
  const [text, setText] = useState(message.content);
  const field = useRef<HTMLTextAreaElement>(null);
  const value = text.trim();
  const ready = value.length > 0 && value !== message.content.trim();

  useEffect(() => {
    const element = field.current;
    if (!element) return;
    element.focus();
    element.setSelectionRange(element.value.length, element.value.length);
    element.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <form
      className="field-ring ml-auto w-full max-w-[640px] rounded-[22px] bg-bubble px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSave(value);
      }}
    >
      <textarea
        ref={field}
        aria-label="Edited question"
        className="block max-h-52 min-h-6 w-full resize-none bg-transparent text-15 leading-6 [field-sizing:content] focus-visible:outline-none"
        rows={1}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
          } else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <div className="mt-3 flex items-center justify-end gap-2">
        {replacesAfter ? <p className="mr-auto text-12 text-muted">Saving replaces the answers after this question.</p> : null}
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!ready}>
          Save
        </Button>
      </div>
    </form>
  );
}
