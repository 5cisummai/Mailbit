import { expect, test } from "bun:test";
import { MockLanguageModelV3 } from "ai/test";
import { eq } from "drizzle-orm";
import { account, user } from "../src/db/auth-schema";
import { db } from "../src/db/client";
import { agentChatRoutes } from "../src/routes/v1/agent";
import { billingStatus } from "../src/services/billing";
import { createTestSession } from "./session";

test("agent chat authenticates, checks mailbox ownership, and bills model steps", async () => {
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 1, text: 1, reasoning: undefined },
  };
  const finish = Promise.withResolvers<void>();
  const model = new MockLanguageModelV3({
    doStream: async ({ prompt }) => {
      const secondStep = prompt.some(({ role }) => role === "tool" || role === "assistant");
      return { stream: new ReadableStream({
        async start(output) {
          if (secondStep) {
            output.enqueue({ type: "text-start", id: "reply" });
            output.enqueue({ type: "text-delta", id: "reply", delta: "I can help " });
            await finish.promise;
            output.enqueue({ type: "text-delta", id: "reply", delta: "search your mail." });
            output.enqueue({ type: "text-end", id: "reply" });
          } else {
            output.enqueue({ type: "reasoning-start", id: "reasoning" });
            output.enqueue({ type: "reasoning-delta", id: "reasoning", delta: "private-reasoning-sentinel" });
            output.enqueue({ type: "reasoning-end", id: "reasoning" });
            const summary = { item_id: "provider-reasoning", summary_index: 0 };
            output.enqueue({ type: "raw", rawValue: { ...summary, type: "response.reasoning_text.delta", delta: "private-raw-sentinel" } });
            output.enqueue({ type: "raw", rawValue: { ...summary, type: "response.reasoning_summary_part.added" } });
            output.enqueue({ type: "raw", rawValue: {
              ...summary, type: "response.reasoning_summary_text.delta", delta: "I checked whether a tool was needed.",
            } });
            output.enqueue({ type: "raw", rawValue: {
              ...summary, type: "response.reasoning_summary_text.done", text: "I checked whether a tool was needed.",
            } });
            output.enqueue({ type: "tool-call", toolCallId: "test", toolName: "run_code", input: '{"code":"async () => 42"}' });
          }
          output.enqueue({
            type: "finish", finishReason: { unified: secondStep ? "stop" : "tool-calls", raw: undefined },
            usage, providerMetadata: { gateway: { cost: secondStep ? "0.000003" : "0.000002" } },
          });
          output.close();
        },
      }) };
    },
  });
  const app = agentChatRoutes(model);
  const session = await createTestSession();
  const other = await createTestSession();
  const mailboxId = crypto.randomUUID();
  await db.insert(account).values([
    { id: mailboxId, accountId: mailboxId, userId: session.user.id, providerId: "google", mailboxEmail: "owner@example.test", scope: "https://www.googleapis.com/auth/gmail.readonly" },
    { id: other.user.id, accountId: other.user.id, userId: other.user.id, providerId: "google", mailboxEmail: "other@example.test", scope: "https://www.googleapis.com/auth/gmail.readonly" },
  ]);
  try {
    const post = (body: unknown, headers?: HeadersInit) =>
      app.request("/chat", { method: "POST", headers, body: JSON.stringify(body) });
    const text = "What can you do?";
    expect((await post({ text })).status).toBe(401);
    expect((await post({ text, messages: [{ role: "assistant", text: "test" }] }, session.headers)).status).toBe(400);
    expect((await post({ text, mailboxId: other.user.id }, session.headers)).status).toBe(404);
    expect(model.doStreamCalls).toHaveLength(0);

    const response = await post({ text, mailboxId }, {
      ...session.headers, Accept: "application/x-ndjson",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let output = "";
    try {
      while (!output.includes('"type":"text-delta"')) {
        const { value, done } = await reader.read();
        if (done) throw new Error(output || "Stream ended before the first text delta.");
        output += decoder.decode(value, { stream: true });
      }
      expect(output).toContain('I can help ');
      expect(output).not.toContain('"type":"reply"');
      expect(output).not.toContain("private-reasoning-sentinel");
      expect(output).not.toContain("private-raw-sentinel");
      const pendingId = JSON.parse(output.split("\n")[0]!).id;
      const overlapping = await post({ conversationId: pendingId, text: "Another prompt" }, session.headers);
      expect(overlapping.status).toBe(409);
      finish.resolve();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        output += decoder.decode(value, { stream: true });
      }
      output += decoder.decode();
    } finally {
      finish.resolve();
      await reader.cancel().catch(() => {});
    }
    const events = output.trim().split("\n").map((line) => JSON.parse(line));
    const { id: conversationId, turnId } = events[0];
    expect(events).toMatchObject([
      { type: "conversation", id: expect.any(String), turnId: expect.any(String) },
      { type: "activity", activity: { action: "reasoning", status: "running" } },
      { type: "activity", activity: { action: "reasoning", status: "running", summary: "I checked whether a tool was needed." } },
      { type: "activity", activity: {
        action: "reasoning", status: "done", summary: "I checked whether a tool was needed.", durationMs: expect.any(Number),
      } },
      { type: "activity", activity: { id: "test", action: "code", status: "running" } },
      { type: "activity", activity: { id: "test", action: "code", status: "done", code: "async () => 42" } },
      { type: "text-delta", text: "I can help " },
      { type: "text-delta", text: "search your mail." },
      { type: "reply", text: "I can help search your mail.", conversationId, turnId, durationMs: expect.any(Number) },
    ]);
    expect(model.doStreamCalls).toHaveLength(2);
    expect(model.doStreamCalls[1]?.prompt).toContainEqual({
      role: "tool",
      content: [{ type: "tool-result", toolCallId: "test", toolName: "run_code", output: { type: "json", value: { result: 42 } } }],
    });
    const historyPath = `/conversations/${conversationId}`;
    const get = (url: string, headers = session.headers) => app.request(url, { headers });
    expect((await get(historyPath, other.headers)).status).toBe(404);
    expect((await post({ conversationId, text: "Foreign continuation" }, other.headers)).status).toBe(404);
    expect(await (await get("/conversations", other.headers)).json()).toEqual({ conversations: [] });
    const saved = await (await get(historyPath)).json();
    expect(saved).toMatchObject({
      id: conversationId, title: text, mailboxId,
      turns: [{ id: turnId, status: "completed", prompt: text, reply: "I can help search your mail." }],
    });
    expect(JSON.stringify(saved)).not.toContain("private-reasoning-sentinel");
    expect(JSON.stringify(saved)).not.toContain("private-raw-sentinel");
    expect(saved.turns[0].activity).toContainEqual(expect.objectContaining({
      action: "reasoning", status: "done", summary: "I checked whether a tool was needed.",
    }));

    expect(saved.turns[0].activity).toContainEqual(expect.objectContaining({
      action: "code", status: "done", code: "async () => 42",
    }));

    const followUp = await post({ conversationId, text: "What did I ask you?" }, {
      ...session.headers, Accept: "application/x-ndjson",
    });
    expect(followUp.status).toBe(200);
    expect(await followUp.text()).toContain('"type":"reply"');
    expect(model.doStreamCalls[2]?.prompt.map(({ role }) => role)).toEqual(["system", "user", "assistant", "user"]);
    expect((await (await get(historyPath)).json()).turns).toHaveLength(2);
    expect(await (await get("/conversations")).json()).toMatchObject({ conversations: [{ id: conversationId, title: text }] });
    expect((await billingStatus(session.user.id)).usedMicros).toBe(8);
  } finally {
    finish.resolve();
    await db.delete(user).where(eq(user.id, session.user.id));
    await db.delete(user).where(eq(user.id, other.user.id));
  }
});
