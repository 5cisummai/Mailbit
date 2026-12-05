import { RedisClient } from "bun";
import type { boundedSummary } from "./categorization";

let connection: Promise<RedisClient> | undefined;

async function connectStore() {
  const url = process.env.CATEGORIZATION_REDIS_URL;
  if (!url) throw Object.assign(new Error("CATEGORIZATION_REDIS_URL is required for categorization"), { code: "REDIS_NOT_CONFIGURED" });
  const client = new RedisClient(url, { autoReconnect: false });
  try {
    await client.connect();
    const [snapshots, appendOnly] = await Promise.all([
      client.send("CONFIG", ["GET", "save"]),
      client.send("CONFIG", ["GET", "appendonly"]),
    ]);
    if (snapshots.save !== "" || appendOnly.appendonly !== "no") {
      throw Object.assign(new Error("Categorization Redis must disable snapshots and append-only persistence"), { code: "REDIS_PERSISTENCE_ENABLED" });
    }
    return client;
  } catch (error) {
    client.close();
    throw error;
  }
}

async function readyStore() {
  const pending = connection ??= connectStore();
  try {
    const client = await pending;
    if (client.connected) return client;
    throw Object.assign(new Error("Categorization Redis disconnected"), { code: "REDIS_DISCONNECTED" });
  } catch (error) {
    if (connection === pending) connection = undefined;
    throw error;
  }
}

type Payload = ReturnType<typeof boundedSummary>;
const key = (id: string) => "mailbit:categorization:" + id;

export async function savePayload(id: string, payload: Payload, expiresAt: Date) {
  const store = await readyStore();
  await store.send("SET", [key(id), JSON.stringify(payload), "PXAT", String(expiresAt.getTime()), "NX"]);
}

export async function readPayload(id: string) {
  const store = await readyStore();
  const value = await store.get(key(id));
  return value === null ? null : JSON.parse(value) as Payload;
}

export async function removePayloads(ids: (string | null)[]) {
  const keys = ids.flatMap((id) => id ? [key(id)] : []);
  if (!keys.length) return;
  try {
    const store = await readyStore();
    await store.send("UNLINK", keys);
  } catch {
    // Absolute expiry also covers interrupted cleanup and store outages.
    console.warn("Could not remove categorization payload immediately");
  }
}
