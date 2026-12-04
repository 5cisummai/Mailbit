import { runBackfillOnce, runCategorizationOnce } from "./services/categorization-jobs";
import { incomingSyncEnabled, runIncomingSyncOnce } from "./services/categorization-sync";

const model = process.env.CATEGORIZATION_MODEL || "typesafe-ai/jev";
const priority = { incomingStreak: 0 };

async function drain(name: string, runOnce: () => Promise<boolean>) {
  while (true) {
    try {
      if (await runOnce()) continue;
    } catch {
      console.error(`Categorization worker could not process ${name}`);
    }
    await Bun.sleep(2000);
  }
}

const tasks = [
  drain("classification jobs", () => runCategorizationOnce(model, undefined, priority)),
  drain("backfill jobs", runBackfillOnce),
];
if (incomingSyncEnabled()) tasks.push(drain("mailbox sync", runIncomingSyncOnce));
await Promise.all(tasks);
