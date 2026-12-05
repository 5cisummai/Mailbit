<script lang="ts">
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import Globe from '@lucide/svelte/icons/globe';
	import Lock from '@lucide/svelte/icons/lock';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { Button } from '#lib/components/ui/button';

	const badges = [
		{ title: 'SOC 2 Type II', href: '#trust', icon: ShieldCheck },
		{ title: 'ISO 27001', href: '#trust', icon: Globe },
		{ title: 'GDPR', href: '#trust', icon: Sparkles },
		{ title: 'Encryption', href: '#security', icon: Lock }
	] as const;
</script>

<section id="security" class="grid border-b border-border lg:grid-cols-2">
	<div class="flex flex-col justify-center gap-5 border-border px-6 py-12 sm:px-10 sm:py-16 lg:border-r lg:px-12">
		<h2 class="max-w-md text-2xl leading-snug tracking-tight text-foreground sm:text-3xl">
			Mailbit is private and secure.
		</h2>
		<p class="max-w-md text-base leading-relaxed text-muted-foreground">
			Mailbit is designed to handle the context of your work with care, with security and privacy
			at its foundation.
		</p>
		<div class="flex flex-wrap gap-2 pt-1">
			<Button
				href="#security"
				class="rounded-full bg-foreground px-5 text-background hover:bg-foreground/90 hover:text-background"
			>
				Learn more
			</Button>
			<Button href="#trust" variant="secondary" class="rounded-full px-5">Trust Center</Button>
		</div>
	</div>

	<div class="grid sm:grid-cols-2">
		{#each badges as badge, index (badge.title)}
			{@const Icon = badge.icon}
			<a
				href={badge.href}
				class="group flex min-h-36 flex-col justify-between border-border p-6 transition-colors hover:bg-muted/40
				{index % 2 === 0 ? 'sm:border-r' : ''}
				{index < 2 ? 'border-b' : ''}"
			>
				<div class="flex items-start justify-between gap-3">
					<Icon class="size-6 text-foreground" aria-hidden="true" />
					<ArrowUpRight
						class="size-4 text-muted-foreground transition-colors group-hover:text-foreground"
						aria-hidden="true"
					/>
				</div>
				<p class="text-base font-medium text-foreground">{badge.title}</p>
			</a>
		{/each}
	</div>
</section>
