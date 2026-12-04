import { sql } from "../db/client";

let probe: Promise<boolean> | undefined;

export async function databaseReady(): Promise<boolean> {
  // Share a pending query so readiness traffic cannot fill the pool during an outage.
  probe ??= sql`select 1`.then(() => true, () => false).finally(() => {
    probe = undefined;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      probe,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 1500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
