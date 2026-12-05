<script lang="ts">
	import ChartNoAxesColumn from '@lucide/svelte/icons/chart-no-axes-column';
	import Lock from '@lucide/svelte/icons/lock';
	import TimerOff from '@lucide/svelte/icons/timer-off';

	const cards = [
		{
			title: 'Zero data retention',
			description: 'AI requests go through Vercel AI Gateway with ZDR enforced.',
			icon: TimerOff
		},
		{
			title: 'No analytics by default',
			description: 'Product analytics stay off until you turn them on.',
			icon: ChartNoAxesColumn
		},
		{
			title: 'OS credential store',
			description: 'Desktop sessions stay in your system’s secure storage.',
			icon: Lock
		}
	] as const;
</script>

<section
	id="security"
	aria-labelledby="security-title"
	class="scroll-mt-16 border-b border-border px-5 py-16 text-center sm:px-8 md:py-24"
>
	<h2
		id="security-title"
		class="text-2xl leading-snug tracking-tight text-foreground sm:text-3xl"
	>
		Private by design
	</h2>
	<ul
		role="list"
		class="mx-auto mt-10 grid max-w-4xl gap-4 text-left sm:grid-cols-3"
	>
		{#each cards as card (card.title)}
			{@const Icon = card.icon}
			<li class="rounded-xl border border-border bg-muted/40 p-5 sm:p-6">
				<Icon class="size-4 text-foreground" aria-hidden="true" />
				<h3 class="mt-4 text-sm font-medium tracking-tight text-foreground sm:text-base">
					{card.title}
				</h3>
				<p class="mt-2 text-sm leading-relaxed text-muted-foreground">
					{card.description}
				</p>
			</li>
		{/each}
	</ul>

	<p class="mt-10 text-sm text-muted-foreground">
		<a
			href="/privacy"
			class="font-medium text-foreground underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
		>
			Read the privacy policy
		</a>
	</p>
</section>
