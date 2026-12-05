<script lang="ts">
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import * as Card from '#lib/components/ui/card';
	import * as Tabs from '#lib/components/ui/tabs';

	const cases = [
		{
			id: 'sales',
			label: 'Sales',
			description: 'Mailbit knows all customer context. See who to follow up with.',
			href: '#sales',
			panelTitle: 'Account follow-ups',
			prompt: 'Who should I follow up with today?',
			response: 'Three accounts have a clear next step.'
		},
		{
			id: 'customer-success',
			label: 'Customer Success',
			description: 'Keep renewals and expansions moving without drowning in threads.',
			href: '#customer-success',
			panelTitle: 'Renewal watchlist',
			prompt: 'Which accounts need attention this week?',
			response: 'Two renewals and one at-risk account to check.'
		},
		{
			id: 'founders',
			label: 'Founders',
			description: 'Stay on top of investor, customer, and hiring conversations.',
			href: '#founders',
			panelTitle: 'Priority threads',
			prompt: 'What needs a reply before end of day?',
			response: 'Four threads need a decision from you.'
		},
		{
			id: 'executive-assistants',
			label: 'Executive Assistants',
			description: 'Coordinate calendars, follow-ups, and travel in one place.',
			href: '#executive-assistants',
			panelTitle: 'Schedule conflicts',
			prompt: 'Any conflicts for next Tuesday?',
			response: 'Two overlapping meetings need a decision.'
		},
		{
			id: 'venture-capital',
			label: 'Venture Capital',
			description: 'Track founder updates, diligence threads, and partner notes.',
			href: '#venture-capital',
			panelTitle: 'Deal follow-ups',
			prompt: 'Who haven’t we heard from this week?',
			response: 'Three portfolio updates are overdue.'
		}
	] as const;

	let active = $state<(typeof cases)[number]['id']>('sales');

	const activeCase = $derived(cases.find((item) => item.id === active) ?? cases[0]);
</script>

<section class="grid border-b border-border lg:grid-cols-2">
	<div class="border-border px-6 py-12 sm:px-10 sm:py-16 lg:border-r lg:px-12">
		<h2 class="max-w-md text-2xl leading-snug tracking-tight text-foreground sm:text-3xl">
			Mailbit understands how you work.
		</h2>

		<Tabs.Root bind:value={active} class="mt-8">
			<Tabs.List
				variant="default"
				class="h-auto w-full flex-col items-stretch gap-0 rounded-none bg-transparent p-0"
			>
				{#each cases as item (item.id)}
					<Tabs.Trigger
						value={item.id}
						class="h-auto justify-start rounded-none border-b border-border px-0 py-4 text-left text-base font-medium data-[state=active]:bg-transparent data-[state=active]:shadow-none"
					>
						<div class="w-full">
							<div class="text-foreground">{item.label}</div>
							{#if active === item.id}
								<p class="mt-2 text-sm font-normal leading-relaxed text-muted-foreground">
									{item.description}
								</p>
								<a
									href={item.href}
									class="mt-3 inline-flex items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline"
								>
									Mailbit for {item.label}
									<ArrowUpRight class="size-3.5" aria-hidden="true" />
								</a>
							{/if}
						</div>
					</Tabs.Trigger>
				{/each}
			</Tabs.List>
		</Tabs.Root>
	</div>

	<div class="relative flex min-h-[24rem] items-center justify-center overflow-hidden bg-muted/40 px-6 py-10 sm:px-10">
		<div
			aria-hidden="true"
			class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,#d4d4d4_1px,transparent_1px)] [background-size:18px_18px] opacity-50"
		></div>
		<Card.Root class="relative w-full max-w-md overflow-hidden rounded-2xl p-0 shadow-sm [--card-spacing:0]">
			<Card.Header class="border-b border-border px-4 py-3">
				<Card.Title class="text-sm font-medium">{activeCase.panelTitle}</Card.Title>
			</Card.Header>
			<Card.Content class="space-y-4 px-4 py-4">
				<div class="rounded-xl bg-muted px-3 py-2 text-sm text-foreground">
					{activeCase.prompt}
				</div>
				<div class="space-y-1">
					<p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Mailbit</p>
					<p class="text-sm leading-relaxed text-foreground">{activeCase.response}</p>
				</div>
			</Card.Content>
		</Card.Root>
	</div>
</section>
