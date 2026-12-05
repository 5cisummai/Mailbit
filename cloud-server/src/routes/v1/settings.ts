import { account } from "../../db/auth-schema";
import { semanticMailAvailable } from "../../services/semantic-mail";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { mailEmbeddingJob, userSettings } from "../../db/app-schema";
import { db } from "../../db/client";
import { sessionMiddleware } from "../../middleware/session";
import type { AppEnv } from "../../types/context";

const choices = {
  appearance: ["system", "light", "dark"],
  primaryColor: ["default", "violet", "blue", "teal", "green", "orange", "rose"],
  mailListDensity: ["comfortable", "balanced", "compact"],
  mailListAvatars: ["always", "photos", "never"],
  readingTextSize: ["small", "normal", "large"],
  markRead: ["opening", "after5", "after10", "manual"],
} as const;
const booleanKeys = ["mailListLabels", "mailListSnippets", "plainTextReading"] as const;

type Settings = { [K in keyof typeof choices]: (typeof choices)[K][number] } &
  { [K in (typeof booleanKeys)[number]]: boolean };
type SettingsPatch = Partial<Settings>;

function parsePatch(value: unknown): SettingsPatch | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0) return null;
  for (const [key, setting] of entries) {
    if (Object.hasOwn(choices, key)) {
      const allowed: readonly string[] = choices[key as keyof typeof choices];
      if (typeof setting !== "string" || !allowed.includes(setting)) return null;
    } else if (booleanKeys.some((name) => name === key)) {
      if (typeof setting !== "boolean") return null;
    } else {
      return null;
    }
  }
  return value as SettingsPatch;
}

export function publicSettings(row: typeof userSettings.$inferSelect | undefined): SettingsPatch {
  if (!row) return {};
  const keys = [...Object.keys(choices) as (keyof typeof choices)[], ...booleanKeys];
  return Object.fromEntries(keys.flatMap((key) => row[key] === null ? [] : [[key, row[key]]])) as SettingsPatch;
}

const settings = new Hono<AppEnv>();
settings.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
}, sessionMiddleware, async (c, next) => {
  if (!c.get("session")) return c.json({ error: "Unauthorized" }, 401);
  await next();
});

settings.get("/", async (c) => {
  const [row] = await db.select().from(userSettings).where(eq(userSettings.userId, c.get("session")!.user.id));
  return c.json({ settings: publicSettings(row) });
});

settings.patch("/", bodyLimit({ maxSize: 4096 }), async (c) => {
  if (c.req.header("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    return c.json({ error: "Expected application/json" }, 415);
  }
  const patch = parsePatch(await c.req.json().catch(() => null));
  if (!patch) return c.json({ error: "Invalid settings" }, 400);
  const userId = c.get("session")!.user.id;
  const [row] = await db.insert(userSettings).values({ userId, ...patch })
    .onConflictDoUpdate({ target: userSettings.userId, set: patch })
    .returning();
  return c.json({ settings: publicSettings(row) });
});

settings.get("/analytics", async (c) => {
  const [row] = await db.select({ enabled: userSettings.cloudAnalytics }).from(userSettings)
    .where(eq(userSettings.userId, c.get("session")!.user.id));
  return c.json({ enabled: row?.enabled === true });
});

settings.put("/analytics", bodyLimit({ maxSize: 128 }), async (c) => {
  if (c.req.header("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    return c.json({ error: "Expected application/json" }, 415);
  }
  const body = await c.req.json().catch(() => null);
  if (!body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean") {
    return c.json({ error: "Invalid analytics preference" }, 400);
  }
  const enabled: boolean = body.enabled;
  const userId = c.get("session")!.user.id;
  const id = enabled ? crypto.randomUUID() : null;
  await db.insert(userSettings).values({ userId, cloudAnalytics: enabled, cloudAnalyticsId: id })
    .onConflictDoUpdate({ target: userSettings.userId, set: {
      cloudAnalytics: enabled,
      ...(id ? { cloudAnalyticsId: sql`coalesce(${userSettings.cloudAnalyticsId}, ${id})` } : {}),
    } });
  return c.json({ enabled });
});

settings.get("/semantic-search", async (c) => {
  const [row] = await db.select({ generation: userSettings.semanticSearchGeneration })
    .from(userSettings).where(eq(userSettings.userId, c.get("session")!.user.id));
  return c.json({ enabled: Boolean(row?.generation), available: semanticMailAvailable() });
});

settings.put("/semantic-search", bodyLimit({ maxSize: 128 }), async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean") {
    return c.json({ error: "Invalid semantic search preference." }, 400);
  }
  const enabled: boolean = body.enabled;
  if (enabled && !semanticMailAvailable()) return c.json({ error: "Semantic search is unavailable." }, 503);
  const userId = c.get("session")!.user.id;
  await db.transaction(async (tx) => {
    const generation = enabled ? crypto.randomUUID() : null;
    await tx.insert(userSettings).values({ userId, semanticSearchGeneration: generation })
      .onConflictDoUpdate({ target: userSettings.userId, set: {
        semanticSearchGeneration: enabled ? sql`coalesce(${userSettings.semanticSearchGeneration}, ${generation})` : null,
      } });
    if (!enabled) {
      await tx.delete(mailEmbeddingJob).where(sql`${mailEmbeddingJob.mailboxId} in
        (select ${account.id} from ${account} where ${account.userId} = ${userId})`);
    }
  });
  return c.json({ enabled, available: semanticMailAvailable() });
});

export default settings;
