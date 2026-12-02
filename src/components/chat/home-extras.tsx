"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { call } from "@/api/client";
import type { ChatHome } from "@/server/chat-home";

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/** The starter questions and the newest approved pages, under the composer on the chat home. Both read one request. */
export function HomeExtras({ disabled, onAsk }: { disabled: boolean; onAsk: (question: string) => void }) {
  const home = useQuery({ queryKey: ["chat-home"], queryFn: () => call<ChatHome>("/api/harness/chat/home") });
  const { starters = [], newest = [] } = home.data ?? {};
  if (starters.length === 0 && newest.length === 0) return null;
  return (
    <div className="mt-6 space-y-6">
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
              // Until the document view ships, a page opens in the library.
              <li key={doc.id} className="min-w-0">
                <Link className="block rounded-xl border border-line px-3 py-2 hover:bg-soft" href="/library">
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
