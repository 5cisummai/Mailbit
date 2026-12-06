import { gateway, wrapLanguageModel } from "ai";
import { Hono } from "hono";
import { stream } from "hono/streaming";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { sessionMiddleware } from "../../middleware/session";
import { createMailbitAgent } from "../../services/agent-service";
import { BillingError } from "../../services/billing";
import { agentBilling } from "../../services/agent-billing";
import {
  beginAgentTurn, completeAgentTurn, failAgentTurn, listAgentConversations, loadAgentConversation,
} from "../../services/agent-conversations";
import type { AgentActivity } from "../../db/app-schema";
import { MailError, ownedMailbox } from "../../services/mail";
import type { AppEnv } from "../../types/context";

const chatInput = z.strictObject({
  mailboxId: z.string().min(1).max(512).optional(),
  conversationId: z.uuid().optional(),
  text: z.string().trim().min(1).max(6_000),
});

const summaryEvent = z.object({
  type: z.enum([
    "response.reasoning_summary_part.added",
    "response.reasoning_summary_text.delta",
    "response.reasoning_summary_text.done",
    "response.reasoning_summary_part.done",
  ]),
  item_id: z.string(),
  summary_index: z.number().int(),
  delta: z.string().optional(),
  text: z.string().optional(),
});

function chatError(error: unknown) {
  return error instanceof BillingError || error instanceof MailError
    ? error.message
    : "The agent couldn’t complete your request. Try again.";
}

export function agentChatRoutes(model: Parameters<typeof wrapLanguageModel>[0]["model"] = gateway("openai/gpt-6-luna")) {
  const router = new Hono<AppEnv>();
  router.use("*", sessionMiddleware, async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (!c.get("session")) return c.json({ message: "Unauthorized." }, 401);
    await next();
  });
  router.get("/conversations", async (c) => c.json({
    conversations: await listAgentConversations(c.get("session")!.user.id),
  }));
  router.get("/conversations/:id", async (c) => {
    try {
      return c.json(await loadAgentConversation(c.get("session")!.user.id, c.req.param("id")));
    } catch (error) {
      if (error instanceof MailError && error.status === 404) return c.json({ message: error.message }, 404);
      return c.json({ message: "Couldn’t load the conversation. Try again." }, 503);
    }
  });
  router.post("/chat", bodyLimit({ maxSize: 48 * 1024 }), async (c) => {
    const { user } = c.get("session")!;
    const parsed = chatInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ message: "Invalid chat messages." }, 400);

    let pendingTurn: string | undefined;
    try {
      if (parsed.data.mailboxId) await ownedMailbox(user.id, parsed.data.mailboxId);
      const { conversation, turnId, history } = await beginAgentTurn(user.id, parsed.data);
      pendingTurn = turnId;
      const startedAt = performance.now();
      const mailbox = conversation.mailboxId ? await ownedMailbox(user.id, conversation.mailboxId) : undefined;
      const meteredModel = wrapLanguageModel({
        model,
        middleware: agentBilling(user.id),
      });
      const createAgent = (onActivity?: (activity: AgentActivity) => void) =>
        createMailbitAgent(meteredModel, user.id, mailbox ? {
          mailboxId: mailbox.id,
          headers: c.req.raw.headers,
          selectedEmailIds: [],
          hasGrant: (grant) => grant === "email.search" || grant === "email.read" ||
            grant === "email.read.metadata" || grant === "email.read.content",
        } : undefined, onActivity);
      const prompt = history.flatMap(({ prompt, reply }) => [
        { role: "user" as const, content: prompt },
        { role: "assistant" as const, content: reply ?? "" },
      ]);
      prompt.push({ role: "user", content: parsed.data.text });

      if (c.req.header("Accept") === "application/x-ndjson") {
        c.header("Content-Type", "application/x-ndjson; charset=utf-8");
        c.header("X-Accel-Buffering", "no");
        return stream(c, async (output) => {
          const disconnected = new AbortController();
          output.onAbort(() => disconnected.abort());
          const signal = AbortSignal.any([c.req.raw.signal, disconnected.signal]);
          try {
            const write = (event: object) => output.writeln(JSON.stringify(event));
            await write({ type: "conversation", id: conversation.id, turnId });
            const activities = new Map<string, AgentActivity>();
            const notes: string[] = [];
            const publish = (activity: AgentActivity) => {
              if (signal.aborted) return;
              activities.set(activity.id, activity);
              void write({ type: "activity", activity });
            };
            const result = await createAgent(publish).stream({
              messages: prompt,
              abortSignal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
            });
            let text = "";
            const summaries = new Map<string, { id: string; startedAt: number; text: string }>();
            const maxSummaryLength = 4_000;
            for await (const part of result.fullStream) {
              if (signal.aborted) break;
              if (part.type === "text-delta") {
                text += part.text;
                await write({ type: "text-delta", text: part.text });
              } else if (part.type === "finish-step" && part.finishReason === "tool-calls" && text) {
                const note = text.trim();
                if (note) {
                  notes.push(note);
                  await write({ type: "progress", text: note });
                }
                text = "";
              } else if (part.type === "raw") {
                // The Gateway's generic reasoning chunks are ambiguous. Only OpenAI's
                // explicitly labeled public summary events can supply displayed text.
                const parsedSummary = summaryEvent.safeParse(part.rawValue);
                if (!parsedSummary.success) continue;
                const event = parsedSummary.data;
                const key = `${event.item_id}:${event.summary_index}`;
                let entry = summaries.get(key);
                if (!entry) {
                  if (summaries.size >= 20) continue;
                  entry = { id: crypto.randomUUID(), startedAt: performance.now(), text: "" };
                  summaries.set(key, entry);
                }
                const previous = activities.get(entry.id);
                if (previous?.status === "done") continue;
                if (event.type === "response.reasoning_summary_text.delta") {
                  entry.text = (entry.text + (event.delta ?? "")).slice(0, maxSummaryLength);
                }
                const done = event.type.endsWith(".done");
                if (event.type === "response.reasoning_summary_text.done" && event.text) {
                  entry.text = event.text.slice(0, maxSummaryLength);
                }
                publish({
                  id: entry.id, action: "reasoning", status: done ? "done" : "running",
                  summary: entry.text,
                  ...(done ? { durationMs: Math.round(performance.now() - entry.startedAt) } : {}),
                });
              } else if (part.type === "error") {
                throw part.error;
              } else if (part.type === "abort") {
                throw new Error("Agent response was interrupted.");
              }
            }
            if (signal.aborted) return;
            if (!text.trim()) throw new MailError(502, "The agent didn’t return a reply. Try a shorter request.");
            const durationMs = Math.round(performance.now() - startedAt);
            await completeAgentTurn(turnId, {
              reply: text.trim(), activity: [...activities.values()].filter(({ status }) => status !== "running"),
              notes, durationMs,
            });
            await write({ type: "reply", text: text.trim(), conversationId: conversation.id, turnId, durationMs });
          } catch (error) {
            if (!signal.aborted) await output.writeln(JSON.stringify({ type: "error", message: chatError(error) }));
          } finally {
            await failAgentTurn(turnId).catch(() => console.error("Could not close agent turn."));
          }
        });
      }

      const result = await createAgent().generate({
        messages: prompt,
        abortSignal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(45_000)]),
      });
      const text = result.text.trim();
      if (!text) throw new MailError(502, "The agent didn’t return a reply. Try a shorter request.");
      const durationMs = Math.round(performance.now() - startedAt);
      await completeAgentTurn(turnId, { reply: text, activity: [], notes: [], durationMs });
      return c.json({ text, conversationId: conversation.id, turnId, durationMs });
    } catch (error) {
      if (pendingTurn) await failAgentTurn(pendingTurn).catch(() => console.error("Could not close agent turn."));
      if (error instanceof BillingError || error instanceof MailError) {
        return c.json({ message: error.message }, error.status as 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503);
      }
      return c.json({ message: chatError(error) }, 502);
    }
  });
  return router;
}
