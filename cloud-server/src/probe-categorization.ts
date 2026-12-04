import { classify, type Category } from "./services/categorization";

const fixtures: [Category, string, string][] = [
  ["primary", "Friday meeting", "Hi Sam, can we move our one-on-one to 3?"],
  ["updates", "Your order shipped", "Your package is scheduled to arrive tomorrow."],
  ["promotions", "Today only: 30% off", "Use code SPRING for a discount."],
  ["newsletters", "The Weekly Garden, issue 12", "This week: how to prune roses."],
  ["uncategorized", "…", ""],
];

let best: { model: string; score: number } | undefined;
for (const model of ["typesafe-ai/jev", "liquid/d1.2"]) {
  let score = 0;
  try {
    for (const [expected, subject, preview] of fixtures) {
      if (await classify({ sender: "fixture@example.invalid", subject, preview }, model) === expected) score++;
    }
    console.log(`${model}: ${score}/${fixtures.length}`);
    if (!best || score > best.score) best = { model, score };
  } catch (error) {
    console.error(`${model}: ${error instanceof Error ? error.message : "probe failed"}`);
  }
}
if (!best) process.exitCode = 1;
else console.log(`CATEGORIZATION_MODEL=${best.model}`);
