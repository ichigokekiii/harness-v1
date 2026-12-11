import { expect, test, type Locator, type Page } from "@playwright/test";
import { stripMarkers } from "../src/lib/markdown-citations";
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

type ThreadRead = { thread: { messages: { id: string; role: string; content: string; status?: string; kind?: string }[] } };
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

    test("regenerate is accepted only for the last answer of the chat", async ({ page }) => {
      await login(page, "mira");
      const first = await readStream(page, { text: ecosystems }, "?fail=after:5");
      const start = first.events[0]?.event;
      expect(first.events.at(-1)?.event.type).toBe("error");
      const threadId = start?.threadId ?? "";
      const messageId = start?.messageId ?? "";
      const done = await readStream(page, { text: "Tell me more about ecosystems.", threadId }, "?pace=0");
      expect(done.events.at(-1)?.event.type).toBe("done");
      // The errored answer is no longer the last one.
      expect((await readStream(page, { threadId, mode: "regenerate", messageId }, "?pace=0")).status).toBe(409);
      expect((await readStream(page, { mode: "regenerate", messageId }, "?pace=0")).status).toBe(409);
      // The last answer is done and can be regenerated: the old body moves to earlier and the message keeps its id.
      const lastId = done.events[0]?.event.messageId ?? "";
      const again = await readStream(page, { threadId, mode: "regenerate", messageId: lastId }, "?pace=0");
      expect(again.status).toBe(200);
      expect(again.events.at(-1)?.event).toMatchObject({ type: "done", message: { id: lastId, status: "done" } });
      const read = await api<{ thread: { messages: { id: string; earlier?: unknown[] }[] } }>(page, "GET", `threads/${threadId}`);
      expect(read.data.thread.messages).toHaveLength(4);
      expect(read.data.thread.messages.at(-1)).toMatchObject({ id: lastId });
      expect(read.data.thread.messages.at(-1)?.earlier).toHaveLength(1);
      await login(page, "admin");
      const audit = await api<AuditRead>(page, "GET", "audit");
      expect(audit.data.events.filter((event) => event.meta?.kind === "question" && event.meta.messageId === lastId)).toHaveLength(1);
    });

    test("edit needs the id of one of the owner's own questions and some text", async ({ page }) => {
      await login(page, "mira");
      const first = await readStream(page, { text: ecosystems }, "?pace=0");
      const { threadId = "", messageId = "" } = first.events[0]?.event ?? {};
      const read = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      const questionId = read.data.thread.messages[0]?.id ?? "";
      expect((await readStream(page, { threadId, mode: "edit", text: "Hello?" }, "?pace=0")).status).toBe(400);
      expect((await readStream(page, { mode: "edit", messageId: questionId, text: "Hello?" }, "?pace=0")).status).toBe(400);
      expect((await readStream(page, { threadId, mode: "edit", messageId: questionId }, "?pace=0")).status).toBe(400);
      // An answer is not a question.
      expect((await readStream(page, { threadId, mode: "edit", messageId, text: "Hello?" }, "?pace=0")).status).toBe(409);
      expect((await readStream(page, { threadId, mode: "edit", messageId: "msg-nope", text: "Hello?" }, "?pace=0")).status).toBe(409);
      await login(page, "faculty");
      expect((await readStream(page, { threadId, mode: "edit", messageId: questionId, text: "Hello?" }, "?pace=0")).status).toBe(404);
      await login(page, "mira");
      const edited = await readStream(page, { threadId, mode: "edit", messageId: questionId, text: "What is the attendance policy?" }, "?pace=0");
      expect(edited.status).toBe(200);
      expect(edited.events.at(-1)?.event.type).toBe("done");
      const after = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      expect(after.data.thread.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
      expect(after.data.thread.messages[0]).toMatchObject({ id: questionId, content: "What is the attendance policy?" });
      expect(after.data.thread.messages[1]?.id).not.toBe(messageId);
    });

    test("regenerating a failed answer writes it over the partial and creates the audit row once", async ({ page }) => {
      await login(page, "mira");
      const first = await readStream(page, { text: ecosystems }, "?fail=after:5");
      const { threadId = "", messageId = "" } = first.events[0]?.event ?? {};
      const again = await readStream(page, { threadId, mode: "regenerate", messageId }, "?pace=0");
      expect(again.status).toBe(200);
      expect(again.events[0]?.event).toMatchObject({ type: "start", threadId, messageId });
      expect(again.events.at(-1)?.event).toMatchObject({ type: "done", message: { id: messageId, status: "done" } });
      const read = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      expect(read.data.thread.messages.map((message) => [message.role, message.status])).toEqual([["user", undefined], ["assistant", "done"]]);
      expect(read.data.thread.messages.at(-1)?.content).toContain("food web");
      await login(page, "admin");
      const audit = await api<AuditRead>(page, "GET", "audit");
      expect(audit.data.events.filter((event) => event.meta?.kind === "question" && event.meta.messageId === messageId)).toHaveLength(1);
    });

    test("regenerate needs the id of the last answer and the owner's own thread", async ({ page }) => {
      await login(page, "mira");
      const first = await readStream(page, { text: ecosystems }, "?fail=after:5");
      const { threadId = "", messageId = "" } = first.events[0]?.event ?? {};
      // The last answer is failed, but this is not its id.
      expect((await readStream(page, { threadId, mode: "regenerate", messageId: "msg-nope" }, "?pace=0")).status).toBe(409);
      expect((await readStream(page, { threadId, mode: "regenerate" }, "?pace=0")).status).toBe(409);
      // Someone else's thread is not found, even with the right ids.
      await login(page, "faculty");
      expect((await readStream(page, { threadId, mode: "regenerate", messageId }, "?pace=0")).status).toBe(404);
      await login(page, "mira");
      const read = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      expect(read.data.thread.messages.at(-1)).toMatchObject({ id: messageId, status: "error" });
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
  test.describe("Streaming UI", () => {
    /** Asks the ecosystems question as a user who has no copy of that thread yet, so the answer is a new one. */
    async function ask(page: Page, query: string) {
      await login(page, "mira");
      await page.goto(`/chat${query}`);
      await page.getByLabel("Message").fill(ecosystems);
      await page.getByRole("button", { name: "Send" }).click();
    }

    async function questionRows(page: Page, messageId: string) {
      await login(page, "admin");
      const audit = await api<AuditRead>(page, "GET", "audit");
      return audit.data.events.filter((event) => event.meta?.kind === "question" && event.meta.messageId === messageId);
    }

    test("Stop keeps the partial answer and offers Regenerate", async ({ page }) => {
      await ask(page, "?pace=60");
      const stop = page.getByRole("button", { name: "Stop" });
      await expect(stop).toBeVisible();
      await expect(page.getByRole("button", { name: "Send" })).toHaveCount(0);
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toBeVisible();
      await stop.click();
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeVisible();
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toBeVisible();
      // Saved: the answer is still stopped after a reload, with its partial text.
      await page.waitForURL(/\/chat\/thread-/);
      await page.reload();
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeVisible();
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toBeVisible();
      await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
      const threadId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
      const read = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      const answer = read.data.thread.messages.at(-1);
      expect(answer?.status).toBe("stopped");
      expect(await questionRows(page, answer?.id ?? "")).toHaveLength(1);
    });

    test("Regenerate after Stop writes a whole answer and keeps one audit row", async ({ page }) => {
      await ask(page, "?pace=60");
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toBeVisible();
      await page.getByRole("button", { name: "Stop" }).click();
      await page.getByRole("button", { name: "Regenerate" }).click();
      await expect(page.getByText("Stopped", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Source 1, / })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
      await expect(page.getByRole("table")).toBeVisible();
      const threadId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
      await expect.poll(async () => (await api<ThreadRead>(page, "GET", `threads/${threadId}`)).data.thread.messages.at(-1)?.status).toBe("done");
      const read = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      expect(read.data.thread.messages).toHaveLength(2);
      const answer = read.data.thread.messages.at(-1);
      expect(await questionRows(page, answer?.id ?? "")).toHaveLength(1);
    });

    test("a repeat ask of a known question is a follow-up that Stop can keep", async ({ page }) => {
      await login(page, "faculty");
      const seeded = (await api<ThreadRead>(page, "GET", "threads/thread-ecosystems")).data.thread.messages;
      expect(seeded).toHaveLength(2);
      await login(page, "admin");
      const before = (await api<AuditRead>(page, "GET", "audit")).data.events.filter((event) => event.meta?.kind === "question").length;
      await login(page, "faculty");
      await page.goto("/chat?pace=60");
      await page.getByLabel("Message").fill(ecosystems);
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toBeVisible();
      await page.getByRole("button", { name: "Stop" }).click();
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeVisible();
      await page.waitForURL(/\/chat\/thread-ecosystems/);
      await page.reload();
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeVisible();
      const read = await api<ThreadRead>(page, "GET", "threads/thread-ecosystems");
      const messages = read.data.thread.messages;
      expect(messages.map((message) => [message.role, message.status])).toEqual([["user", undefined], ["assistant", undefined], ["user", undefined], ["assistant", "stopped"]]);
      // The seeded answer is untouched and the new one has its own ids.
      expect(messages.slice(0, 2)).toEqual(seeded);
      expect(messages[3]?.id).not.toBe(seeded[1]?.id);
      expect(messages[2]?.content).toBe(ecosystems);
      const rows = await questionRows(page, messages[3]?.id ?? "");
      expect(rows).toHaveLength(1);
      const total = (await api<AuditRead>(page, "GET", "audit")).data.events.filter((event) => event.meta?.kind === "question").length;
      expect(total - before).toBe(1);
    });

    test("a stream on one chat leaves no turn behind when another chat opens", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems?pace=60");
      await page.getByLabel("Message").fill("Tell me more about ecosystems.");
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
      await page.getByRole("link", { name: "Lab hours disagree" }).click();
      await expect(page).toHaveURL(/thread-conflict/);
      await page.getByLabel("Message").fill("Hello");
      await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
      await page.waitForTimeout(1500);
      await expect(page.getByText("Stopped", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Tell me more about ecosystems.")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
      // The hang-up still saved the first chat's answer as stopped.
      await page.getByRole("link", { name: "Grade 7 ecosystems" }).click();
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
    });

    test("Esc closes an open source sheet first and the next Esc stops the stream", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems?pace=60");
      await page.getByLabel("Message").fill("Tell me more about ecosystems.");
      await page.getByRole("button", { name: "Send" }).click();
      await page.getByRole("button", { name: /^Source 1, / }).last().click();
      await expect(page.getByRole("heading", { name: "Sources" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("heading", { name: "Sources" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
      // The model menu is the same: the first Esc closes it.
      await page.getByRole("button", { name: "Regenerate" }).click();
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
      await page.getByRole("button", { name: /9B Heretic/ }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    });

    test("Esc in the help sheet or the phone menu closes only that, and the answer goes on", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems?pace=500");
      await page.getByLabel("Message").fill("Tell me more about ecosystems.");
      await page.getByRole("button", { name: "Send" }).click();
      const stop = page.getByRole("button", { name: "Stop" });
      await expect(stop).toBeVisible();
      const answer = page.locator("article").last();
      const escCloses = async (dialog: Locator) => {
        await expect(dialog).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        // Wait for the answer to change before reading it: a stop changes it too, so a stopped one cannot slip by.
        const before = (await answer.textContent()) ?? "";
        await expect.poll(async () => (await answer.textContent()) ?? "").not.toBe(before);
        await expect(page.getByText("Stopped", { exact: true })).toHaveCount(0);
        await expect(stop).toBeVisible();
      };
      await page.locator('[data-mp-id="sidebar"]').getByRole("button", { name: /Demo Teacher/ }).click();
      await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
      await escCloses(page.getByRole("dialog", { name: "Keyboard shortcuts" }));
      await page.setViewportSize({ width: 375, height: 812 });
      await page.getByRole("button", { name: "Open menu" }).click();
      await escCloses(page.getByRole("dialog", { name: "Menu" }));
      // With nothing open, Esc still stops it.
      await page.keyboard.press("Escape");
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
    });

    test("Esc on a source preview closes only the preview, and the answer goes on", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems?pace=500");
      await page.getByLabel("Message").fill("Tell me more about ecosystems.");
      await page.getByRole("button", { name: "Send" }).click();
      const stop = page.getByRole("button", { name: "Stop" });
      await expect(stop).toBeVisible();
      const answer = page.locator("article").last();
      const marker = page.getByRole("button", { name: /^Source 1, / }).first();
      const preview = page.getByRole("tooltip");
      // Scrolling to the marker closes a preview, so hover again until one stays.
      await expect(async () => {
        await page.mouse.move(0, 0);
        await marker.hover();
        await expect(preview).toBeVisible({ timeout: 500 });
      }).toPass();
      await page.keyboard.press("Escape");
      await expect(preview).toHaveCount(0);
      // Wait for the answer to change before reading it: a stop changes it too, so a stopped one cannot slip by.
      const before = (await answer.textContent()) ?? "";
      await expect.poll(async () => (await answer.textContent()) ?? "").not.toBe(before);
      await expect(page.getByText("Stopped", { exact: true })).toHaveCount(0);
      await expect(stop).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
    });

    test("a saved chat opens at the top, and only a sent question follows the bottom", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 600 });
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems?pace=60");
      await expect(page.getByRole("table")).toBeVisible();
      const scrollTop = () => page.evaluate(() => document.querySelector("article")?.closest<HTMLElement>(".overflow-y-auto")?.scrollTop ?? -1);
      expect(await scrollTop()).toBe(0);
      await page.getByLabel("Message").fill("Tell me more about ecosystems.");
      await page.getByRole("button", { name: "Send" }).click();
      await expect.poll(scrollTop).toBeGreaterThan(0);
      await page.getByRole("button", { name: "Stop" }).click();
    });

    test("Esc stops a stream", async ({ page }) => {
      await ask(page, "?pace=60");
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
    });

    test("an error keeps the partial and Retry answers", async ({ page }) => {
      await ask(page, "?pace=30&fail=after:5");
      await expect(page.getByText("Something went wrong. Retry.")).toBeVisible();
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toBeVisible();
      await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
      await page.waitForURL(/\/chat\/thread-/);
      await page.reload();
      await expect(page.getByText("Something went wrong. Retry.")).toBeVisible();
      const threadId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
      const before = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      const answerId = before.data.thread.messages.at(-1)?.id ?? "";
      expect(before.data.thread.messages.at(-1)?.status).toBe("error");
      expect(await questionRows(page, answerId)).toHaveLength(0);
      await login(page, "mira");
      await page.goto(`/chat/${threadId}`);
      await page.getByRole("button", { name: "Retry" }).click();
      await expect(page.getByRole("button", { name: /^Source 1, / })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("Something went wrong. Retry.")).toHaveCount(0);
      await expect(page.getByRole("table")).toBeVisible();
      // The words are on screen before the server has written the turn down.
      await expect.poll(async () => (await api<ThreadRead>(page, "GET", `threads/${threadId}`)).data.thread.messages.at(-1)?.status).toBe("done");
      const after = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      expect(after.data.thread.messages).toHaveLength(2);
      expect(after.data.thread.messages.at(-1)?.id).toBe(answerId);
      expect(await questionRows(page, answerId)).toHaveLength(1);
    });

    test("scrolling up shows the jump pill", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 600 });
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems?pace=60");
      const pill = page.getByRole("button", { name: "Scroll to the latest message" });
      await page.getByLabel("Message").fill("Tell me more about ecosystems.");
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
      // Following: the newest words stay in view and there is no pill.
      await expect(page.locator("article").last()).toBeInViewport();
      await expect(pill).toHaveCount(0);
      await page.mouse.move(180, 300);
      await page.mouse.wheel(0, -4000);
      await expect(pill).toBeVisible();
      await pill.click();
      await expect(pill).toHaveCount(0);
      await page.getByRole("button", { name: "Stop" }).click();
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
    });
    /** Sends one more question in the open chat and waits until its answer is saved and the composer is free again. */
    async function followUp(page: Page, text: string) {
      await page.getByLabel("Message").fill(text);
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeEnabled({ timeout: 15_000 });
    }

    async function askAndSettle(page: Page, query: string) {
      await ask(page, query);
      await page.waitForURL(/\/chat\/thread-/);
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeEnabled({ timeout: 15_000 });
      return new URL(page.url()).pathname.split("/").at(-1) ?? "";
    }

    const questionCount = async (page: Page) => {
      await login(page, "admin");
      return (await api<AuditRead>(page, "GET", "audit")).data.events.filter((event) => event.meta?.kind === "question").length;
    };

    test("Regenerate keeps both versions", async ({ page }) => {
      const threadId = await askAndSettle(page, "?pace=10");
      const asked = await questionCount(page);
      await login(page, "mira");
      await page.goto(`/chat/${threadId}?pace=10`);
      await expect(page.getByRole("group", { name: /^Version / })).toHaveCount(0);
      await page.getByRole("button", { name: "Regenerate" }).click();
      const pager = page.getByRole("group", { name: "Version 2 of 2" });
      await expect(pager).toBeVisible({ timeout: 15_000 });
      await expect(pager).toContainText("2/2");
      await expect(page.getByRole("table")).toBeVisible();
      const read = await api<{ thread: { messages: { id: string; earlier?: { content: string }[] }[] } }>(page, "GET", `threads/${threadId}`);
      expect(read.data.thread.messages).toHaveLength(2);
      expect(read.data.thread.messages[1]?.earlier).toHaveLength(1);
      // The older version is reachable, read-only, and the pager walks back and forth.
      await pager.getByRole("button", { name: "Previous version" }).click();
      await expect(page.getByRole("group", { name: "Version 1 of 2" })).toContainText("1/2");
      await expect(page.getByRole("button", { name: "Regenerate" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Source 1, / })).toBeVisible();
      await expect(page.getByRole("button", { name: "Previous version" })).toBeDisabled();
      await page.getByRole("button", { name: "Next version" }).click();
      await expect(page.getByRole("group", { name: "Version 2 of 2" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeEnabled();
      // One row per question: regenerating again changes no count.
      expect(await questionCount(page)).toBe(asked);
      // A stopped regenerate is a third, shorter version of the same answer.
      await login(page, "mira");
      await page.goto(`/chat/${threadId}?pace=60`);
      await page.getByRole("button", { name: "Regenerate" }).click();
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toBeVisible();
      await page.getByRole("button", { name: "Stop" }).click();
      await expect(page.getByRole("group", { name: "Version 3 of 3" })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      await page.getByRole("button", { name: "Previous version" }).click();
      await expect(page.getByRole("group", { name: "Version 2 of 3" })).toBeVisible();
      await expect(page.getByRole("table")).toBeVisible();
      expect(await questionCount(page)).toBe(asked);
    });

    test("edit and resend rebuilds the thread after the edit", async ({ page }) => {
      const threadId = await askAndSettle(page, "?pace=10");
      await followUp(page, "Tell me more about ecosystems.");
      const before = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      expect(before.data.thread.messages).toHaveLength(4);
      const oldIds = before.data.thread.messages.map((message) => message.id);
      const asked = await questionCount(page);
      await login(page, "mira");
      await page.goto(`/chat/${threadId}?pace=10`);
      await page.getByText(ecosystems, { exact: true }).hover();
      await page.getByRole("button", { name: "Edit message" }).first().click();
      const editor = page.getByRole("textbox", { name: "Edited question" });
      await expect(editor).toHaveValue(ecosystems);
      await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
      await editor.fill("What is the attendance policy?");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("What is the attendance policy?", { exact: true })).toBeVisible();
      await expect(page.getByText("Tell me more about ecosystems.")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeEnabled({ timeout: 15_000 });
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toHaveCount(0);
      const after = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      const messages = after.data.thread.messages;
      expect(messages.map((message) => message.role)).toEqual(["user", "assistant"]);
      expect(messages[0]?.id).toBe(oldIds[0]);
      expect(messages[0]?.content).toBe("What is the attendance policy?");
      expect(oldIds).not.toContain(messages[1]?.id);
      // The two old questions keep their rows and the edit adds exactly one.
      expect(await questionCount(page)).toBe(asked + 1);
      expect(await questionRows(page, messages[1]?.id ?? "")).toHaveLength(1);
      for (const id of [oldIds[1], oldIds[3]]) expect(await questionRows(page, id ?? "")).toHaveLength(1);
    });

    test("Up arrow edits the last question", async ({ page }) => {
      await askAndSettle(page, "?pace=10");
      await followUp(page, "Tell me more about ecosystems.");
      const composer = page.getByLabel("Message");
      await composer.fill("a draft");
      await composer.press("ArrowUp");
      await expect(page.getByRole("textbox", { name: "Edited question" })).toHaveCount(0);
      await composer.fill("");
      await composer.press("ArrowUp");
      const editor = page.getByRole("textbox", { name: "Edited question" });
      await expect(editor).toHaveValue("Tell me more about ecosystems.");
      await expect(editor).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(editor).toHaveCount(0);
      // Only the last answer is dropped by editing the last question.
      await composer.press("ArrowUp");
      await page.getByRole("textbox", { name: "Edited question" }).fill("Which decomposers matter most?");
      await page.keyboard.press("Enter");
      await expect(page.getByText("Which decomposers matter most?", { exact: true })).toBeVisible();
      await expect(page.getByText("Tell me more about ecosystems.")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeEnabled({ timeout: 15_000 });
      await expect(page.getByText(ecosystems, { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Edit message" })).toHaveCount(2);
    });

    test("Stop during an edit keeps the partial and Regenerate finishes it", async ({ page }) => {
      const threadId = await askAndSettle(page, "?pace=60");
      await page.getByText(ecosystems, { exact: true }).hover();
      await page.getByRole("button", { name: "Edit message" }).click();
      await page.getByRole("textbox", { name: "Edited question" }).fill("What should Grade 7 study about food webs?");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Grade 7 Ecosystems (sample) says")).toBeVisible();
      await page.getByRole("button", { name: "Stop" }).click();
      await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Regenerate" }).click();
      await expect(page.getByRole("group", { name: "Version 2 of 2" })).toBeVisible({ timeout: 15_000 });
      const read = await api<ThreadRead>(page, "GET", `threads/${threadId}`);
      expect(read.data.thread.messages.map((message) => message.content).at(0)).toBe("What should Grade 7 study about food webs?");
      expect(read.data.thread.messages).toHaveLength(2);
    });

    test("copy includes the sources", async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await login(page, "faculty");
      const read = await api<{ thread: { messages: { content: string; citations?: { title: string; page: number }[] }[] } }>(page, "GET", "threads/thread-ecosystems");
      const answer = read.data.thread.messages[1];
      const expected = `${stripMarkers(answer?.content ?? "")}\n\nSources: ${(answer?.citations ?? []).map((citation) => `${citation.title}, page ${citation.page}`).join("; ")}`;
      await page.goto("/chat/thread-ecosystems");
      await page.getByRole("button", { name: "Copy answer" }).click();
      await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toBe(expected);
      expect(copied).toContain("\n\nSources: Grade 7 Ecosystems (sample), page");
      expect(copied).not.toContain("⟦");
    });
  });
  test.describe("Feedback", () => {
    type Home = { helpful: { current: { hits: number; total: number }; reasons: { reason: string; count: number }[]; latest: { question: string; reason: string }[] } };
    type Rated = { thread: { messages: { id: string; role: string; feedback?: string; reason?: string }[] } };

    async function adminHome(page: Page) {
      await login(page, "admin");
      return (await api<Home>(page, "GET", "admin/home?days=7")).data.helpful;
    }

    /** Mira has no copy of the ecosystems chat, so her question is a new answer with an audit row of its own. */
    async function askAsMira(page: Page) {
      await login(page, "mira");
      await page.goto("/chat?pace=10");
      await page.getByLabel("Message").fill(ecosystems);
      await page.getByRole("button", { name: "Send" }).click();
      await page.waitForURL(/\/chat\/thread-/);
      await expect(page.getByRole("button", { name: "Regenerate" })).toBeEnabled({ timeout: 15_000 });
      return new URL(page.url()).pathname.split("/").at(-1) ?? "";
    }

    async function answerId(page: Page, threadId: string) {
      const read = await api<Rated>(page, "GET", `threads/${threadId}`);
      return { id: read.data.thread.messages.find((message) => message.role === "assistant")?.id ?? "", read };
    }

    test("a thumbs down with a reason shows on the admin Home", async ({ page }) => {
      const before = await adminHome(page);
      const threadId = await askAsMira(page);
      await expect(page.getByRole("button", { name: "Good answer" })).toHaveAttribute("aria-pressed", "false");
      await page.getByRole("button", { name: "Bad answer" }).click();
      const menu = page.getByRole("menu", { name: "Why was it not helpful?" });
      await expect(menu.getByRole("menuitem")).toHaveText(["Wrong answer", "Not in the documents", "Outdated", "Other"]);
      await menu.getByRole("menuitem", { name: "Outdated" }).click();
      await expect(page.getByText("Thanks. Your school's admins see this.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Bad answer" })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("button", { name: "Good answer" })).toHaveAttribute("aria-pressed", "false");
      // The rating is saved: it survives a reload.
      await page.goto(`/chat/${threadId}`);
      await expect(page.getByRole("button", { name: "Bad answer" })).toHaveAttribute("aria-pressed", "true");

      const after = await adminHome(page);
      expect(after.current.total).toBe(before.current.total + 1);
      expect(after.current.hits).toBe(before.current.hits);
      expect(after.latest[0]).toMatchObject({ question: ecosystems, reason: "outdated" });
      const count = (home: typeof after, reason: string) => home.reasons.find((row) => row.reason === reason)?.count ?? 0;
      expect(count(after, "outdated")).toBe(count(before, "outdated") + 1);
      await page.goto("/admin");
      const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Answers rated not helpful" }) }).last();
      // The newest not-helpful answer leads the list, with the reason the teacher picked.
      const newest = card.getByRole("listitem").filter({ hasText: /Cited:|No source cited/ }).first();
      await expect(newest.locator("p").first()).toHaveText(ecosystems);
      await expect(newest.getByText("Outdated", { exact: true })).toBeVisible();
    });

    test("rating a seeded answer says thanks without claiming the admins see it", async ({ page }) => {
      const before = await adminHome(page);
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      await page.getByRole("button", { name: "Good answer" }).click();
      await expect(page.getByRole("status").filter({ hasText: /^Thanks\.$/ })).toBeVisible();
      await expect(page.getByText("Thanks. Your school's admins see this.")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Good answer" })).toHaveAttribute("aria-pressed", "true");
      const after = await adminHome(page);
      expect(after.current.total).toBe(before.current.total);
    });

    test("switching from down to up counts once", async ({ page }) => {
      const before = await adminHome(page);
      const threadId = await askAsMira(page);
      await page.getByRole("button", { name: "Bad answer" }).click();
      await page.getByRole("menuitem", { name: "Wrong answer" }).click();
      await expect(page.getByRole("button", { name: "Bad answer" })).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "Good answer" }).click();
      await expect(page.getByRole("button", { name: "Good answer" })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("button", { name: "Bad answer" })).toHaveAttribute("aria-pressed", "false");
      const { id } = await answerId(page, threadId);
      await expect.poll(async () => (await api<Rated>(page, "GET", `threads/${threadId}`)).data.thread.messages.find((message) => message.id === id)?.feedback).toBe("up");
      const read = await api<Rated>(page, "GET", `threads/${threadId}`);
      expect(read.data.thread.messages.find((message) => message.id === id)?.reason).toBeUndefined();

      const up = await adminHome(page);
      expect(up.current.total).toBe(before.current.total + 1);
      expect(up.current.hits).toBe(before.current.hits + 1);
      expect(up.reasons).toEqual(before.reasons);

      // Clicking the active thumb takes the rating back.
      await login(page, "mira");
      await page.goto(`/chat/${threadId}`);
      await page.getByRole("button", { name: "Good answer" }).click();
      await expect(page.getByRole("button", { name: "Good answer" })).toHaveAttribute("aria-pressed", "false");
      await expect.poll(async () => (await adminHome(page)).current.total).toBe(before.current.total);
    });

    test("only a saved, finished answer can be rated, in your own thread", async ({ page }) => {
      const threadId = await askAsMira(page);
      const { id } = await answerId(page, threadId);
      const url = (thread: string, message: string) => `threads/${thread}/messages/${message}/feedback`;
      expect((await api(page, "POST", url(threadId, "msg-nope"), { rating: "up" })).status).toBe(404);
      expect((await api(page, "POST", url("thread-nope", id), { rating: "up" })).status).toBe(404);
      // A question is not an answer.
      const asked = (await api<Rated>(page, "GET", `threads/${threadId}`)).data.thread.messages.find((message) => message.role === "user");
      expect((await api(page, "POST", url(threadId, asked?.id ?? ""), { rating: "up" })).status).toBe(404);
      expect((await api(page, "POST", url(threadId, id), { rating: "up", reason: "wrong" })).status).toBe(400);
      expect((await api(page, "POST", url(threadId, id), { rating: "sideways" })).status).toBe(400);
      expect((await api(page, "POST", url(threadId, id), { rating: "down", reason: "rude" })).status).toBe(400);
      // Another user's thread is not found, even with the right ids.
      await login(page, "faculty");
      expect((await api(page, "POST", url(threadId, id), { rating: "up" })).status).toBe(404);
      await login(page, "admin");
      expect((await api(page, "POST", url(threadId, id), { rating: "up" })).status).toBe(403);
      // The failed tries changed nothing.
      await login(page, "mira");
      expect((await api<Rated>(page, "GET", `threads/${threadId}`)).data.thread.messages.find((message) => message.id === id)?.feedback).toBeUndefined();
    });

    test("an answer with no audit row takes the rating on the message only", async ({ page }) => {
      const before = await adminHome(page);
      await login(page, "faculty");
      const read = await api<Rated>(page, "GET", "threads/thread-ecosystems");
      const id = read.data.thread.messages.find((message) => message.role === "assistant")?.id ?? "";
      const rated = await api(page, "POST", `threads/thread-ecosystems/messages/${id}/feedback`, { rating: "down", reason: "outdated" });
      expect(rated.status).toBe(200);
      const after = await api<Rated>(page, "GET", "threads/thread-ecosystems");
      expect(after.data.thread.messages.find((message) => message.id === id)).toMatchObject({ feedback: "down", reason: "outdated" });
      const home = await adminHome(page);
      expect(home.current).toEqual(before.current);
      expect(home.reasons).toEqual(before.reasons);
    });
  });
  test.describe("Sign-out", () => {
    test("the next person never sees the previous person's chats while their own load", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      const sidebar = page.getByRole("complementary").first();
      await expect(sidebar.getByText("Grade 7 ecosystems").first()).toBeVisible();
      await page.getByRole("button", { name: /Demo Teacher/ }).last().click();
      await page.getByRole("menuitem", { name: "Log out" }).click();
      await page.waitForURL(/\/login/);
      // Mira's chat list is held back, as on a slow connection. Nothing of the last person's may show meanwhile.
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(/\/api\/harness\/threads(\?.*)?$/, async (route) => {
        await gate;
        await route.continue();
      });
      await page.getByLabel("Username").fill("mira");
      await page.getByLabel("Password").fill("123456");
      await page.getByRole("button", { name: "Log in" }).click();
      await page.waitForURL((url) => !url.pathname.startsWith("/login"));
      // The sidebar must be on screen before the absence means anything.
      await expect(page.getByRole("complementary").first()).toBeVisible();
      await expect(page.getByText("Grade 7 ecosystems", { exact: true })).toHaveCount(0);
      release();
    });
  });

  test.describe("History", () => {
    type ThreadRow = { id: string; title: string; pinned?: boolean; match?: string | null };

    const sidebar = (page: Page) => page.locator("aside").first();
    const rowMenu = async (page: Page, title: string, item: string) => {
      await sidebar(page).getByRole("link", { name: title, exact: true }).hover();
      await sidebar(page).getByRole("button", { name: `Actions for ${title}` }).click();
      await page.getByRole("menuitem", { name: item, exact: true }).click();
    };

    test("the chat list is grouped under date labels, oldest sample chats under Older", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat");
      await expect(sidebar(page).getByRole("heading", { level: 2 })).toHaveText(["Older"]);
      await expect(sidebar(page).getByRole("region", { name: "Older" }).getByRole("link")).toHaveText(["Grade 7 ecosystems", "Lab hours disagree", "Attendance policy", "Lab safety rules"]);
      // A chat asked today lands under Today, above the older ones.
      await api(page, "POST", "threads/ask", { text: "Plan the field day schedule" });
      await page.reload();
      await expect(sidebar(page).getByRole("heading", { level: 2 })).toHaveText(["Today", "Older"]);
      await expect(sidebar(page).getByRole("region", { name: "Today" }).getByRole("link")).toHaveText(["Plan the field day schedule"]);
    });

    test("the date groups show on every faculty page, not only in chat", async ({ page }) => {
      await login(page, "faculty");
      await api(page, "POST", "threads/ask", { text: "Plan the field day schedule" });
      for (const path of ["/chat", "/library", "/forms"]) {
        await page.goto(path);
        await expect(sidebar(page).getByRole("heading", { level: 2 })).toHaveText(["Today", "Older"]);
        await expect(sidebar(page).getByRole("region", { name: "Older" }).getByRole("link")).toHaveText(["Grade 7 ecosystems", "Lab hours disagree", "Attendance policy", "Lab safety rules"]);
      }
      // The menu works there too.
      await page.goto("/library");
      await rowMenu(page, "Attendance policy", "Pin");
      await expect(sidebar(page).getByRole("heading", { level: 2 })).toHaveText(["Pinned", "Today", "Older"]);
      // Boards in Space keep their plain list.
      await page.goto("/space");
      await expect(sidebar(page).getByRole("heading", { level: 2, name: "Boards" })).toBeVisible();
    });

    test("a chat from 3 days ago sits under Previous 7 days", async ({ page }) => {
      await login(page, "faculty");
      await api(page, "POST", "threads/ask", { text: "Plan the field day schedule" });
      // The page's clock runs 3 days ahead, so the chat asked just now is 3 calendar days old there.
      await page.clock.setFixedTime(new Date(Date.now() + 3 * 86_400_000));
      await page.goto("/chat");
      await expect(sidebar(page).getByRole("heading", { level: 2 })).toHaveText(["Previous 7 days", "Older"]);
      await expect(sidebar(page).getByRole("region", { name: "Previous 7 days" }).getByRole("link")).toHaveText(["Plan the field day schedule"]);
    });

    test("pinning moves a chat under Pinned and unpinning puts it back", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat");
      await rowMenu(page, "Attendance policy", "Pin");
      await expect(page.getByRole("status")).toContainText("Pinned Attendance policy.");
      await expect(sidebar(page).getByRole("heading", { level: 2 })).toHaveText(["Pinned", "Older"]);
      await expect(sidebar(page).getByRole("region", { name: "Pinned" }).getByRole("link")).toHaveText(["Attendance policy"]);
      await rowMenu(page, "Attendance policy", "Unpin");
      await expect(sidebar(page).getByRole("heading", { level: 2 })).toHaveText(["Older"]);
    });

    test("rename persists after a reload", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-conflict");
      await rowMenu(page, "Lab hours disagree", "Rename");
      const name = sidebar(page).getByRole("textbox", { name: "Chat name" });
      await expect(name).toBeFocused();
      await name.fill("Lab hours question");
      await name.press("Enter");
      await expect(page.getByRole("status")).toContainText("Renamed the chat.");
      await expect(sidebar(page).getByRole("link", { name: "Lab hours question", exact: true })).toBeVisible();
      await page.reload();
      await expect(sidebar(page).getByRole("link", { name: "Lab hours question", exact: true })).toBeVisible();
      await expect(sidebar(page).getByRole("link", { name: "Lab hours disagree" })).toHaveCount(0);
      // The chat's own header shows the new name too.
      await expect(page.getByText("Lab hours question").first()).toBeVisible();
      // Esc leaves a name as it was.
      await rowMenu(page, "Lab hours question", "Rename");
      await sidebar(page).getByRole("textbox", { name: "Chat name" }).fill("Never saved");
      await page.keyboard.press("Escape");
      await expect(sidebar(page).getByRole("link", { name: "Lab hours question", exact: true })).toBeVisible();
      // Focus comes back to the row after Esc and after Enter.
      await expect(sidebar(page).getByRole("link", { name: "Lab hours question", exact: true })).toBeFocused();
      await rowMenu(page, "Lab hours question", "Rename");
      await sidebar(page).getByRole("textbox", { name: "Chat name" }).fill("Lab hours again");
      await page.keyboard.press("Enter");
      await expect(sidebar(page).getByRole("link", { name: "Lab hours again", exact: true })).toBeFocused();
    });

    test("Esc in the rename box does not stop an answer that is being written", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems?pace=80");
      await page.getByLabel("Message").fill("Tell me more about ecosystems.");
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
      await rowMenu(page, "Lab hours disagree", "Rename");
      await sidebar(page).getByRole("textbox", { name: "Chat name" }).fill("Not saved");
      await page.keyboard.press("Escape");
      await expect(sidebar(page).getByRole("link", { name: "Lab hours disagree", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
      await expect(page.getByText("Stopped", { exact: true })).toHaveCount(0);
    });

    test("deleting a chat moves focus to the next one", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat");
      await rowMenu(page, "Lab hours disagree", "Delete");
      await expect(sidebar(page).getByRole("link", { name: "Lab hours disagree" })).toHaveCount(0);
      await expect(sidebar(page).getByRole("link", { name: "Attendance policy", exact: true })).toBeFocused();
    });

    test("the owner deleting or renaming a sample chat does not change other teachers' answers", async ({ page }) => {
      await login(page, "faculty");
      expect((await api(page, "POST", "threads/thread-ecosystems", { title: "Mine now" })).status).toBe(200);
      expect((await api(page, "DELETE", "threads/thread-ecosystems")).status).toBe(200);
      // Another delete runs the purge, which leaves the sample chat in place.
      expect((await api(page, "DELETE", "threads/thread-conflict")).status).toBe(200);
      await login(page, "mira");
      type Cited = { thread: { messages: { role: string; kind?: string; citations?: unknown[] }[] } };
      const first = (await api<{ threadId: string }>(page, "POST", "threads/ask", { text: ecosystems })).data.threadId;
      const second = (await api<{ threadId: string }>(page, "POST", "threads/ask", { text: ecosystems })).data.threadId;
      expect(second).toBe(first);
      const answer = (await api<Cited>(page, "GET", `threads/${first}`)).data.thread.messages.find((message) => message.role === "assistant");
      expect(answer?.kind).toBe("grounded");
      expect(answer?.citations?.length).toBeGreaterThan(0);
      const copies = (await api<{ threads: ThreadRow[] }>(page, "GET", "threads")).data.threads;
      // One copy, named after the question because the owner gave the sample chat a name of their own.
      expect(copies.map((thread) => [thread.id, thread.title])).toEqual([[first, ecosystems]]);
    });

    test("a deleted chat can be undone for 5 seconds", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat");
      await rowMenu(page, "Attendance policy", "Pin");
      await expect(sidebar(page).getByRole("region", { name: "Pinned" })).toBeVisible();
      await rowMenu(page, "Attendance policy", "Delete");
      const toast = page.getByRole("status");
      await expect(toast).toContainText("Deleted Attendance policy.");
      await expect(sidebar(page).getByRole("link", { name: "Attendance policy" })).toHaveCount(0);
      await toast.getByRole("button", { name: "Undo" }).click();
      // Back, and still pinned.
      await expect(sidebar(page).getByRole("region", { name: "Pinned" }).getByRole("link")).toHaveText(["Attendance policy"]);
      // No Undo after the 5 seconds: the toast is gone, the chat stays deleted.
      await rowMenu(page, "Attendance policy", "Delete");
      await expect(toast.getByRole("button", { name: "Undo" })).toBeVisible();
      await expect(toast.getByRole("button", { name: "Undo" })).toBeHidden({ timeout: 8000 });
      await page.reload();
      await expect(sidebar(page).getByRole("link", { name: "Attendance policy" })).toHaveCount(0);
    });

    test("deleting the open chat returns to /chat", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-superseded");
      await rowMenu(page, "Attendance policy", "Delete");
      await expect(page).toHaveURL(/\/chat$/);
      await expect(sidebar(page).getByRole("link", { name: "Attendance policy" })).toHaveCount(0);
      // Its address is gone: the server answers 404, and the page says so.
      expect((await api(page, "GET", "threads/thread-superseded")).status).toBe(404);
      expect((await api(page, "POST", "threads/thread-superseded", { pinned: true })).status).toBe(404);
      expect((await api(page, "POST", "threads/ask", { text: "More on attendance", threadId: "thread-superseded" })).status).toBe(404);
      await page.goto("/chat/thread-superseded");
      await expect(page.getByText("This chat does not exist. It may have been deleted.")).toBeVisible({ timeout: 3000 });
    });

    test("Undo on the open chat that was deleted brings it back and opens it", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-conflict");
      await rowMenu(page, "Lab hours disagree", "Delete");
      await expect(page).toHaveURL(/\/chat$/);
      await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
      await expect(page).toHaveURL(/\/chat\/thread-conflict$/);
      await expect(sidebar(page).getByRole("link", { name: "Lab hours disagree" })).toBeVisible();
      expect((await api(page, "GET", "threads/thread-conflict")).status).toBe(200);
    });

    test("history API: rename, pin, delete, restore and search", async ({ page }) => {
      await login(page, "faculty");
      expect((await api(page, "POST", "threads/thread-conflict", {})).status).toBe(400);
      expect((await api(page, "POST", "threads/thread-conflict", { title: "x".repeat(81) })).status).toBe(400);
      expect((await api(page, "POST", "threads/thread-conflict", { title: "   " })).status).toBe(400);
      expect((await api(page, "POST", "threads/thread-nope", { pinned: true })).status).toBe(404);
      expect((await api(page, "POST", "threads/thread-conflict", { title: "  Lab times  ", pinned: true })).status).toBe(200);
      const list = (await api<{ threads: ThreadRow[] }>(page, "GET", "threads")).data.threads;
      expect(list.find((thread) => thread.id === "thread-conflict")).toMatchObject({ title: "Lab times", pinned: true });
      // Another person cannot touch it.
      await login(page, "mira");
      expect((await api(page, "POST", "threads/thread-conflict", { pinned: false })).status).toBe(404);
      expect((await api(page, "DELETE", "threads/thread-conflict")).status).toBe(404);
      await login(page, "faculty");
      expect((await api(page, "DELETE", "threads/thread-conflict")).status).toBe(200);
      expect((await api(page, "GET", "threads/thread-conflict")).status).toBe(404);
      expect((await api<{ threads: ThreadRow[] }>(page, "GET", "threads")).data.threads.some((thread) => thread.id === "thread-conflict")).toBe(false);
      expect((await api<{ threads: ThreadRow[] }>(page, "GET", "threads?q=lab")).data.threads.some((thread) => thread.id === "thread-conflict")).toBe(false);
      expect((await api(page, "POST", "threads/thread-conflict/restore", {})).status).toBe(200);
      expect((await api(page, "GET", "threads/thread-conflict")).status).toBe(200);
      expect((await api<{ threads: ThreadRow[] }>(page, "GET", "threads")).data.threads.find((thread) => thread.id === "thread-conflict")).toMatchObject({ title: "Lab times", pinned: true });
      // Search by what was said, with the line that holds it. Chats left out of the list stay out of the search.
      const hit = (await api<{ threads: ThreadRow[] }>(page, "GET", "threads?q=wash%20hands")).data.threads;
      expect(hit.map((thread) => thread.id)).toEqual(["thread-ecosystems", "thread-safety"]);
      expect(hit[0]?.match).toContain("wash hands");
      expect((hit[0]?.match ?? "").length).toBeLessThanOrEqual(120);
      expect((await api<{ threads: ThreadRow[] }>(page, "GET", "threads?q=markdown")).data.threads).toEqual([]);
    });

    test("search chats shows the matching line", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat");
      await expect(sidebar(page).getByRole("link", { name: "New chat" })).toBeVisible();
      await page.keyboard.press("ControlOrMeta+K");
      const palette = page.getByRole("dialog", { name: "Command palette" });
      await palette.getByRole("combobox").fill("energy moves");
      const row = palette.getByRole("option", { name: /Grade 7 ecosystems/ });
      await expect(row).toBeVisible();
      await expect(row).toContainText("a food web shows how energy moves");
      expect(((await row.textContent()) ?? "").length).toBeLessThanOrEqual("Grade 7 ecosystems".length + 120);
      await expect(palette.getByRole("option", { name: /Lab hours disagree/ })).toHaveCount(0);
      await row.click();
      await expect(page).toHaveURL(/\/chat\/thread-ecosystems$/);
      // A title still finds its chat without a line.
      await page.keyboard.press("ControlOrMeta+K");
      await page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox").fill("attendance pol");
      await expect(page.getByRole("dialog", { name: "Command palette" }).getByRole("option", { name: "Attendance policy" })).toBeVisible();
    });

    test("Command-Shift-O opens a new chat and Command-N still does", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      await expect(sidebar(page).getByRole("link", { name: "New chat" })).toBeVisible();
      await page.keyboard.press("ControlOrMeta+Shift+O");
      await expect(page).toHaveURL(/\/chat$/);
      await page.goto("/chat/thread-conflict");
      await expect(sidebar(page).getByRole("link", { name: "New chat" })).toBeVisible();
      await page.keyboard.press("ControlOrMeta+N");
      await expect(page).toHaveURL(/\/chat$/);
    });
  });
  test.describe("Answer states", () => {
    const DECLINE = "No approved page answers this yet.";
    const OUT = "This is outside school documents.";
    const BANNER = "The local model is offline. Showing matching passages only.";
    const REPORT = "Report missing document";
    type Ticket = { id: string; kind: string; status: string; topic?: string };
    type Row = { detail: string; meta?: { kind: string; answered?: boolean; messageId?: string } };

    async function ask(page: Page, text: string) {
      await page.goto("/chat");
      await page.getByLabel("Message").fill(text);
      await page.getByRole("button", { name: "Send" }).click();
    }

    test("each answer state shows its text", async ({ page }) => {
      await login(page, "faculty");
      // Grounded: sources, no report.
      await ask(page, ecosystems);
      await page.waitForURL(/thread-ecosystems/);
      await expect(page.getByRole("button", { name: /^Source \d, / }).first()).toBeVisible();

      // Decline: the sentence, then three keywords.
      await ask(page, "When is the science fair?");
      await expect(page.getByText(DECLINE)).toBeVisible();
      await expect(page.getByText(/Suggested keywords: [^,]+, [^,]+, [^,]+$/)).toBeVisible();

      // Out of scope: the sentence only.
      await ask(page, "What is the weather tomorrow?");
      await expect(page.getByText(OUT, { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Source \d, / })).toHaveCount(0);

      // Degraded: the banner above the thread and the answer as a list of passages.
      expect((await api(page, "PUT", "health", { model: "down" })).status).toBe(200);
      await page.goto("/chat/thread-ecosystems");
      await expect(page.getByText(BANNER, { exact: true })).toBeVisible();
      await page.getByLabel("Message").fill(ecosystems);
      await page.getByRole("button", { name: "Send" }).click();
      const answer = page.locator("article").last();
      await expect(answer.getByRole("listitem")).toHaveCount(2);
      await expect(page.getByText("Search only, model offline")).toHaveCount(0);
    });

    test("Report missing document appears only on a decline", async ({ page }) => {
      await login(page, "faculty");
      const report = page.getByRole("button", { name: REPORT });
      await page.goto("/chat/thread-ecosystems");
      await expect(page.getByRole("button", { name: /^Source \d, / }).first()).toBeVisible();
      await expect(report).toHaveCount(0);

      await ask(page, "What is the weather tomorrow?");
      await expect(page.getByText(OUT, { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Copy answer" })).toBeVisible();
      await expect(report).toHaveCount(0);

      await ask(page, "When is the science fair?");
      await expect(page.getByText(DECLINE)).toBeVisible();
      await expect(report).toHaveCount(1);
      await report.click();
      await expect(page.getByText("Sent to your school's admins", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Reported to your school's admins" })).toBeDisabled();
      const declinePath = new URL(page.url()).pathname;

      // Filing again from the same chat is a friendly message, not a second ticket.
      await page.goto(declinePath);
      await page.getByRole("button", { name: REPORT }).click();
      await expect(page.getByText("Your school's admins already have this topic.", { exact: true })).toBeVisible();

      // The degraded no-match answer is not a decline: no report there either.
      expect((await api(page, "PUT", "health", { model: "down" })).status).toBe(200);
      await ask(page, "Where is the robotics club room?");
      await expect(page.getByText("Search only. The model is offline, and no approved page matched.")).toBeVisible();
      await expect(report).toHaveCount(0);

      await login(page, "admin");
      const tickets = await api<{ tickets: Ticket[] }>(page, "GET", "tickets");
      expect(tickets.data.tickets.filter((ticket) => ticket.kind === "missing_document" && ticket.status === "open" && ticket.topic === "When is the science fair?")).toHaveLength(1);
      const audit = await api<{ events: Row[] }>(page, "GET", "audit");
      const rows = audit.data.events.filter((event) => event.meta?.kind === "question" && event.detail === "What is the weather tomorrow?");
      expect(rows.map((row) => [row.meta?.answered, Boolean(row.meta?.messageId)])).toEqual([[false, true]]);
    });
  });

  test.describe("Uploads (D12)", () => {
    const chip = "Waiting for your school's review. I can cite it once it's approved.";
    const pdf = { name: "ecosystems-notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 sample") };
    type Doc = { id: string; title: string; scope: string; status: string; visibility: string };
    type QueueRead = { items: { id: string; title: string; source: string; uploadedBy: string; documentId?: string; status: string }[] };

    /** Faculty uploads through the library route, then the school admin approves the queue page. Leaves the page signed in as faculty. */
    async function uploadAndApprove(page: Page, as: string) {
      await login(page, as);
      const uploaded = await api<{ documentId: string }>(page, "POST", "library/upload", { name: pdf.name, mime: pdf.mimeType });
      await login(page, "admin");
      const queue = await api<QueueRead>(page, "GET", "queue");
      const item = queue.data.items.find((entry) => entry.documentId === uploaded.data.documentId);
      expect(item?.source).toBe("faculty_upload");
      const metadata = { subject: "General", grade: "Grade 7", type: "pdf", department: "Science", visibility: "institution" };
      const review = await api(page, "POST", `queue/${item?.id}/review`, { action: "approve", ocrText: "Food webs and energy.", metadata });
      expect(review.status).toBe(200);
      return { documentId: uploaded.data.documentId, queueId: item?.id ?? "" };
    }

    test("a chat upload waits in Personal and in the admin queue", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat");
      await page.getByLabel("Attach a file").setInputFiles(pdf);
      const note = page.getByText(chip);
      await expect(note).toBeVisible();
      const uploadedId = (await api<{ documents: Doc[] }>(page, "GET", "library?scope=personal")).data.documents.find((doc) => doc.title === "ecosystems-notes")?.id;
      expect(uploadedId).toBeTruthy();
      await expect(page.getByRole("link", { name: /ecosystems-notes/ })).toHaveAttribute("href", `/library/${uploadedId}`);
      // The question goes as typed, with no "Attached" line.
      await page.getByRole("textbox", { name: "Message" }).fill(ecosystems);
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page).toHaveURL(/\/chat\/thread-/);
      const read = await api<ThreadRead>(page, "GET", `threads/${page.url().split("/chat/")[1]}`);
      const asked = read.data.thread.messages.filter((message) => message.role === "user");
      expect(asked.at(-1)?.content).toBe(ecosystems);
      expect(read.data.thread.messages.some((message) => message.content.includes("Attached"))).toBe(false);

      await page.goto("/library?tab=personal");
      await expect(page.getByRole("tab", { name: "Personal" })).toHaveAttribute("aria-selected", "true");
      const card = page.getByRole("listitem").filter({ hasText: "ecosystems-notes" });
      await expect(card).toContainText("Pending");
      await expect(card.getByRole("button", { name: "Share to institution library" })).toHaveCount(0);

      await login(page, "admin");
      await page.goto("/admin/queue");
      const row = page.getByRole("row").filter({ hasText: "ecosystems-notes" });
      await expect(row).toContainText("Uploaded by Demo Teacher to their personal library");
      await expect(row).not.toContainText(/faculty_upload/);
    });

    // The mock answers from canned chats and does not search uploads, so this cannot prove the filter. It proves the upload is
    // pending and shows up nowhere an answer's sources are recorded. The filter itself (a pending, rejected or retrieval-off page
    // dropped from an answer, an approved one kept) is covered in scripts/verify-chat.ts.
    test("a pending upload is never in answer citations or audit documentIds", async ({ page }) => {
      await login(page, "faculty");
      const uploaded = await api<{ documentId: string }>(page, "POST", "library/upload", { name: pdf.name, mime: pdf.mimeType });
      const pending = await api<{ documents: Doc[] }>(page, "GET", "library?scope=personal");
      expect(pending.data.documents.find((doc) => doc.id === uploaded.data.documentId)?.status).toBe("pending");
      const ask = await api<{ threadId: string }>(page, "POST", "threads/ask", { text: ecosystems });
      const read = await api<{ thread: { messages: { citations?: { docId: string }[] }[] } }>(page, "GET", `threads/${ask.data.threadId}`);
      const cited = read.data.thread.messages.flatMap((message) => message.citations ?? []).map((citation) => citation.docId);
      expect(cited.length).toBeGreaterThan(0);
      expect(cited).not.toContain(uploaded.data.documentId);
      // A direct call cannot offer an unapproved upload to the whole school either.
      const shared = await api<{ error?: string }>(page, "POST", `library/${uploaded.data.documentId}/share`, {});
      expect(shared.status).toBe(409);
      await login(page, "admin");
      const audit = await api<{ events: { meta?: { kind: string; documentIds?: string[] } }[] }>(page, "GET", "audit");
      expect(audit.data.events.flatMap((event) => (event.meta?.kind === "question" ? (event.meta.documentIds ?? []) : []))).not.toContain(uploaded.data.documentId);
    });

    test("a failed chat upload toasts, keeps an error chip, and the composer still works", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat");
      await page.route("**/api/harness/library/upload", (route) => route.abort("failed"));
      await page.getByLabel("Attach a file").setInputFiles(pdf);
      await expect(page.getByRole("status").filter({ hasText: "Couldn't upload. Try again." })).toBeVisible();
      await expect(page.getByRole("alert").filter({ hasText: "ecosystems-notes.pdf" })).toContainText("The upload did not go through.");
      await expect(page.getByText("Failed to fetch")).toHaveCount(0);
      // The composer is not stuck: the file can be dismissed and a question still goes.
      await page.unroute("**/api/harness/library/upload");
      await page.getByRole("button", { name: "Dismiss", exact: true }).click();
      await page.getByRole("textbox", { name: "Message" }).fill(ecosystems);
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page).toHaveURL(/\/chat\/thread-/);
      // A file the server refuses shows its own sentence in the chip and the same friendly toast.
      await page.goto("/chat");
      await page.getByLabel("Attach a file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
      await expect(page.getByRole("alert").filter({ hasText: "notes.txt" })).toContainText("Use a PDF, JPEG, or PNG.");
      await expect(page.getByRole("status").filter({ hasText: "Couldn't upload. Try again." })).toBeVisible();
    });

    test("approving a personal upload keeps it personal", async ({ page }) => {
      const { documentId, queueId } = await uploadAndApprove(page, "faculty");
      // Approved, and gone from the waiting list. The admin's own library does not gain it.
      const waiting = await api<QueueRead>(page, "GET", "queue");
      expect(waiting.data.items.some((entry) => entry.id === queueId)).toBe(false);
      const adminDocs = await api<{ documents: Doc[] }>(page, "GET", "documents");
      expect(adminDocs.data.documents.some((doc) => doc.id === documentId)).toBe(false);

      await login(page, "faculty");
      const personal = await api<{ documents: Doc[] }>(page, "GET", "library?scope=personal");
      const doc = personal.data.documents.find((entry) => entry.id === documentId);
      expect(doc?.status).toBe("approved");
      expect(doc?.scope).toBe("personal");
      expect(doc?.visibility).toBe("private");
      const institution = await api<{ documents: Doc[] }>(page, "GET", "library?scope=institution");
      expect(institution.data.documents.some((entry) => entry.id === documentId)).toBe(false);
      await page.goto("/library?tab=personal");
      await expect(page.getByRole("listitem").filter({ hasText: "ecosystems-notes" })).not.toContainText("Pending");

      // Another teacher at the same school cannot see it anywhere.
      await login(page, "mira");
      const theirs = await api<{ documents: Doc[] }>(page, "GET", "library");
      expect(theirs.data.documents.some((entry) => entry.id === documentId)).toBe(false);
    });

    test("undoing the decision puts the upload back to pending, and rejecting keeps it personal", async ({ page }) => {
      const { documentId, queueId } = await uploadAndApprove(page, "faculty");
      expect((await api(page, "POST", "queue/undo", { ids: [queueId] })).status).toBe(200);
      const back = await api<QueueRead>(page, "GET", "queue");
      expect(back.data.items.some((entry) => entry.id === queueId && entry.status === "needs_review")).toBe(true);
      const metadata = { subject: "General", grade: "Grade 7", type: "pdf", department: "Science", visibility: "institution" };
      expect((await api(page, "POST", `queue/${queueId}/review`, { action: "reject", ocrText: "", metadata, reason: "unreadable" })).status).toBe(200);
      await login(page, "faculty");
      const personal = await api<{ documents: (Doc & { shareStatus?: string })[] }>(page, "GET", "library?scope=personal");
      const doc = personal.data.documents.find((entry) => entry.id === documentId);
      expect(doc?.status).toBe("rejected");
      expect(doc?.scope).toBe("personal");
      expect(doc?.shareStatus).toBeUndefined();
    });
  });

  test.describe("Source rail", () => {
    type RailRead = { document: { id: string; pageCount: number }; pages: string[]; citedBy: { threadId: string; title: string }[] };

    test("hovering a marker shows its preview with no timer delay and no request", async ({ page }) => {
      // The 150 ms rule is a manual check. Here the clock is stopped, so a tooltip that waited on any timer would never show.
      await page.clock.install();
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      const marker = page.getByRole("button", { name: /^Source 1, / });
      await expect(marker).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.clock.pauseAt(new Date(Date.now() + 60_000));
      const requests: string[] = [];
      page.on("request", (request) => requests.push(request.url()));
      await marker.hover();
      const tip = page.getByRole("tooltip");
      await expect(tip).toBeVisible();
      await expect(tip).toContainText("Grade 7 Ecosystems (sample)");
      await expect(tip).toContainText("Page 2");
      await expect(tip).toContainText("A food web shows how energy moves through producers, consumers, and decomposers.");
      expect(requests).toEqual([]);
      // Esc dismisses it, and leaving the marker would too.
      await page.keyboard.press("Escape");
      await expect(tip).toHaveCount(0);
      await page.mouse.move(0, 0);
      await marker.focus();
      await expect(page.getByRole("tooltip")).toBeVisible();
    });

    test("previous and next page work", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      await page.getByRole("button", { name: /^Source 1, / }).click();
      const rail = page.getByRole("dialog", { name: "Source" });
      await expect(rail.getByRole("heading", { name: "Sources" })).toBeVisible();
      await expect(rail.getByText("Page 2 of 4")).toBeVisible();
      // The cited page shades the passage, and the box and the note are there.
      await expect(rail.locator("mark")).toHaveText("A food web shows how energy moves through producers, consumers, and decomposers.");
      await expect(rail.getByText("Matched passage")).toBeVisible();
      await expect(rail.getByText("Answers stay inside approved documents")).toBeVisible();
      await rail.getByRole("button", { name: "Next page" }).click();
      await expect(rail.getByText("Page 3 of 4")).toBeVisible();
      await expect(rail).toContainText("Changes in an ecosystem.");
      await expect(rail.locator("mark")).toHaveCount(0);
      await rail.getByRole("button", { name: "Next page" }).click();
      await expect(rail.getByText("Page 4 of 4")).toBeVisible();
      await expect(rail.getByRole("button", { name: "Next page" })).toBeDisabled();
      for (const page_ of [3, 2, 1]) {
        await rail.getByRole("button", { name: "Previous page" }).click();
        await expect(rail.getByText(`Page ${page_} of 4`)).toBeVisible();
      }
      await expect(rail.getByRole("button", { name: "Previous page" })).toBeDisabled();
    });

    test("Open document points at the document view", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      await page.getByRole("button", { name: /^Source 2, / }).click();
      const open = page.getByRole("link", { name: "Open document" });
      await expect(open).toHaveAttribute("href", "/library/doc-safety");
      await open.click();
      await expect(page).toHaveURL(/\/library\/doc-safety$/);
      await expect(page.getByRole("heading", { level: 1, name: "Sample Lab Safety" })).toBeVisible();
    });

    test("Tab reaches each marker and Enter opens the rail", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      await expect(page.getByRole("button", { name: /^Source 1, / })).toBeVisible();
      await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
      const focusedName = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
      let name = "";
      for (let step = 0; step < 120 && !name.startsWith("Source 1, "); step += 1) {
        await page.keyboard.press("Tab");
        name = await focusedName();
      }
      expect(name).toBe("Source 1, Grade 7 Ecosystems (sample), page 2");
      // Focus shows the preview too.
      await expect(page.getByRole("tooltip")).toContainText("Grade 7 Ecosystems (sample)");
      await page.keyboard.press("Tab");
      expect(await focusedName()).toBe("Source 2, Sample Lab Safety, page 1");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { name: "Sources" })).toBeVisible();
      await expect(page.getByText("Page 1 of 2")).toBeVisible();
      await expect(page.getByRole("button", { name: "Close sources" })).toBeFocused();
    });

    test("Sources (n) lists each cited document and a follow-up sends a question", async ({ page }) => {
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      const row = page.getByRole("group", { name: "Sources (2)" });
      await expect(row).toBeVisible();
      await expect(row).toContainText("Grade 7 Ecosystems (sample)");
      await expect(row).toContainText("Sample Lab Safety");
      const followUps = page.getByRole("group", { name: "Follow-up questions" });
      await expect(followUps.getByRole("button")).toHaveCount(2);
      await followUps.getByRole("button", { name: "What are the lab safety rules?" }).click();
      // The question joins this chat as a sent question (the first answer's button is the other match).
      await expect(page.getByText("What are the lab safety rules?", { exact: true })).toHaveCount(2);
      // The answer streams into the same chat and lists its own source.
      await expect(page.getByRole("group", { name: "Sources (1)" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
      expect(page.url()).toContain("/chat/thread-ecosystems");
    });

    test("on a phone Tab cycles Close, Open document and back while the pages load", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      // Hold the page text back: Previous and Next stay disabled, so the cycle is Close and Open document.
      await page.route("**/api/harness/library/doc-ecosystems", (route) => route.abort());
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      await page.getByRole("button", { name: /^Source 1, / }).click();
      const rail = page.getByRole("dialog", { name: "Source" });
      const close = rail.getByRole("button", { name: "Close sources" });
      const open = rail.getByRole("link", { name: "Open document" });
      await expect(close).toBeFocused();
      await expect(rail.getByRole("button", { name: "Next page" })).toBeDisabled();
      await page.keyboard.press("Tab");
      await expect(open).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(close).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(open).toBeFocused();
    });

    test("on a phone Tab reaches Previous and Next once the pages have loaded", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      await page.getByRole("button", { name: /^Source 1, / }).click();
      const rail = page.getByRole("dialog", { name: "Source" });
      await expect(rail.getByText("Page 2 of 4")).toBeVisible();
      await expect(rail.getByRole("button", { name: "Close sources" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(rail.getByRole("button", { name: "Previous page" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(rail.getByRole("button", { name: "Next page" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(rail.getByRole("link", { name: "Open document" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(rail.getByRole("button", { name: "Close sources" })).toBeFocused();
    });

    test("a preview closes when the page scrolls or resizes, and does not return after a mouse user closes the rail with Esc", async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 360 });
      await login(page, "faculty");
      await page.goto("/chat/thread-ecosystems");
      const marker = page.getByRole("button", { name: /^Source 1, / });
      await expect(marker).toBeVisible();
      // Keyboard focus shows the preview, scrolling the chat closes it.
      await page.keyboard.press("Shift");
      await marker.focus();
      await expect(page.getByRole("tooltip")).toBeVisible();
      const scrolled = await marker.evaluate((element) => {
        for (let node = element.parentElement; node; node = node.parentElement) {
          if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) {
            node.scrollTop += 40;
            return node.scrollTop > 0;
          }
        }
        return false;
      });
      expect(scrolled).toBe(true);
      await expect(page.getByRole("tooltip")).toHaveCount(0);
      // Resizing closes it too.
      await marker.blur();
      await marker.focus();
      await expect(page.getByRole("tooltip")).toBeVisible();
      await page.setViewportSize({ width: 1180, height: 360 });
      await expect(page.getByRole("tooltip")).toHaveCount(0);
      // A mouse user: click opens the rail, Esc closes it, focus returns to the marker, and no preview appears.
      await page.setViewportSize({ width: 1280, height: 720 });
      await marker.click();
      await expect(page.getByRole("heading", { name: "Sources" })).toBeVisible();
      // The pointer leaves the marker (the chat reflows around the rail); only the focus return is under test.
      await page.mouse.move(5, 5);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("heading", { name: "Sources" })).toHaveCount(0);
      await expect(marker).toBeFocused();
      await expect(page.getByRole("tooltip")).toHaveCount(0);
    });

    test("GET library/:id returns the pages and only the asker's own chats", async ({ page }) => {
      await login(page, "faculty");
      const list = await api<{ documents: { id: string; pageCount: number }[] }>(page, "GET", "library");
      expect(list.data.documents.length).toBeGreaterThan(0);
      for (const doc of list.data.documents) {
        const read = await api<RailRead>(page, "GET", `library/${doc.id}`);
        expect(read.status).toBe(200);
        expect(read.data.pages.length).toBe(doc.pageCount);
        expect(read.data.document.id).toBe(doc.id);
      }
      // Page text is read one document at a time: the list and the document body leave it out.
      expect(list.data.documents.some((doc) => "pages" in doc)).toBe(false);
      const eco = await api<RailRead>(page, "GET", "library/doc-ecosystems");
      expect("pages" in eco.data.document).toBe(false);
      // Only `library/:id` is a document read.
      expect((await api<{ pages?: unknown }>(page, "GET", "library/doc-ecosystems/extra")).data.pages).toBeUndefined();
      expect(eco.data.citedBy).toEqual([{ threadId: "thread-ecosystems", title: "Grade 7 ecosystems" }]);
      expect(eco.data.pages[1]).toContain("A food web shows how energy moves through producers, consumers, and decomposers.");
      // Another school's page and another teacher's private page are not found.
      expect((await api(page, "GET", "library/doc-north-attendance")).status).toBe(404);
      expect((await api(page, "GET", "library/doc-nope")).status).toBe(404);
      await login(page, "mira");
      expect((await api(page, "GET", "library/doc-notes")).status).toBe(404);
      const theirs = await api<RailRead>(page, "GET", "library/doc-ecosystems");
      expect(theirs.status).toBe(200);
      expect(theirs.data.citedBy).toEqual([]);
    });
  });
});
