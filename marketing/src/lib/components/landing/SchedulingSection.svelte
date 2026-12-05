<script lang="ts">
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import Check from '@lucide/svelte/icons/check';
	import MessagesSquare from '@lucide/svelte/icons/messages-square';
	import Users from '@lucide/svelte/icons/users';
	import { Button } from '#lib/components/ui/button';
	import * as Card from '#lib/components/ui/card';
	import DownloadButton from './DownloadButton.svelte';
	import SectionHeading from './SectionHeading.svelte';

	const points = [
		'Finds a time that works for your whole team',
		'Suggests times based on the conversation',
		'Send invites in one click'
	] as const;

	const highlights = [
		{
			icon: MessagesSquare,
			title: 'Just ask Mailbit',
			description: '“Find a time with Sarah on Friday at 3pm.” Then send the invite in one click.'
		},
		{
			icon: Users,
			title: 'Team coordination',
			description: 'Mailbit checks your whole team’s calendars to find a time that works for everyone.'
		},
		{
			icon: CalendarDays,
			title: 'All your calendars',
			description: 'Connect as many work and personal calendars as you need.'
		}
	] as const;

	const dayBlocks = [
		{ label: 'Focus time', time: '09:00 – 10:15' },
		{ label: 'Launch planning', time: '10:10' },
		{ label: 'Lunch', time: '12:30' },
		{ label: 'Roadmap', time: '13:25 – 15:00' },
		{ label: 'Interview', time: '14:55' }
	] as const;
</script>

<section id="scheduling">
	<SectionHeading
		title="Mailbit handles your scheduling."
		description="Mailbit helps find a time to meet, using your availability, preferences and the conversation."
	/>

	<div class="grid border-b border-border lg:grid-cols-2">
		<div class="flex flex-col justify-center gap-5 border-border px-6 py-12 sm:px-10 sm:py-16 lg:border-r lg:px-12">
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
			<div class="flex flex-wrap items-center gap-2 pt-1">
				<DownloadButton size="sm" align="start" />
				<Button href="#product" variant="secondary" class="rounded-full px-5">
					How it Works
				</Button>
			</div>
		</div>

		<div class="relative flex min-h-[22rem] items-center justify-center overflow-hidden bg-muted/40 px-6 py-10 sm:px-10">
			<div
				aria-hidden="true"
				class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,#d4d4d4_1px,transparent_1px)] [background-size:18px_18px] opacity-50"
			></div>
			<Card.Root class="relative w-full max-w-md overflow-hidden rounded-2xl p-0 shadow-sm [--card-spacing:0]">
				<Card.Header class="border-b border-border px-4 py-3">
					<Card.Title class="text-sm font-medium">Finding times to meet</Card.Title>
				</Card.Header>
				<ul class="divide-y divide-border">
					{#each dayBlocks as block (block.label)}
						<li class="flex items-center justify-between gap-3 px-4 py-3 text-sm">
							<span class="font-medium text-foreground">{block.label}</span>
							<span class="text-muted-foreground">{block.time}</span>
						</li>
					{/each}
				</ul>
			</Card.Root>
		</div>
	</div>

	<div class="grid border-b border-border sm:grid-cols-3">
		{#each highlights as highlight, index (highlight.title)}
			{@const Icon = highlight.icon}
			<div
				class="border-border px-6 py-8 sm:px-8 {index < highlights.length - 1
					? 'sm:border-r'
					: ''}"
			>
				<Icon class="mb-4 size-5 text-foreground" aria-hidden="true" />
				<h3 class="text-base font-semibold tracking-tight text-foreground">{highlight.title}</h3>
				<p class="mt-2 text-sm leading-relaxed text-muted-foreground">{highlight.description}</p>
			</div>
		{/each}
	</div>
</section>
