import { expect, test, type Page } from "@playwright/test";
import { login, reset } from "./helpers";

type StreamEvent = { type: string; threadId?: string; messageId?: string; text?: string; message?: { id?: string; content?: string; status?: string } };

/** Reads threads/stream with fetch and a reader, the way the chat screen will, and stamps each event with its arrival time. */
async function readStream(page: Page, body: unknown, query = "") {
  return page.evaluate(
    async ([payload, search]) => {
      const began = performance.now();
      const response = await fetch(`/api/harness/threads/stream${search}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      const events: { event: StreamEvent; at: number }[] = [];
      let buffer = "";
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines.filter(Boolean)) events.push({ event: JSON.parse(line) as StreamEvent, at: performance.now() - began });
      }
      return { status: response.status, type: response.headers.get("content-type"), events };
    },
    [body, query] as const,
  );
}

async function api<T = unknown>(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async ([m, p, b]) => {
      const response = await fetch(`/api/harness/${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) });
      const text = await response.text();
      return { status: response.status, data: (text ? JSON.parse(text) : {}) as T };
    },
    [method, path, body] as const,
  );
}

type ThreadRead = { thread: { messages: { role: string; content: string; status?: string; kind?: string }[] } };
type AuditRead = { events: { meta?: { kind: string; messageId?: string } }[] };
const ecosystems = "What should Grade 7 study about ecosystems?";

test.describe("chat", () => {
  test.beforeEach(async ({ page }) => {
    await reset(page);
  });

  test.describe("Markdown", () => {
    test("a seeded answer with a table renders as a table", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      const table = page.getByRole("table");
      await expect(table).toBeVisible();
      await expect(table.getByRole("row")).toHaveCount(3);
      await expect(table.getByRole("columnheader")).toHaveText(["Role", "Example"]);
      // The citation look is unchanged: highlighted sentences, numbered marker buttons, no marker text left over.
      await expect(page.locator("mark")).toHaveCount(2);
      await expect(page.getByRole("button", { name: /^Source \d, / })).toHaveCount(2);
      await expect(page.locator("article").filter({ hasText: "Grade 7 Ecosystems (sample) says" }).first()).not.toContainText("⟦");
    });

    test("an out of range marker renders as plain text", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-markdown-test");
      await expect(page.getByText("⟦9⟧")).toBeVisible();
      await expect(page.getByRole("button", { name: /Source 9/ })).toHaveCount(0);
    });

    test("hostile markdown stays inert", async ({ page }) => {
      await login(page, "faculty");
      const requested: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("x.test")) requested.push(request.url());
      });
      await page.goto("/chat/thread-markdown-test");
      const answer = page.locator("article").filter({ hasText: "Here is the answer." });
      await expect(answer).toBeVisible();
      await page.getByText("click", { exact: true }).click();
      expect(await page.evaluate(() => (window as unknown as { __x?: number }).__x)).toBeUndefined();
      await expect(answer.locator("img, script")).toHaveCount(0);
      await expect(answer).toContainText("<script>window.__x=1</script>");
      await expect(answer.locator("a[href^='javascript']")).toHaveCount(0);
      // Image syntax is dropped, so no remote fetch can start from answer text.
      await expect(answer).toContainText("This marker has no source.");
      expect(requested).toEqual([]);
    });
  });

  test.describe("Streaming API", () => {
    test("the stream sends events in order and the first delta comes quickly", async ({ page }) => {
      await login(page, "faculty");
      const result = await readStream(page, { text: ecosystems });
      expect(result.status).toBe(200);
      expect(result.type).toContain("application/x-ndjson");
      const types = result.events.map((item) => item.event.type);
      expect(types.slice(0, 2)).toEqual(["start", "citations"]);
      expect(types.at(-1)).toBe("done");
      expect(types.slice(2, -1).every((type) => type === "delta")).toBe(true);
      const first = result.events.find((item) => item.event.type === "delta");
      expect(first?.at).toBeLessThan(1000);
      // Deltas arrive spread over time, not in one buffered burst.
      const last = result.events.filter((item) => item.event.type === "delta").at(-1);
      expect((last?.at ?? 0) - (first?.at ?? 0)).toBeGreaterThan(20);
      const text = result.events.map((item) => (item.event.type === "delta" ? item.event.text : "")).join("");
      expect(text).toContain("Grade 7 Ecosystems (sample) says");
      expect(result.events.at(-1)?.event.message?.content).toBe(text);
    });

    // An existing thread, and a new one that the first stream has not saved yet.
    for (const [label, question] of [["an existing", ecosystems], ["a new", "Plan a field trip to the museum for Grade 8"]] as const) {
      test(`a second stream on ${label} thread is refused`, async ({ page }) => {
        await login(page, "faculty");
        const outcome = await page.evaluate(async (text) => {
          const post = (body: unknown) => fetch("/api/harness/threads/stream?pace=60", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
          const first = await post({ text });
          const reader = first.body?.getReader();
          const chunk = await reader?.read();
          const start = JSON.parse(new TextDecoder().decode(chunk?.value).split("\n")[0] ?? "{}") as { threadId?: string };
          const second = await post({ text: "And one more thing?", threadId: start.threadId });
          const refused = { status: second.status, body: (await second.json()) as unknown };
          await reader?.cancel();
          return { threadId: start.threadId, refused };
        }, question);
        expect(outcome.refused).toEqual({ status: 409, body: { error: "An answer is still being written." } });
      });
    }

    test("a failing answer keeps its partial text", async ({ page }) => {
      await login(page, "mira");
      const result = await readStream(page, { text: ecosystems }, "?fail=after:5");
      const types = result.events.map((item) => item.event.type);
      expect(types.at(-1)).toBe("error");
      expect(types.filter((type) => type === "delta")).toHaveLength(5);
      expect(types).not.toContain("done");
      const start = result.events[0]?.event;
      const partial = result.events.map((item) => (item.event.type === "delta" ? item.event.text : "")).join("");
      const read = await api<ThreadRead>(page, "GET", `threads/${start?.threadId}`);
      expect(read.status).toBe(200);
      const answer = read.data.thread.messages.at(-1);
      expect(answer?.status).toBe("error");
      expect(answer?.content).toBe(partial);
      await login(page, "admin");
      const audit = await api<AuditRead>(page, "GET", "audit");
      expect(audit.data.events.filter((event) => event.meta?.kind === "question" && event.meta.messageId === start?.messageId)).toHaveLength(0);
    });

    test("hanging up settles the answer as stopped and frees the thread", async ({ page }) => {
      await login(page, "mira");
      const outcome = await page.evaluate(async (text) => {
        const post = (body: unknown) => fetch("/api/harness/threads/stream?pace=60", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        const response = await post({ text });
        const reader = response.body?.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        // Start, citations and two deltas, then hang up.
        while (reader && buffer.split("\n").length <= 4) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
        }
        const start = JSON.parse(buffer.split("\n")[0] ?? "{}") as { threadId?: string; messageId?: string };
        await reader?.cancel();
        return start;
      }, ecosystems);
      await expect
        .poll(async () => (await api<ThreadRead>(page, "GET", `threads/${outcome.threadId}`)).data.thread?.messages.at(-1)?.status)
        .toBe("stopped");
      const read = await api<ThreadRead>(page, "GET", `threads/${outcome.threadId}`);
      expect(read.data.thread.messages.at(-1)?.content.length).toBeGreaterThan(0);
      expect(read.data.thread.messages.at(-1)?.content.length).toBeLessThan(120);
      const again = await readStream(page, { text: "Another question?", threadId: outcome.threadId }, "?pace=0");
      expect(again.status).toBe(200);
      await login(page, "admin");
      const audit = await api<AuditRead>(page, "GET", "audit");
      expect(audit.data.events.filter((event) => event.meta?.kind === "question" && event.meta.messageId === outcome.messageId)).toHaveLength(1);
    });

    test("asking a known question twice counts two questions and one row names the message", async ({ page }) => {
      await login(page, "admin");
      const before = (await api<AuditRead>(page, "GET", "audit")).data.events.filter((event) => event.meta?.kind === "question").length;
      await login(page, "faculty");
      for (let round = 0; round < 2; round += 1) await api(page, "POST", "threads/ask", { text: ecosystems });
      const thread = await api<ThreadRead>(page, "GET", "threads/thread-ecosystems");
      expect(thread.data.thread.messages).toHaveLength(2);
      await login(page, "admin");
      const rows = (await api<AuditRead>(page, "GET", "audit")).data.events.filter((event) => event.meta?.kind === "question");
      expect(rows.length - before).toBe(2);
      expect(rows.filter((event) => event.meta?.messageId === "msg-eco-assistant")).toHaveLength(1);
    });

    test("a follow-up with a threadId continues that thread", async ({ page }) => {
      await login(page, "faculty");
      const ask = await api<{ threadId: string }>(page, "POST", "threads/ask", { text: "What is the attendance policy?", threadId: "thread-ecosystems" });
      expect(ask.data.threadId).toBe("thread-ecosystems");
      const read = await api<ThreadRead>(page, "GET", "threads/thread-ecosystems");
      expect(read.data.thread.messages.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant"]);
      expect(read.data.thread.messages.at(-2)?.content).toBe("What is the attendance policy?");
      expect((await api(page, "POST", "threads/thread-north-attendance/ask", {})).status).toBe(404);
      const missing = await api(page, "POST", "threads/ask", { text: "Hello?", threadId: "thread-nope" });
      expect(missing.status).toBe(404);
    });
  });
});
