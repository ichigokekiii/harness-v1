"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { call } from "@/api/client";
import { useToast } from "@/components/providers";
import { useMe } from "@/components/shell";
import type { DismissKey } from "@/lib/domain";
import type { ChatHome } from "@/server/chat-home";

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

const TIPS: DismissKey = "chat-tips";

/** Three first steps, shown until this account dismisses them. The server remembers it, so it stays gone on every device. */
function FirstRunTips() {
  const me = useMe();
  const client = useQueryClient();
  const toast = useToast();
  const dismiss = useMutation({
    mutationFn: () => call("/api/harness/me/dismiss", { method: "POST", body: { key: TIPS } }),
    onSuccess: async () => {
      document.getElementById("composer")?.focus();
      await client.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (error) => toast.push(error.message),
  });
  if (!me.data || me.data.dismissed.includes(TIPS) || dismiss.isSuccess) return null;
  return (
    <section aria-labelledby="first-run-title" className="rounded-xl border border-line px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="first-run-title" className="text-13 font-medium">
          Getting started
        </h2>
        <button
          className="-mr-2 inline-flex h-8 items-center rounded-full px-3 text-13 text-secondary hover:bg-soft hover:text-ink disabled:opacity-60"
          type="button"
          aria-label="Dismiss tips"
          disabled={dismiss.isPending}
          onClick={() => dismiss.mutate()}
        >
          Dismiss
        </button>
      </div>
      <ol className="mt-1 grid list-inside list-decimal gap-2 text-13 text-secondary sm:grid-cols-3">
        <li>
          <span className="font-medium text-ink">Ask</span>
          <span className="block">Type a question about your school&apos;s documents.</span>
        </li>
        <li>
          <span className="font-medium text-ink">Open a source</span>
          <span className="block">Select a number in an answer to read the page.</span>
        </li>
        <li>
          <span className="font-medium text-ink">Try Space</span>
          <span className="block">
            <Link className="underline hover:text-ink" href="/space">
              Draft slides for a lesson.
            </Link>
          </span>
        </li>
      </ol>
    </section>
  );
}

/** The first-run tips, the starter questions and the newest approved pages, under the composer on the chat home. */
export function HomeExtras({ disabled, onAsk }: { disabled: boolean; onAsk: (question: string) => void }) {
  const home = useQuery({ queryKey: ["chat-home"], queryFn: () => call<ChatHome>("/api/harness/chat/home") });
  const { starters = [], newest = [] } = home.data ?? {};
  return (
    <div className="mt-6 space-y-6 empty:hidden">
      <FirstRunTips />
      {starters.length > 0 ? (
        <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Starter questions">
          {starters.map((question) => (
            <button
              key={question}
              className="inline-flex min-h-8 max-w-full items-center rounded-full border border-line px-3.5 py-1.5 text-left text-13 text-secondary hover:bg-soft hover:text-ink disabled:opacity-60"
              type="button"
              disabled={disabled}
              onClick={() => onAsk(question)}
            >
              {question}
            </button>
          ))}
        </div>
      ) : null}
      {newest.length > 0 ? (
        <section aria-labelledby="chat-home-new">
          <h2 id="chat-home-new" className="mb-2 text-center text-13 font-medium text-secondary">
            New in your library
          </h2>
          <ul className="grid gap-2 sm:grid-cols-3">
            {newest.map((doc) => (
              <li key={doc.id} className="min-w-0">
                <Link className="block rounded-xl border border-line px-3 py-2 hover:bg-soft" href={`/library/${doc.id}`}>
                  <span className="block truncate text-13 font-medium">{doc.title}</span>
                  <span className="block text-12 text-muted">{dateFormat.format(new Date(doc.approvedAt))}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
