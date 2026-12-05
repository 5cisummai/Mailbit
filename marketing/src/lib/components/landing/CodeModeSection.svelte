<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import hljs from 'highlight.js/lib/core';
	import javascript from 'highlight.js/lib/languages/javascript';

	hljs.registerLanguage('javascript', javascript);

	const useCases = [
		{
			title: 'Flag incoming invoices',
			description: 'Give new invoices high priority so they stand out in your inbox.',
			code: `mailbit.on("email.received", async ({ email }) => {
  if (!email.subject.toLowerCase().includes("invoice")) return;
  await mailbit.email.setPriority(email.id, "high");
});`
		},
		{
			title: 'Turn emails into tasks',
			description: 'Create a task for each selected email, with a link back to the original message.',
			code: `mailbit.command("Create reply tasks", async ({ selection }) => {
  for (const email of selection.emails) {
    await mailbit.task.create({
      title: "Reply to " + email.subject,
      source: { type: "email", id: email.id },
    });
  }
});`
		},
		{
			title: 'Draft a reply for review',
			description: 'Save a quick acknowledgment in Drafts so you can review it before sending.',
			code: `mailbit.command("Draft acknowledgment", async ({ selection }) => {
  const [email] = selection.emails;
  if (!email) return;

  await mailbit.email.createDraft({
    to: [email.from.address],
    subject: "Re: " + email.subject,
    body: "Thanks for sending this. I'll take a look.",
    replyTo: email.id,
  });
});`
		},
		{
			title: 'Sort project updates automatically',
			description: 'Put messages from a project address into an existing category as they arrive.',
			code: `mailbit.on("email.received", async ({ email }) => {
  if (email.from.address !== "updates@example.com") return;
  await mailbit.email.categorize(email.id, "Project updates");
});`
		}
	].map((useCase) => ({
		...useCase,
		// Highlight.js escapes the static examples before adding token markup.
		highlightedCode: hljs.highlight(useCase.code, { language: 'javascript' }).value
	}));
</script>

<section aria-labelledby="code-mode-title" class="border-t border-border px-5 py-16 text-center sm:px-8 md:py-24">
	<span class="inline-flex rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
		Coming soon
	</span>
	<h2 id="code-mode-title" class="mt-5 text-2xl leading-snug tracking-tight text-foreground sm:text-3xl">
		Code mode for Mailbit
	</h2>
	<p class="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
		Automate your inbox with JavaScript you or your agents write.
	</p>

	<div class="mx-auto mt-10 max-w-5xl divide-y divide-border overflow-hidden rounded-xl border border-border text-left">
		{#each useCases as useCase, index (useCase.title)}
			<details name="code-mode-use-cases" open={index === 0} class="group">
				<summary class="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-sm font-medium hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-6 [&::-webkit-details-marker]:hidden">
					{useCase.title}
					<ChevronDown class="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-200 group-open:rotate-180" aria-hidden="true" />
				</summary>
				<div class="grid border-t border-border md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
					<p class="self-center p-5 text-sm leading-relaxed text-muted-foreground sm:p-6">
						{useCase.description}
					</p>
					<div class="code-example min-w-0 border-t border-border bg-muted/40 p-5 md:border-l md:border-t-0">
						<pre class="whitespace-pre-wrap wrap-anywhere font-mono text-xs leading-6"><code>{@html useCase.highlightedCode}</code></pre>
					</div>
				</div>
			</details>
		{/each}
	</div>
</section>

<style>
	.code-example :global(.hljs-keyword) { color: light-dark(#9c2466, #ffa1d4); }
	.code-example :global(.hljs-string) { color: light-dark(#176945, #85dbaf); }
	.code-example :global(.hljs-title),
	.code-example :global(.hljs-property) { color: light-dark(#245aa5, #a4c9ff); }

	@media (prefers-reduced-motion: no-preference) {
		@supports (interpolate-size: allow-keywords) and selector(details::details-content) {
			details::details-content {
				interpolate-size: allow-keywords;
				block-size: 0;
				overflow: clip;
				transition: block-size 220ms ease, content-visibility 220ms allow-discrete;
			}

			details[open]::details-content {
				block-size: auto;
			}
		}
	}
</style>
