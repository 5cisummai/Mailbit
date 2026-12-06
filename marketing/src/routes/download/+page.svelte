<script lang="ts">
	import { onMount } from 'svelte';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import Download from '@lucide/svelte/icons/download';
	import {
		defaultDownloadOptions,
		RELEASES_PAGE,
		resolveDownloadOptions,
		type DownloadOption,
		type DownloadOptionId
	} from '#lib/components/landing/download-options';

	const platformDetails: Record<DownloadOptionId, string> = {
		'macos-universal': 'For Apple silicon and Intel Macs',
		'windows-x64': 'For Windows PCs with an Intel or AMD processor',
		'windows-arm64': 'For Windows PCs with an ARM processor'
	};

	let options = $state<DownloadOption[]>(defaultDownloadOptions());
	let checking = $state(false);

	onMount(() => {
		checking = true;
		void resolveDownloadOptions().then((resolved) => {
			options = resolved;
			checking = false;
		});
	});
</script>

<svelte:head>
	<title>Download Mailbit for desktop</title>
	<meta
		name="description"
		content="Find the latest Mailbit desktop downloads for macOS and Windows."
	/>
</svelte:head>

<main class="relative mx-auto max-w-[88rem] border-x border-foreground/5">
	<section class="px-5 pb-20 pt-16 sm:px-8 sm:pb-28 sm:pt-24 lg:px-12">
		<div class="mx-auto max-w-2xl text-center">
			<h1 class="mt-5 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
				Download Mailbit
			</h1>
		</div>

		<div class="mx-auto mt-12 grid max-w-5xl gap-4 md:mt-16 md:grid-cols-3">
			{#each options as option (option.id)}
				<article class="flex flex-col rounded-2xl border border-border bg-background p-6 sm:p-8">
					<div class="flex size-12 items-center justify-center rounded-xl bg-muted">
						<span
							aria-hidden="true"
							class="size-6 bg-current {option.id === 'macos-universal'
								? '[mask:url(/apple.svg)_center/contain_no-repeat]'
								: '[mask:url(/windows.svg)_center/contain_no-repeat]'}"
						></span>
					</div>
					<h2 class="mt-7 font-serif text-xl tracking-tight">{option.label}</h2>
					<p class="mt-2 min-h-12 text-sm leading-relaxed text-muted-foreground">
						{platformDetails[option.id]}
					</p>
					<p class="mt-5 text-xs text-muted-foreground" aria-live="polite">
						{#if checking}
							Checking latest release…
						{:else if option.available}
							Available in the latest release
						{:else}
							Availability not confirmed
						{/if}
					</p>
					<a
						href={option.href}
						class="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-border px-5 py-2.5 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
						aria-label={option.available
							? `Download Mailbit for ${option.label}`
							: `View GitHub releases for ${option.label}`}
					>
						{#if option.available}
							<Download class="size-4" aria-hidden="true" />
							Download
						{:else}
							<ArrowUpRight class="size-4" aria-hidden="true" />
							View releases
						{/if}
					</a>
				</article>
			{/each}
		</div>

		<p class="mx-auto mt-8 max-w-xl text-center text-sm leading-relaxed text-muted-foreground">
			<a href={RELEASES_PAGE} class="text-foreground underline underline-offset-4">View the latest release on GitHub</a>.
		</p>
	</section>
</main>
