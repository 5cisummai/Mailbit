import type { boundedSummary } from "./categorization";

type Payload = ReturnType<typeof boundedSummary>;
type Entry = { payload: Payload; expiresAt: number };

const store = new Map<string, Entry>();
const maxEntries = 50_000;

function alive(entry: Entry | undefined, now = Date.now()) {
  return entry && entry.expiresAt > now ? entry : undefined;
}

function sweep(now = Date.now()) {
  for (const [id, entry] of store) {
    if (entry.expiresAt <= now) store.delete(id);
  }
}

export async function savePayload(id: string, payload: Payload, expiresAt: Date) {
  const deadline = expiresAt.getTime();
  const now = Date.now();
  if (deadline <= now) return;
  if (store.size >= maxEntries) sweep(now);
  if (store.size >= maxEntries) {
    throw Object.assign(new Error("Categorization payload store is full"), { code: "PAYLOAD_STORE_FULL" });
  }
  // Match Redis NX: keep the first queued excerpt for a payload ID.
  if (alive(store.get(id), now)) return;
  store.set(id, { payload, expiresAt: deadline });
}

export async function readPayload(id: string) {
  const now = Date.now();
  const entry = alive(store.get(id), now);
  if (!entry) {
    store.delete(id);
    return null;
  }
  return entry.payload;
}

export async function removePayloads(ids: (string | null)[]) {
  for (const id of ids) {
    if (id) store.delete(id);
  }
}
