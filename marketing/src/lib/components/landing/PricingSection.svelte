<script lang="ts">
	import { Infinity, Keyboard, Mail, Sparkles } from '@lucide/svelte';
</script>

<section id="pricing" aria-labelledby="pricing-title" class="scroll-mt-16 border-y border-border bg-muted/35 px-5 py-16 sm:px-8 md:py-24">
	<h2 id="pricing-title" class="text-center text-2xl leading-snug tracking-tight text-foreground sm:text-3xl">
		Free during beta
	</h2>

	<article class="mx-auto mt-8 max-w-sm rounded-2xl border border-border bg-background p-6 sm:p-8">
		<h3 class="font-serif text-2xl tracking-tight">Free</h3>
		<p class="mt-4 text-4xl font-semibold tracking-tight">
			$0<span class="ml-1 text-sm font-normal tracking-normal text-muted-foreground">/ month</span>
		</p>
		<a href="#download" class="mt-6 block rounded-full border border-border px-4 py-2.5 text-center text-sm font-medium transition-colors hover:bg-muted">Download Mailbit</a>
		<ul role="list" aria-label="Included in the Free plan" class="mb-1 mt-8 space-y-4 text-sm leading-relaxed">
			<li class="flex items-start gap-3"><Infinity class="mt-0.5 size-4 shrink-0" aria-hidden="true" />Unlimited emails with no Mailbit quota</li>
			<li class="flex items-start gap-3"><Mail class="mt-0.5 size-4 shrink-0" aria-hidden="true" />Connect Gmail and Outlook accounts</li>
			<li class="flex items-start gap-3"><Keyboard class="mt-0.5 size-4 shrink-0" aria-hidden="true" />Search, labels, and keyboard shortcuts</li>
			<li class="flex items-start gap-3"><Sparkles class="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span>Almost unlimited AI filters <span class="block text-xs text-muted-foreground">Monthly usage limit applies.</span></span></li>
		</ul>
	</article>
</section>
