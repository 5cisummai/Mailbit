import { markInterruptedRuleRuns, runRuleJobOnce } from "./services/rule-jobs";
import { runMailEmbeddingOnce, semanticMailAvailable } from "./services/semantic-mail";
import { diagnostic, diagnosticError } from "./lib/diagnostics";
import { runBackfillOnce, runCategorizationOnce } from "./services/categorization-jobs";
import { incomingSyncEnabled, runIncomingSyncOnce } from "./services/categorization-sync";

const model = process.env.CATEGORIZATION_MODEL || "typesafe-ai/jev";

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

/** Run categorization drains in-process alongside the API. Safe to call once at startup. */
export function startCategorizationWorker() {
  const priority = { incomingStreak: 0 };
  diagnostic("categorization.worker_started", { incomingSync: incomingSyncEnabled() });
  const tasks = [
    drain("classification jobs", () => runCategorizationOnce(model, undefined, priority)),
    drain("backfill jobs", runBackfillOnce),
    drain("mail rules", async () => {
      if (await runRuleJobOnce()) return true;
      await markInterruptedRuleRuns();
      return false;
    }),
  ];
  if (incomingSyncEnabled()) tasks.push(drain("mailbox sync", runIncomingSyncOnce));
  if (semanticMailAvailable()) tasks.push(drain("mail embeddings", runMailEmbeddingOnce));
  void Promise.all(tasks);
}

if (import.meta.main) startCategorizationWorker();
