import type {} from "@mailbit/capabilities/global";
function senderDomain(email: import("@mailbit/capabilities").EmailSnapshot) {
  return email.from.address.split("@").pop()?.toLowerCase();
}

mailbit.on("email.received", async ({ email }) => {
  if (senderDomain(email) !== "usc.edu") return;

  await mailbit.email.categorize(email.id, "Research");
  await mailbit.email.setPriority(email.id, "high");
});
mailbit.command("Create reply tasks", async ({ selection }) => {
  for (const email of selection.emails) {
    const needsReply = await mailbit.ai.matches({
      emailId: email.id,
      instruction: "Does this message ask me for a reply?",
    });

    if (needsReply) {
      await mailbit.task.create({
        title: `Reply to ${email.subject || email.from.address}`,
        source: { type: "email", id: email.id },
      });
    }
  }
});
mailbit.on("email.received", async ({ email }) => {
  if (!email.subject.toLowerCase().includes("invoice")) return;

  await mailbit.scheduler.schedule({
    at: new Date(Date.now() + 86_400_000).toISOString(),
    handler: "checkInvoice",
    data: { emailId: email.id },
  });
});

mailbit.handler("checkInvoice", async ({ data }) => {
  if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.emailId !== "string") return;
  const email = await mailbit.email.get(data.emailId);
  if (email.isRead || email.isArchived) return;

  await mailbit.notify.send({
    title: "Unread invoice",
    body: email.subject,
    link: { type: "email", id: email.id },
  });
});

// @ts-expect-error Only declared events can be registered.
mailbit.on("email.deleted", () => {});
// @ts-expect-error Priority is an enum.
void mailbit.email.setPriority("email-id", "urgent");
mailbit.handler("check", (payload) => {
  // @ts-expect-error Scheduled jobs carry data, not a command selection.
  void payload.selection;
});
