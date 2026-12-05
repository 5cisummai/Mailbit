<script lang="ts">
	import { onMount } from 'svelte';
	import AppearancePreview from '#lib/desktop/AppearancePreview.svelte';

	const scenarios = [
		{
			name: 'Work and life',
			prompt: 'Split my inbox into Work, Personal, and Receipts.',
			labels: ['Work', 'Personal', 'Receipts'],
			assignments: [1, 0, 1, 1, 0, 2, 1, 0, 2, 0, 1, 2, 0, 1, 2, 0, 0, 1, 0, 0, 2]
		},
		{
			name: 'What needs my attention',
			prompt: 'Group emails by Needs a reply, FYI, and Orders.',
			labels: ['Needs a reply', 'FYI', 'Orders'],
			assignments: [0, 1, 1, 1, 0, 2, 0, 1, 2, 1, 1, 2, 1, 1, 2, 0, 1, 1, 1, 1, 1]
		}
	];

	let frame: HTMLElement;
	let visible = $state(false);
	let reducedMotion = $state(false);
	let playing = $state(true);
	let elapsed = $state(0);
	const sceneDuration = 7800;
	const scene = $derived(scenarios[Math.floor(elapsed / sceneDuration) % scenarios.length]);
	const time = $derived(elapsed % sceneDuration);
	const promptLength = $derived(Math.max(0, Math.floor((time - 600) / 32)));
	const revealed = $derived(reducedMotion ? 99 : Math.max(0, Math.floor((time - 4200) / 72)));
	const dialogOpen = $derived(!reducedMotion && time >= 350 && time < 4200);
	const categories = $derived(scene.labels.map((name, index) => ({ id: String(index), name, description: name })));

	onMount(() => {
		const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
		const syncMotion = () => { reducedMotion = motion.matches; };
		syncMotion();
		motion.addEventListener('change', syncMotion);
		const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
		observer.observe(frame);
		return () => {
			observer.disconnect();
			motion.removeEventListener('change', syncMotion);
		};
	});

	$effect(() => {
		if (!visible || reducedMotion || !playing) return;
		const timer = window.setInterval(() => { elapsed += 32; }, 32);
		return () => window.clearInterval(timer);
	});
</script>

<section aria-labelledby="views-title" class="border-t border-border px-5 py-16 sm:px-8 md:py-24">
	<div class="mx-auto max-w-5xl">
		<div class="text-center">
			<h2 id="views-title" class="text-2xl leading-snug tracking-tight text-foreground sm:text-3xl">
				Give your work its own view.
			</h2>
			<p class="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-base">
				Describe how you want your inbox grouped. AI filters suggest categories you can save as a view.
			</p>
		</div>

		<figure bind:this={frame} class="relative mt-8 overflow-hidden rounded-xl border border-border bg-background sm:mt-12">
			<div class="relative" inert>
				<AppearancePreview desktopWindow viewDemo={{ categories, assignments: scene.assignments.map(String), revealed }} />
				<div aria-hidden="true" class="pointer-events-none absolute inset-0 grid place-items-center bg-black/15 p-3 motion-safe:transition-opacity motion-safe:duration-300 {dialogOpen ? 'opacity-100' : 'opacity-0'}">
					<div class="w-full max-w-sm rounded-xl border border-border bg-background p-4 shadow-lg sm:p-5 motion-safe:transition-transform motion-safe:duration-300 {dialogOpen ? 'translate-y-0' : 'translate-y-2'}">
						<p class="text-base font-semibold">Create AI view</p>
						<div class="mt-3 min-h-16 rounded-md border border-border px-3 py-2 text-sm">
							{scene.prompt.slice(0, promptLength)}{#if promptLength < scene.prompt.length}<span class="ml-px inline-block h-4 w-px translate-y-0.5 bg-primary"></span>{/if}
						</div>
						<div class="mt-3 flex flex-wrap gap-1.5 motion-safe:transition-opacity {time >= 2950 ? 'opacity-100' : 'opacity-0'}">
							{#each scene.labels as label (label)}
								<span class="rounded-md bg-muted px-2 py-1 text-xs">{label}</span>
							{/each}
						</div>
						<div class="mt-4 flex justify-end">
							<span class="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background motion-safe:transition-transform {time >= 3950 ? 'scale-95' : ''}">{time >= 3950 ? 'Saving…' : time >= 2950 ? 'Save view' : 'Preview'}</span>
						</div>
					</div>
				</div>
			</div>
			<figcaption class="sr-only">Sample view: {scene.name}</figcaption>
			{#if !reducedMotion}
				<button type="button" class="absolute bottom-3 right-3 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" onclick={() => playing = !playing}>{playing ? 'Pause demo' : 'Play demo'}</button>
			{/if}
		</figure>
	</div>
</section>

<style>
	@media (prefers-reduced-motion: no-preference) {
		figure :global([data-slot="badge"]) {
			animation: view-label-in 220ms ease-out both;
		}

		@keyframes view-label-in {
			from { opacity: 0; transform: translateY(3px); }
			to { opacity: 1; transform: translateY(0); }
		}
	}
</style>
