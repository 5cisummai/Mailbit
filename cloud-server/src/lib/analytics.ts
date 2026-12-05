import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { PostHog } from "posthog-node";
import { userSettings } from "../db/app-schema";
import { db } from "../db/client";

let client: PostHog | undefined;
let pending = 0;

type CloudEvent =
  | { name: "paid_plan_activated"; properties: { plan: "plus" | "pro" } }
  | { name: "categorization_setup_finished"; properties: { outcome: "success" } };

export function captureCloudEvent(userId: string, event: CloudEvent, transitionId: string, timestamp: Date) {
  const token = process.env.MAILBIT_POSTHOG_PROJECT_TOKEN;
  if (!token?.startsWith("phc_") || pending >= 32) return;
  pending++;
  void (async () => {
    const [settings] = await db.select({
      enabled: userSettings.cloudAnalytics,
      id: userSettings.cloudAnalyticsId,
    }).from(userSettings).where(eq(userSettings.userId, userId));
    if (!settings?.enabled || !settings.id) return;
    client ??= new PostHog(token, {
      host: "https://us.i.posthog.com",
      disableGeoip: true,
      requestTimeout: 2000,
      fetchRetryCount: 0,
    });
    const hash = createHash("sha256").update(event.name + ":" + transitionId).digest("hex");
    const uuid = [hash.slice(0, 8), hash.slice(8, 12), "4" + hash.slice(13, 16), "8" + hash.slice(17, 20), hash.slice(20, 32)].join("-");
    await client.captureImmediate({
      distinctId: settings.id,
      event: event.name,
      uuid,
      timestamp,
      properties: { ...event.properties, schema_version: 1, $process_person_profile: false },
    });
  })().catch(() => {}).finally(() => { pending--; });
}
