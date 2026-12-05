import { diagnostic, diagnosticError } from "./lib/diagnostics";
import { runBackfillOnce, runCategorizationOnce } from "./services/categorization-jobs";
import { incomingSyncEnabled, runIncomingSyncOnce } from "./services/categorization-sync";

const model = process.env.CATEGORIZATION_MODEL || "typesafe-ai/jev";
const priority = { incomingStreak: 0 };

async function drain(name: string, runOnce: () => Promise<boolean>) {
  while (true) {
    try {
      if (await runOnce()) continue;
    } catch (error) {
      diagnostic("categorization.worker_loop_failed", { loop: name, ...diagnosticError(error) });
    }
    await Bun.sleep(2000);
  }
}

diagnostic("categorization.worker_started", { redisConfigured: !!process.env.CATEGORIZATION_REDIS_URL, incomingSync: incomingSyncEnabled() });

const tasks = [
  drain("classification jobs", () => runCategorizationOnce(model, undefined, priority)),
  drain("backfill jobs", runBackfillOnce),
];
if (incomingSyncEnabled()) tasks.push(drain("mailbox sync", runIncomingSyncOnce));
await Promise.all(tasks);
