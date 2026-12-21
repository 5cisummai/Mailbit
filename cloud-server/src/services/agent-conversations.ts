import { and, desc, eq, lt, sql } from "drizzle-orm";
import { agentConversation, agentTurn } from "../db/app-schema";
import { db } from "../db/client";
import { MailError } from "./mail";

export function listAgentConversations(userId: string) {
  return db.select({
    id: agentConversation.id, mailboxId: agentConversation.mailboxId,
    title: agentConversation.title, updatedAt: agentConversation.updatedAt,
  }).from(agentConversation).where(eq(agentConversation.userId, userId))
    .orderBy(desc(agentConversation.updatedAt), desc(agentConversation.id));
}

export async function loadAgentConversation(userId: string, id: string) {
  const [conversation] = await db.select().from(agentConversation)
    .where(and(eq(agentConversation.id, id), eq(agentConversation.userId, userId)));
  if (!conversation) throw new MailError(404, "Conversation not found.");
  const turns = await db.select().from(agentTurn)
    .where(eq(agentTurn.conversationId, id)).orderBy(agentTurn.createdAt, agentTurn.id);
  return { id, title: conversation.title, mailboxId: conversation.mailboxId, turns };
}

export async function beginAgentTurn(userId: string, input: { conversationId?: string; mailboxId?: string; text: string }) {
  return db.transaction(async (tx) => {
    const id = input.conversationId ?? crypto.randomUUID();
    if (!input.conversationId) {
      await tx.insert(agentConversation).values({
        id, userId, mailboxId: input.mailboxId,
        title: input.text.replace(/\s+/g, " ").slice(0, 80),
      });
    }
    const [conversation] = await tx.select().from(agentConversation)
      .where(and(eq(agentConversation.id, id), eq(agentConversation.userId, userId))).for("update");
    if (!conversation) throw new MailError(404, "Conversation not found.");
    if (input.mailboxId !== undefined && input.mailboxId !== conversation.mailboxId) {
      throw new MailError(400, "Start a new conversation to change mailboxes.");
    }
    const pending = and(eq(agentTurn.conversationId, id), eq(agentTurn.status, "pending"));
    await tx.update(agentTurn).set({ status: "failed" }).where(and(
      pending, lt(agentTurn.createdAt, sql`now() - interval '2 minutes'`),
    ));
    const [running] = await tx.select({ id: agentTurn.id }).from(agentTurn).where(pending).limit(1);
    if (running) throw new MailError(409, "A reply is already in progress.");

    const history = await tx.select({ prompt: agentTurn.prompt, reply: agentTurn.reply }).from(agentTurn)
      .where(and(eq(agentTurn.conversationId, id), eq(agentTurn.status, "completed")))
      .orderBy(desc(agentTurn.createdAt), desc(agentTurn.id)).limit(6);
    const turnId = crypto.randomUUID();
    await tx.insert(agentTurn).values({ id: turnId, conversationId: id, prompt: input.text });
    await tx.update(agentConversation).set({ updatedAt: new Date() }).where(eq(agentConversation.id, id));
    return { conversation, turnId, history: history.reverse() };
  });
}

export async function completeAgentTurn(
  id: string, result: Required<Pick<typeof agentTurn.$inferInsert, "reply" | "activity" | "notes" | "durationMs">>,
) {
  const [saved] = await db.update(agentTurn).set({ ...result, status: "completed" })
    .where(and(eq(agentTurn.id, id), eq(agentTurn.status, "pending"))).returning({ id: agentTurn.id });
  if (!saved) throw new Error("The agent turn could not be saved.");
}

export async function failAgentTurn(id: string) {
  await db.update(agentTurn).set({ status: "failed" })
    .where(and(eq(agentTurn.id, id), eq(agentTurn.status, "pending")));
}
