<script lang="ts">
	import DownloadButton from '#lib/components/landing/DownloadButton.svelte';
	import { cn } from '#lib/utils';

	interface Props {
		class?: string;
		headline?: string;
		subheadline?: string;
	}

	let {
		class: className,
		headline = 'The AI assistant for teams that work in email.',
		subheadline =
			'Stay on top of conversations and keep opportunities moving. Available for Gmail and Outlook.'
	}: Props = $props();
</script>

<section
	class={cn(
		'relative overflow-hidden border-b border-border px-4 pb-16 pt-20 sm:px-6 sm:pb-24 sm:pt-28 lg:px-8 lg:pb-28 lg:pt-32',
		className
	)}
>
	<div
		aria-hidden="true"
		class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,#d8d8d8_1px,transparent_1px)] [background-size:22px_22px] opacity-70"
	></div>
	<div
		aria-hidden="true"
		class="pointer-events-none absolute inset-0 bg-gradient-to-b from-background/40 via-background/80 to-background"
	></div>

	<div class="relative mx-auto max-w-4xl text-center">
		<h1 class="text-2xl leading-snug tracking-tight text-foreground sm:text-3xl lg:text-4xl">
			{headline}
		</h1>

		<p
			class="mx-auto mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg sm:leading-8"
		>
			{subheadline}
		</p>

		<div class="mt-10 flex justify-center">
			<DownloadButton size="lg" />
		</div>
	</div>
</section>
