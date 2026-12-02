import type { AnswerEvent } from "@/server/answerer";

export type StreamBody = {
  text?: string;
  threadId?: string;
  mode?: "new" | "regenerate" | "edit";
  messageId?: string;
};

const EVENT_TYPES: ReadonlySet<string> = new Set<AnswerEvent["type"]>(["start", "delta", "citations", "done", "error"]);

function isAnswerEvent(value: unknown): value is AnswerEvent {
  return typeof value === "object" && value !== null && "type" in value && typeof value.type === "string" && EVENT_TYPES.has(value.type);
}

/**
 * Development only: the screen's own URL can slow the words (`?pace=60`) or fail the first attempt (`?fail=after:5`).
 * A retry or a regenerate never carries `fail`, so it can succeed. Production builds send neither.
 */
function devQuery(mode: StreamBody["mode"]): string {
  if (process.env.NODE_ENV === "production") return "";
  const own = new URLSearchParams(window.location.search);
  const out = new URLSearchParams();
  const pace = own.get("pace");
  if (pace !== null && pace !== "" && Number.isFinite(Number(pace)) && Number(pace) >= 0) out.set("pace", pace);
  const fail = own.get("fail");
  if ((mode ?? "new") === "new" && fail && /^after:\d+$/.test(fail)) out.set("fail", fail);
  const text = out.toString();
  return text ? `?${text}` : "";
}

/** Streams one answer from `threads/stream`: newline-delimited JSON, one AnswerEvent per line. A 401 goes to /login like `call()`. */
export async function* streamAnswer(body: StreamBody, signal: AbortSignal): AsyncGenerator<AnswerEvent> {
  const response = await fetch(`/api/harness/threads/stream${devQuery(body.mode)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (response.status === 401) {
    window.location.href = "/login";
    throw new Error("Sign in again.");
  }
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "";
    throw new Error(message || "Request failed.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Request failed.");
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const event: unknown = JSON.parse(line);
        if (isAnswerEvent(event)) yield event;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const event: unknown = JSON.parse(buffer);
      if (isAnswerEvent(event)) yield event;
    }
  } finally {
    // Stopping early (a break or an abort) hangs up, and the server saves what it wrote as a stopped answer.
    await reader.cancel().catch(() => undefined);
  }
}
