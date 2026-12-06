<script lang="ts">
	import MenuIcon from '@lucide/svelte/icons/menu';
	import { Button } from '#lib/components/ui/button';
	import * as Sheet from '#lib/components/ui/sheet';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	const navLinks = [
		{ label: 'Features', href: '/#product' },
		{ label: 'Compatibility', href: '/#compatibility' },
		{ label: 'Pricing', href: '/#pricing' },
	] as const;
	const resources = [
		{ label: 'Changelog', href: '/changelog' },
		{ label: 'Privacy', href: '/privacy' },
		{ label: 'Terms', href: '/terms' }
	] as const;

	let menuOpen = $state(false);
</script>

<header class="sticky top-0 z-40 bg-background/90 backdrop-blur-md">
	<div class="mx-auto flex h-16 max-w-[88rem] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
		<a href="/" class="inline-flex items-center gap-2 font-serif text-2xl font-normal leading-none tracking-tight text-foreground"><img src="/mailbit-mark.svg" alt="" class="size-8 dark:invert" />Mailbit</a>

		<nav aria-label="Main navigation" class="hidden items-center gap-1 rounded-full bg-muted/50 p-1 md:flex">
			{#each navLinks as link (link.href)}
				<a href={link.href} class="rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
					{link.label}
				</a>
			{/each}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger class="inline-flex items-center gap-1 rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Resources <ChevronDown class="size-3.5" /></DropdownMenu.Trigger>
				<DropdownMenu.Content align="center">
					{#each resources as link (link.href)}
						<DropdownMenu.Item>
							{#snippet child({ props })}<a {...props} href={link.href}>{link.label}</a>{/snippet}
						</DropdownMenu.Item>
					{/each}
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		</nav>

		<div class="flex items-center gap-2">
			<Button href="/download" size="sm" class="rounded-full px-5">Download</Button>

			<div class="md:hidden">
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
							<Sheet.Description>Explore Mailbit.</Sheet.Description>
						</Sheet.Header>
						<nav class="mt-6 flex flex-col gap-1">
							{#each navLinks as link (link.href)}
								<a
									href={link.href}
									class="rounded-lg px-3 py-3 text-base font-medium text-foreground transition-colors hover:bg-muted"
									onclick={() => (menuOpen = false)}
								>
									{link.label}
								</a>
							{/each}
							<p class="px-3 pt-5 text-sm text-muted-foreground">Resources</p>
							{#each resources as link (link.href)}
								<a href={link.href} class="rounded-lg px-3 py-3 text-base font-medium hover:bg-muted" onclick={() => (menuOpen = false)}>{link.label}</a>
							{/each}
						</nav>
					</Sheet.Content>
				</Sheet.Root>
			</div>
		</div>
	</div>
</header>
