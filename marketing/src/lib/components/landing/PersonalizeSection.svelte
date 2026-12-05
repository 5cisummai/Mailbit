<script lang="ts">
	import AppearancePreview from '#lib/desktop/AppearancePreview.svelte';
	import { uiSettings, primaryColorIds, primaryColors } from '#lib/desktop/settings/ui.svelte';
</script>

<section class="border-t border-border px-5 py-16 sm:px-8 md:py-24">
	<div class="mx-auto w-full max-w-[960px]">
		<div class="mb-6 text-center"><h2 class="mx-auto max-w-3xl text-2xl leading-snug tracking-tight text-foreground sm:text-3xl">Make it yours</h2></div>
		<div class="mb-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
			<fieldset><legend class="sr-only">Appearance</legend><div class="flex gap-1 rounded-lg bg-muted p-1">
				{#each ['system', 'light', 'dark'] as mode}<label class="choice"><input class="sr-only" type="radio" name="appearance" checked={uiSettings.appearance === mode} onchange={() => uiSettings.setAppearance(mode)} /><span>{mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark'}</span></label>{/each}
			</div></fieldset>
			<fieldset><legend class="sr-only">Density</legend><div class="flex gap-1 rounded-lg bg-muted p-1">
				{#each ['comfortable', 'balanced', 'compact'] as density}<label class="choice"><input class="sr-only" type="radio" name="density" checked={uiSettings.mailListDensity === density} onchange={() => uiSettings.setMailListDensity(density)} /><span>{density === 'comfortable' ? 'Relaxed' : density === 'balanced' ? 'Balanced' : 'Compact'}</span></label>{/each}
			</div></fieldset>
			<fieldset><legend class="sr-only">Reading pane</legend><div class="flex gap-1 rounded-lg bg-muted p-1">
				{#each ['split', 'full'] as view}<label class="choice"><input class="sr-only" type="radio" name="view" checked={uiSettings.mailListView === view} onchange={() => uiSettings.setMailListView(view)} /><span>{view === 'split' ? 'Split' : 'Full width'}</span></label>{/each}
			</div></fieldset>
			<fieldset><legend class="sr-only">Accent color</legend><div class="flex flex-wrap gap-2 py-2">
				{#each primaryColorIds as id}<label class="cursor-pointer"><input class="peer sr-only" type="radio" name="color" checked={uiSettings.primaryColor === id} onchange={() => uiSettings.setPrimaryColor(id)} /><span class="block size-5 rounded-full border border-foreground/10 peer-checked:ring-2 peer-checked:ring-foreground peer-checked:ring-offset-2 peer-checked:ring-offset-background peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4" style:background={primaryColors[id].light}></span><span class="sr-only">{primaryColors[id].label}</span></label>{/each}
			</div></fieldset>
		</div>
		<AppearancePreview />
	</div>
</section>

<style>
	.choice { flex: 1; min-width: 0; cursor: pointer; text-align: center; }
	.choice span { display: block; white-space: nowrap; border-radius: 6px; padding: 6px 7px; font-size: 12px; color: var(--muted-foreground); }
	.choice input:checked + span { background: var(--background); color: var(--foreground); box-shadow: 0 1px 3px #00000014; }
	.choice input:focus-visible + span { outline: 2px solid var(--ring); outline-offset: 2px; }
</style>
