<script lang="ts">
	import DownloadButton from '#lib/components/landing/DownloadButton.svelte';
	import AppearancePreview from '#lib/desktop/AppearancePreview.svelte';
	import { cn } from '#lib/utils';

	interface Props {
		class?: string;
		headline?: string;
	}

	let {
		class: className,
		headline = 'A lighter way to do email.'
	}: Props = $props();
</script>

<section class={cn('relative overflow-hidden bg-background', className)}>
	<div aria-hidden="true" class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle,var(--muted-foreground)_1px,transparent_1px)] [background-size:14px_14px] [mask-image:linear-gradient(to_bottom,transparent,black_28%,black_72%,transparent)]"></div>
	<div class="relative mx-auto max-w-5xl px-4 pb-16 pt-20 text-center sm:px-6 sm:pb-20 sm:pt-24 lg:px-8 lg:pt-28">
		<h1 class="text-2xl leading-snug tracking-tight text-foreground sm:text-3xl lg:text-4xl">
			{headline}
		</h1>
		<div class="mt-8 flex justify-center">
			<DownloadButton size="lg" />
		</div>
	</div>
	<div class="relative mx-4 overflow-hidden rounded-2xl bg-[#b39a7b] px-4 py-12 sm:mx-6 sm:px-6 sm:py-16 lg:mx-8 lg:px-8">
		<div aria-hidden="true" class="absolute inset-0 bg-cover bg-center saturate-50" style="background-image: url('/hero-warm.png')"></div>
		<div class="relative mx-auto max-w-6xl overflow-hidden rounded-2xl border border-black/10 shadow-xs sm:rounded-3xl">
			<AppearancePreview desktopWindow />
		</div>
	</div>
	<div id="compatibility" class="relative scroll-mt-20 flex flex-wrap items-center justify-center gap-x-5 gap-y-3 px-4 py-8 text-lg text-muted-foreground">
		<span>Works with</span>
		<span class="inline-flex items-center gap-2 text-foreground"><img src="/outlook.svg" alt="" class="size-6" /> Outlook</span>
		<span class="inline-flex items-center gap-2 text-foreground"><img src="/gmail.svg" alt="" class="size-6" /> Gmail</span>
	</div>
</section>
