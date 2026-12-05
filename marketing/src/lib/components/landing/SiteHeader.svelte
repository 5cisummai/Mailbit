<script lang="ts">
	import MenuIcon from '@lucide/svelte/icons/menu';
	import { Button } from '#lib/components/ui/button';
	import * as Sheet from '#lib/components/ui/sheet';
	import DownloadButton from './DownloadButton.svelte';

	const navLinks = [
		{ label: 'Product', href: '#product' },
		{ label: 'Scheduling', href: '#scheduling' },
		{ label: 'Security', href: '#security' },
		{ label: 'FAQ', href: '#faq' }
	] as const;

	let menuOpen = $state(false);
</script>

<header class="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md">
	<div class="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
		<a href="/" class="text-base font-semibold tracking-tight text-foreground">Mailbit</a>

		<div class="flex items-center gap-2">
			<DownloadButton size="sm" align="end" />

			<Sheet.Root bind:open={menuOpen}>
				<Sheet.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="ghost"
							size="icon"
							class="rounded-full"
							aria-label="Open menu"
						>
							<MenuIcon class="size-5" />
						</Button>
					{/snippet}
				</Sheet.Trigger>
				<Sheet.Content side="right" class="w-[min(100%,20rem)]">
					<Sheet.Header>
						<Sheet.Title>Mailbit</Sheet.Title>
						<Sheet.Description>Navigate the product.</Sheet.Description>
					</Sheet.Header>
					<nav class="mt-6 flex flex-col gap-1">
						{#each navLinks as link (link.href)}
							<a
								href={link.href}
								class="rounded-md px-3 py-2 text-sm text-foreground hover:bg-muted"
								onclick={() => (menuOpen = false)}
							>
								{link.label}
							</a>
						{/each}
					</nav>
				</Sheet.Content>
			</Sheet.Root>
		</div>
	</div>
</header>
