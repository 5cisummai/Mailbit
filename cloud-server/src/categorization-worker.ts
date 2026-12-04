import { runCategorizationOnce } from "./services/categorization-jobs";

const model = process.env.CATEGORIZATION_MODEL || "typesafe-ai/jev";

while (true) {
  try {
    if (await runCategorizationOnce(model)) continue;
  } catch {
    console.error("Categorization worker could not process its queue");
  }
  await Bun.sleep(2000);
}
