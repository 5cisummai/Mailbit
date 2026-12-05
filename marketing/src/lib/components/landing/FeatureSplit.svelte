<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { Button } from '#lib/components/ui/button';
	import { cn } from '#lib/utils';
	import type { Snippet } from 'svelte';

	interface Props {
		class?: string;
		title: string;
		description: string;
		points: string[];
		cta?: { label: string; href: string };
		reverse?: boolean;
		media?: Snippet;
		actions?: Snippet;
	}

	let {
		class: className,
		title,
		description,
		points,
		cta,
		reverse = false,
		media,
		actions
	}: Props = $props();
</script>

<section class={cn('grid border-b border-border lg:grid-cols-2', className)}>
	<div
		class={cn(
			'flex flex-col justify-center gap-5 border-border px-6 py-12 sm:px-10 sm:py-16 lg:px-12',
			reverse ? 'lg:order-2 lg:border-l' : 'lg:border-r'
		)}
	>
		<h3 class="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h3>
		<p class="max-w-md text-base leading-relaxed text-muted-foreground">{description}</p>
		<ul class="space-y-3">
			{#each points as point (point)}
				<li class="flex items-start gap-2.5 text-sm text-foreground sm:text-base">
					<span
						class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-foreground"
					>
						<Check class="size-3.5" aria-hidden="true" />
					</span>
					<span>{point}</span>
				</li>
			{/each}
		</ul>
		{#if actions}
			<div class="pt-1">
				{@render actions()}
			</div>
		{:else if cta}
			<div class="pt-1">
				<Button href={cta.href} variant="secondary" class="rounded-full px-5">
					{cta.label}
				</Button>
			</div>
		{/if}
	</div>

	<div
		class={cn(
			'relative flex min-h-[22rem] items-center justify-center overflow-hidden bg-muted/40 px-6 py-10 sm:min-h-[26rem] sm:px-10',
			reverse ? 'lg:order-1' : ''
		)}
	>
		<div
			aria-hidden="true"
			class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,#d4d4d4_1px,transparent_1px)] [background-size:18px_18px] opacity-50"
		></div>
		<div class="relative w-full max-w-md">
			{#if media}
				{@render media()}
			{/if}
		</div>
	</div>
</section>
