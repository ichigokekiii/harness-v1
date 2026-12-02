"use client";

import { ArrowDown, Warning, X } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { call } from "@/api/client";
import { AnswerActions, QuestionBubble } from "@/components/chat/answer-actions";
import { Composer } from "@/components/chat/composer";
import { HomeExtras } from "@/components/chat/home-extras";
import { ChatMarkdown } from "@/components/chat/markdown";
import { LIVE_ASSISTANT_ID, LIVE_USER_ID, useAnswerStream, withLiveTurn } from "@/components/chat/use-answer-stream";
import { FileCard } from "@/components/file-card";
import { useToast } from "@/components/providers";
import { Shell } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { answerFlag, canReport } from "@/lib/answer-kind";
import type { ChatMessage, FeedbackReason, Health, Thread } from "@/lib/domain";

type ThreadResponse = { thread: Thread; health: Health };
const NOT_FOUND = "Thread not found.";
const TICKET_OPEN = "A ticket for that topic is already open.";
type Citation = NonNullable<ChatMessage["citations"]>[number];

export function ChatHome() {
  return (
    <Shell>
      <ChatColumn />
    </Shell>
  );
}

export function ChatThread({ id }: { id: string }) {
  return (
    <Shell>
      <ChatColumn threadId={id} />
    </Shell>
  );
}

function ChatColumn({ threadId }: { threadId?: string }) {
  const client = useQueryClient();
  const thread = useQuery({
    queryKey: ["thread", threadId],
    enabled: Boolean(threadId),
    queryFn: () => call<ThreadResponse>(`/api/harness/threads/${threadId}`),
    // A chat that is gone (deleted) is not worth retrying.
    retry: (failures, error) => failures < 3 && error.message !== NOT_FOUND,
  });
  const health = useQuery({ queryKey: ["health"], queryFn: () => call<{ health: Health }>("/api/harness/health") });
  const [source, setSource] = useState<Citation | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const stream = useAnswerStream(threadId);
  const live = stream.turn;
  const toast = useToast();
  const ticket = useMutation({
    mutationFn: () => call(`/api/harness/threads/${threadId}/ticket`, { method: "POST", body: {} }),
    onSuccess: () => toast.push("Sent to your school's admins"),
    onError: (error) => toast.push(error.message === TICKET_OPEN ? "Your school's admins already have this topic." : "Couldn't send the report. Try again."),
  });
  const rate = useMutation({
    mutationFn: (input: { messageId: string; rating: "up" | "down" | null; reason?: FeedbackReason }) =>
      call(`/api/harness/threads/${threadId}/messages/${input.messageId}/feedback`, { method: "POST", body: { rating: input.rating, reason: input.reason } }),
    // The thumb answers the click at once; a failed save puts the old one back.
    onMutate: async (input) => {
      await client.cancelQueries({ queryKey: ["thread", threadId] });
      const previous = client.getQueryData<ThreadResponse>(["thread", threadId]);
      client.setQueryData<ThreadResponse>(["thread", threadId], (data) =>
        data
          ? {
              ...data,
              thread: {
                ...data.thread,
                messages: data.thread.messages.map((message) =>
                  message.id === input.messageId ? { ...message, feedback: input.rating ?? undefined, reason: input.rating === "down" ? input.reason : undefined } : message,
                ),
              },
            }
          : data,
      );
      return { previous };
    },
    onSuccess: (_data, input) => toast.push(input.rating ? "Thanks. Your school's admins see this." : "Rating removed."),
    onError: (_error, _input, context) => {
      if (context?.previous) client.setQueryData(["thread", threadId], context.previous);
      toast.push("Couldn't save your rating. Try again.");
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["thread", threadId] }),
  });
  const offline = useMutation({
    mutationFn: (model: "up" | "down") => call("/api/harness/health", { method: "PUT", body: { model } }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["health"] });
      await client.invalidateQueries({ queryKey: ["thread", threadId] });
    },
  });

  const modelDown = (thread.data?.health.model ?? health.data?.health.model) === "down";
  const empty = !threadId && !live;
  const messages = withLiveTurn(thread.data?.thread.messages ?? [], live);
  const { ref: scrollRef, away, onScroll, follow, jump } = useFollow(threadId, messages, live?.text.length ?? 0, stream.streaming);

  // Another chat on the same screen starts without an open editor.
  const [editedThread, setEditedThread] = useState(threadId);
  if (editedThread !== threadId) {
    setEditedThread(threadId);
    setEditingId(null);
  }

  function closeEditor() {
    setEditingId(null);
    document.getElementById("composer")?.focus();
  }

  /** Up arrow in an empty composer: the last question this chat has saved opens for editing. */
  function editLast() {
    if (!threadId || stream.busy) return;
    const lastQuestion = messages.findLast((message) => message.role === "user" && message.id !== LIVE_USER_ID);
    if (lastQuestion) setEditingId(lastQuestion.id);
  }

  function openSource(citation: Citation) {
    setSource(citation);
    void call("/api/harness/activity/open", { method: "POST", body: { title: citation.title, docId: citation.docId, page: citation.page } });
  }

  const composer = (
    <Composer
      streaming={stream.streaming}
      busy={stream.busy}
      modelDown={modelDown}
      onToggleModel={() => offline.mutate(modelDown ? "up" : "down")}
      onSubmit={(value) => {
        follow();
        void stream.send(value);
      }}
      onStop={stream.stop}
      onEditLast={editLast}
      autoFocus={empty}
    />
  );

  const body = (
    <ThreadBody
      messages={messages}
      onCite={openSource}
      onTicket={() => ticket.mutate()}
      ticketDone={ticket.isSuccess || ticket.error?.message === TICKET_OPEN}
      ticketPending={ticket.isPending}
      onRate={(message, rating, reason) => rate.mutate({ messageId: message.id, rating, reason })}
      ratePending={rate.isPending}
      busy={stream.busy}
      canEdit={Boolean(threadId) && !stream.busy}
      editingId={editingId}
      onEdit={setEditingId}
      onCancelEdit={closeEditor}
      onSaveEdit={(message, text) => {
        setEditingId(null);
        follow();
        void stream.edit(message, text);
      }}
      onAgain={(message) => {
        follow();
        void stream.again(message);
      }}
    />
  );

  return (
    <div className="flex h-[calc(100dvh-48px)] min-w-0 md:h-dvh">
      <section className="relative flex min-w-0 flex-1 flex-col">
        <header className="hidden h-[52px] shrink-0 items-center px-5 md:flex">
          <p className="truncate text-15 text-ink">{thread.data?.thread.title ?? ""}</p>
        </header>

        {empty ? (
          <div className="flex flex-1 flex-col items-center justify-center px-4 pb-[12vh]">
            <div className="w-full max-w-[768px]">
              <h1 className="mb-7 text-balance text-center text-2xl font-semibold tracking-[-0.02em]">What are we teaching today?</h1>
              {modelDown ? <OfflineNote onRestore={() => offline.mutate("up")} /> : null}
              {composer}
              <HomeExtras
                disabled={stream.busy}
                onAsk={(question) => {
                  follow();
                  void stream.send(question);
                }}
              />
            </div>
          </div>
        ) : (
          <>
            {modelDown ? <DegradedBanner /> : null}
            <div className="relative min-h-0 flex-1">
              <div ref={scrollRef} className="h-full overflow-y-auto" onScroll={onScroll}>
                <div className="mx-auto w-full max-w-[768px] px-4 pb-10 pt-4 md:px-6">
                  {!threadId ? body : thread.isLoading ? <ThreadSkeleton /> : thread.isError ? (
                    <p className="py-10 text-center text-14 text-danger">
                      {thread.error.message === NOT_FOUND ? "This chat does not exist. It may have been deleted." : "This chat could not load. Refresh to try again."}
                    </p>
                  ) : (
                    body
                  )}
                  {messages.length > 0 ? <p className="pt-10 text-center text-12 text-muted">Answers stay inside approved documents.</p> : null}
                </div>
              </div>
              {away ? (
                <button
                  className="absolute bottom-3 left-1/2 inline-flex size-9 -translate-x-1/2 items-center justify-center rounded-full bg-panel text-ink shadow-pop hover:bg-soft"
                  type="button"
                  aria-label="Scroll to the latest message"
                  onClick={jump}
                >
                  <ArrowDown size={16} weight="bold" />
                </button>
              ) : null}
            </div>
            <div className="shrink-0 bg-root px-4 pb-4 md:px-6">
              <div className="mx-auto w-full max-w-[768px]">
                {composer}
              </div>
            </div>
          </>
        )}
      </section>
      {source ? <SourceRail citation={source} onClose={() => setSource(null)} /> : null}
    </div>
  );
}

/**
 * Keeps the newest words in view while an answer is written, until the reader scrolls up. `away` then shows the jump pill.
 * `follow()` is for a new question or a regenerate, which always start at the bottom.
 */
function useFollow(threadId: string | undefined, messages: ChatMessage[], textLength: number, streaming: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  // A saved chat opens where it always did. Following starts with a question the reader just sent.
  const following = useRef(false);
  const [away, setAway] = useState(false);
  const reduceMotion = useReducedMotion();

  const lastThread = useRef(threadId);

  useLayoutEffect(() => {
    // Another chat on the same screen starts fresh (`away` only shows during a stream, which the switch aborted).
    if (lastThread.current !== threadId) {
      lastThread.current = threadId;
      following.current = false;
    }
    const element = ref.current;
    if (following.current && element) element.scrollTop = element.scrollHeight;
  }, [threadId, messages.length, textLength, streaming]);

  return {
    ref,
    away: away && streaming,
    onScroll() {
      const element = ref.current;
      if (!element) return;
      const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
      following.current = atBottom;
      setAway(!atBottom);
    },
    follow() {
      following.current = true;
      setAway(false);
    },
    jump() {
      const element = ref.current;
      following.current = true;
      setAway(false);
      element?.scrollTo({ top: element.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
    },
  };
}

/** Above a chat while the model is down: answers are the matching passages only. The composer's model menu turns it back on. */
function DegradedBanner() {
  return (
    <div className="shrink-0 px-4 md:px-6">
      <p className="mx-auto flex w-full max-w-[768px] items-center gap-2 rounded-lg bg-soft px-3 py-2 text-13 text-secondary" role="status">
        <Warning size={14} className="shrink-0 text-warning" weight="fill" />
        <span>The local model is offline. Showing matching passages only.</span>
      </p>
    </div>
  );
}

function OfflineNote({ onRestore }: { onRestore: () => void }) {
  return (
    <p className="mx-auto mb-3 flex w-fit items-center gap-2 rounded-full bg-soft px-3 py-1.5 text-13 text-secondary" role="status">
      <Warning size={14} className="text-warning" weight="fill" />
      Search only, model offline
      <button className="font-medium text-ink underline underline-offset-2" type="button" onClick={onRestore}>
        Turn it back on
      </button>
    </p>
  );
}

function ThreadSkeleton() {
  return (
    <div className="space-y-6 pt-6" role="status" aria-label="Loading the chat">
      <div className="ml-auto h-11 w-1/2 animate-pulse rounded-[22px] bg-soft" />
      <div className="space-y-2.5">
        <div className="h-4 w-11/12 animate-pulse rounded bg-soft" />
        <div className="h-4 w-4/5 animate-pulse rounded bg-soft" />
        <div className="h-4 w-2/3 animate-pulse rounded bg-soft" />
      </div>
    </div>
  );
}

function ThreadBody({
  messages,
  onCite,
  onTicket,
  ticketDone,
  ticketPending,
  onRate,
  ratePending,
  busy,
  canEdit,
  editingId,
  onEdit,
  onCancelEdit,
  onSaveEdit,
  onAgain,
}: {
  messages: ChatMessage[];
  onCite: (citation: Citation) => void;
  onTicket: () => void;
  ticketDone: boolean;
  ticketPending: boolean;
  onRate: (message: ChatMessage, rating: "up" | "down" | null, reason?: FeedbackReason) => void;
  ratePending: boolean;
  busy: boolean;
  canEdit: boolean;
  editingId: string | null;
  onEdit: (id: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (message: ChatMessage, text: string) => void;
  onAgain: (message: ChatMessage) => void;
}) {
  // A sent question is shown at once and saved later under another id: seen by its text, it does not animate in twice.
  const keyOf = (message: ChatMessage) => (message.role === "user" ? `user:${message.content}` : message.id);
  const [seen] = useState(() => new Set(messages.map(keyOf)));
  const reduceMotion = useReducedMotion();
  const last = messages.at(-1);

  useEffect(() => {
    for (const message of messages) seen.add(keyOf(message));
  }, [messages, seen]);

  return (
    <div className="space-y-8 pt-6">
      {messages.map((message, index) => {
        // An answer that is still being written appears without the entrance, so it does not blink when its id arrives.
        const isNew = !seen.has(keyOf(message)) && message.status !== "streaming";
        const entrance = reduceMotion
          ? {}
          : {
              initial: isNew ? { opacity: 0, y: 8 } : false,
              animate: { opacity: 1, y: 0 },
              transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] as const },
            };
        return message.role === "user" ? (
          <motion.article key={message.id} className="group/question" {...entrance}>
            <QuestionBubble
              message={message}
              canEdit={canEdit && message.id !== LIVE_USER_ID}
              editing={editingId === message.id}
              replacesAfter={index < messages.length - 1}
              onEdit={() => onEdit(message.id)}
              onCancel={onCancelEdit}
              onSave={(text) => onSaveEdit(message, text)}
            />
          </motion.article>
        ) : (
          <motion.div key={message.id} {...entrance}>
            <AssistantTurn
              message={message}
              latest={message === last}
              busy={busy}
              onAgain={() => onAgain(message)}
              onCite={onCite}
              onTicket={onTicket}
              ticketDone={ticketDone}
              ticketPending={ticketPending}
              onRate={(rating, reason) => onRate(message, rating, reason)}
              ratePending={ratePending}
            />
          </motion.div>
        );
      })}
    </div>
  );
}

function AssistantTurn({
  message,
  latest,
  busy,
  onAgain,
  onCite,
  onTicket,
  ticketDone,
  ticketPending,
  onRate,
  ratePending,
}: {
  message: ChatMessage;
  latest: boolean;
  busy: boolean;
  onAgain: () => void;
  onCite: (citation: Citation) => void;
  onTicket: () => void;
  ticketDone: boolean;
  ticketPending: boolean;
  onRate: (rating: "up" | "down" | null, reason?: FeedbackReason) => void;
  ratePending: boolean;
}) {
  const earlier = message.earlier ?? [];
  const total = earlier.length + 1;
  // A new version (a regenerate settled) shows the latest again.
  const versionKey = `${message.id}:${message.createdAt}:${total}`;
  const [picked, setPicked] = useState<{ key: string; index: number } | null>(null);
  const index = picked?.key === versionKey ? Math.min(picked.index, total - 1) : total - 1;
  const viewingLatest = index === total - 1;
  // An earlier version is read-only: its body, sources and state, nothing to act on.
  const shown = viewingLatest
    ? { content: message.content, kind: message.kind, citations: message.citations ?? [], status: message.status ?? "done" }
    : { content: earlier[index]?.content ?? "", kind: earlier[index]?.kind, citations: earlier[index]?.citations ?? [], status: earlier[index]?.status ?? "done" };
  const citations = shown.citations;
  const status = shown.status;
  const writing = status === "streaming";
  // A cut-off answer lists only the sources its words already reached.
  const cards = writing ? [] : status === "done" ? citations : citations.filter((_citation, position) => shown.content.includes(`⟦${position + 1}⟧`));
  const openCitation = (position: number) => {
    const citation = citations[position - 1];
    if (citation) onCite(citation);
  };
  const flag = answerFlag(shown.kind);
  const saved = message.id !== LIVE_ASSISTANT_ID;

  return (
    <article className="group" aria-busy={writing || undefined}>
      {flag ? (
        <p className="mb-2 flex items-center gap-1.5 text-13 font-medium text-warning">
          <Warning size={14} weight="fill" />
          {flag}
        </p>
      ) : null}
      {writing && !shown.content ? (
        <p className="animate-pulse text-15 text-muted" role="status">
          Searching the library
        </p>
      ) : (
        <ChatMarkdown content={shown.content} citations={citations} onOpen={openCitation} />
      )}
      {citations
        .filter((citation) => citation.status === "superseded" && citation.note)
        .map((citation) => (
          <p key={citation.id} className="mt-2 text-14 text-secondary">
            {citation.note}
          </p>
        ))}
      {cards.length ? (
        <div className="mt-4 flex flex-wrap gap-3">
          {cards.map((citation) => (
            <button
              key={citation.id}
              className="w-[210px] max-w-full text-left"
              type="button"
              onClick={() => onCite(citation)}
            >
              <FileCard title={citation.title} detail={`Page ${citation.page}`} preview={citation.snippet} />
            </button>
          ))}
        </div>
      ) : null}
      {status === "stopped" ? (
        <div className="mt-3 flex items-center gap-3">
          <p className="text-13 text-muted">Stopped</p>
          {latest && viewingLatest ? (
            <Button variant="secondary" size="sm" disabled={busy} onClick={onAgain}>
              Regenerate
            </Button>
          ) : null}
        </div>
      ) : null}
      {status === "error" ? (
        <p className="mt-3 text-14 text-danger" role="alert">
          Something went wrong.{" "}
          {latest ? (
            <button className="font-medium underline underline-offset-2 disabled:opacity-60" type="button" disabled={busy} onClick={onAgain}>
              Retry
            </button>
          ) : null}
          {latest ? "." : null}
        </p>
      ) : null}
      {!writing ? (
        <AnswerActions
          content={shown.content}
          citations={citations}
          version={total > 1 ? { index, total, onChange: (next) => setPicked({ key: versionKey, index: next }) } : null}
          onRegenerate={latest && viewingLatest && saved && status === "done" ? onAgain : null}
          regenerateDisabled={busy}
          feedback={viewingLatest && saved && status === "done" ? { rating: message.feedback, onRate, disabled: ratePending } : null}
          report={viewingLatest && canReport(shown.kind) ? { onTicket, done: ticketDone, pending: ticketPending } : null}
        />
      ) : null}
    </article>
  );
}

function SourceRail({ citation, onClose }: { citation: Citation; onClose: () => void }) {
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

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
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
        if (overlay && event.key === "Tab") {
          event.preventDefault();
          closeRef.current?.focus();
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
        <p className="mt-0.5 text-13 text-muted">Page {citation.page}</p>
        {citation.note ? <p className="mt-3 text-14 leading-6 text-secondary">{citation.note}</p> : null}
        <article className="relative mt-5 min-h-[480px] rounded-lg bg-white px-7 py-8 text-13 leading-6 text-[#26251e] shadow-[0_1px_2px_rgb(38_37_30/8%),0_8px_24px_-12px_rgb(38_37_30/25%)] ring-1 ring-black/5">
          <p className="text-11 font-medium text-[#67665f]">Page {citation.page}</p>
          <p className="mt-6 font-medium">{citation.title}</p>
          <div className="mt-4 space-y-2" aria-hidden>
            <div className="h-2 w-full rounded bg-black/[0.06]" />
            <div className="h-2 w-11/12 rounded bg-black/[0.06]" />
            <div className="h-2 w-4/5 rounded bg-black/[0.06]" />
          </div>
          <mark className="block rounded-sm border border-cite-ink/30 bg-cite px-2 py-2 text-cite-ink" style={{ marginTop: citation.highlightTop }}>
            {citation.snippet}
          </mark>
          <div className="mt-4 space-y-2" aria-hidden>
            <div className="h-2 w-full rounded bg-black/[0.06]" />
            <div className="h-2 w-3/4 rounded bg-black/[0.06]" />
          </div>
        </article>
      </div>
    </motion.aside>
  );
}
