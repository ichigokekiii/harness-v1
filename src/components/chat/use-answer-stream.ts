"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "@/api/client";
import { streamAnswer, type StreamBody } from "@/api/stream";
import { useToast } from "@/components/providers";
import type { AnswerKind, AnswerVersion, ChatMessage, Citation, Health, Thread } from "@/lib/domain";

type ThreadResponse = { thread: Thread; health: Health };

/**
 * The answer being written on this screen. It lives here, not in the query cache, until the server has saved it:
 * a new thread is not saved before its answer ends, and a stopped answer is saved a moment after the hang-up.
 */
export type LiveTurn = {
  question: string;
  threadId: string | null;
  /** Known once the stream starts. A turn without one was never saved by the server. */
  messageId: string | null;
  status: "pending" | "streaming" | "done" | "stopped" | "error";
  text: string;
  citations: Citation[];
  kind?: AnswerKind;
  source?: "sample" | "live";
  createdAt: string;
  final?: ChatMessage;
  /** The turn ended and the saved copy has not been read back yet. */
  settling: boolean;
  /** Set when this turn rewrites a user message: the id of that message. Everything after it is replaced by this turn. */
  editing?: string;
  /** For a regenerate: when the answer being rewritten was made, so its body counts as an earlier version until the saved copy replaces it. */
  replaces?: string;
};

export const LIVE_USER_ID = "live-user";
export const LIVE_ASSISTANT_ID = "live-assistant";

/**
 * The live turn as the messages it stands for. An answer that already exists in the thread (regenerate) is replaced in
 * place. An edit replaces its user message and everything after it.
 */
export function withLiveTurn(messages: ChatMessage[], turn: LiveTurn | null): ChatMessage[] {
  if (!turn) return messages;
  const status = turn.status === "pending" || turn.status === "streaming" ? "streaming" : turn.status;
  const assistant: ChatMessage = turn.final
    ? { ...turn.final, status: "done" }
    : { id: turn.messageId ?? LIVE_ASSISTANT_ID, role: "assistant", kind: turn.kind ?? "grounded", content: turn.text, createdAt: turn.createdAt, citations: turn.citations, source: turn.source ?? "sample", status };
  if (turn.editing) {
    const edited = messages.findIndex((message) => message.id === turn.editing);
    const original = messages[edited];
    if (original) return [...messages.slice(0, edited), { ...original, content: turn.question }, assistant];
  }
  const at = messages.findIndex((message) => message.id === assistant.id);
  if (at >= 0) {
    return messages.map((message, index) => {
      if (index !== at) return message;
      // The saved copy still holds the old body as the answer. Until it is read back, that body is the newest earlier version.
      const old: AnswerVersion[] = turn.replaces === message.createdAt && message.status !== "error"
        ? [{ content: message.content, kind: message.kind ?? "grounded", citations: message.citations ?? [], status: message.status ?? "done", createdAt: message.createdAt }]
        : [];
      const earlier = [...(message.earlier ?? []), ...old];
      return { ...message, ...assistant, earlier: earlier.length > 0 ? earlier : undefined };
    });
  }
  return [...messages, { id: LIVE_USER_ID, role: "user", content: turn.question, createdAt: turn.createdAt }, assistant];
}

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

type Plan = {
  question: string;
  body: StreamBody;
  /** The answer being rewritten, when this is a regenerate. */
  rewriting?: ChatMessage;
  /** The user message being rewritten, when this is an edit. */
  editing?: ChatMessage;
};

export function useAnswerStream(threadId: string | undefined) {
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [turn, setTurn] = useState<LiveTurn | null>(null);
  const controller = useRef<AbortController | null>(null);
  const alive = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      // Leaving the screen hangs up: the server saves what it wrote as a stopped answer.
      alive.current = false;
      controller.current?.abort();
    };
  }, []);

  useEffect(
    () => () => {
      // The same screen now shows another chat.
      controller.current?.abort();
      // Drop it too, so the aborted run is no longer current and cannot settle onto the new chat.
      controller.current = null;
      setTurn(null);
    },
    [threadId],
  );

  const run = useCallback(
    async (plan: Plan) => {
      controller.current?.abort();
      const own = new AbortController();
      controller.current = own;
      const current = () => alive.current && controller.current === own;
      let state: LiveTurn = {
        question: plan.question,
        threadId: threadId ?? null,
        messageId: plan.rewriting?.id ?? null,
        status: "pending",
        text: "",
        citations: [],
        createdAt: new Date().toISOString(),
        settling: false,
        editing: plan.editing?.id,
        replaces: plan.rewriting?.createdAt,
      };
      const commit = (next: LiveTurn) => {
        state = next;
        if (current()) setTurn(next);
      };
      commit(state);
      let started = false;

      try {
        for await (const event of streamAnswer(plan.body, own.signal)) {
          switch (event.type) {
            case "start":
              started = true;
              commit({ ...state, status: "streaming", threadId: event.threadId, messageId: event.messageId, kind: event.kind, source: event.source });
              break;
            case "citations":
              commit({ ...state, citations: event.citations });
              break;
            case "delta":
              commit({ ...state, text: state.text + event.text });
              break;
            case "done":
              commit({ ...state, status: "done", final: event.message });
              break;
            case "error":
              commit({ ...state, status: "error" });
              break;
            default: {
              const unhandled: never = event;
              throw new Error(`Unhandled answer event: ${JSON.stringify(unhandled)}`);
            }
          }
        }
      } catch {
        // An abort is a Stop (or leaving the screen). Anything else is an error, and the partial text stays.
      }
      if (!current()) return;
      if (state.status === "pending" || state.status === "streaming") commit({ ...state, status: own.signal.aborted ? "stopped" : "error" });

      const { messageId, threadId: savedThread } = state;
      if (!started || !messageId || !savedThread) {
        // The server never started this answer, so nothing was saved. Rewriting keeps the old one as it was.
        if (plan.rewriting || plan.editing) {
          setTurn(null);
          if (state.status === "error") toast.push(plan.editing ? "Couldn't save that edit. Try again." : "Couldn't regenerate that answer. Try again.");
        }
        return;
      }

      commit({ ...state, settling: true });
      // The server saves right after the stream closes, and a Stop is saved after the hang-up arrives. Read it back.
      let saved: ThreadResponse | null = null;
      for (let attempt = 0; attempt < 25 && !saved && current(); attempt += 1) {
        try {
          const data = await call<ThreadResponse>(`/api/harness/threads/${savedThread}`);
          const message = data.thread.messages.find((item) => item.id === messageId);
          if (message && message.status !== "streaming" && message.createdAt !== plan.rewriting?.createdAt) saved = data;
        } catch {
          // Not saved yet.
        }
        if (!saved) await wait(80);
      }
      if (!current()) return;
      await client.invalidateQueries({ queryKey: ["threads"] });
      if (saved) client.setQueryData(["thread", savedThread], saved);
      else await client.invalidateQueries({ queryKey: ["thread", savedThread] });
      if (!current()) return;
      if (!threadId) {
        router.push(`/chat/${savedThread}${window.location.search}`);
        return;
      }
      if (saved) setTurn(null);
      else commit({ ...state, settling: false });
    },
    [client, router, threadId, toast],
  );

  const send = useCallback(
    (question: string) => run({ question, body: { text: question, ...(threadId ? { threadId } : {}) } }),
    [run, threadId],
  );

  /** Writes the stopped or failed answer again. A turn the server never saw is asked again as a new question. */
  const again = useCallback(
    (message: ChatMessage) => {
      if (turn && turn.messageId === null) return send(turn.question);
      if (!threadId) return Promise.resolve();
      return run({ question: "", body: { threadId, mode: "regenerate", messageId: message.id }, rewriting: message });
    },
    [run, send, threadId, turn],
  );

  /** Replaces a question and everything after it with a new answer. */
  const edit = useCallback(
    (message: ChatMessage, text: string) => {
      if (!threadId) return Promise.resolve();
      return run({ question: text, body: { text, threadId, mode: "edit", messageId: message.id }, editing: message });
    },
    [run, threadId],
  );

  const stop = useCallback(() => controller.current?.abort(), []);
  const busy = turn !== null && (turn.status === "pending" || turn.status === "streaming" || turn.settling);

  return { turn, busy, streaming: turn?.status === "pending" || turn?.status === "streaming", send, again, edit, stop };
}
