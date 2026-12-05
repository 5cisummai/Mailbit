<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import Bookmark from '@lucide/svelte/icons/bookmark';
	import Command from '@lucide/svelte/icons/command';
	import Inbox from '@lucide/svelte/icons/inbox';
	import Mail from '@lucide/svelte/icons/mail';
	import MonitorSmartphone from '@lucide/svelte/icons/monitor-smartphone';
	import type { Component } from 'svelte';

	type Feature = {
		title: string;
		description: string;
		icon: Component;
	};

	const features: Feature[] = [
		{
			icon: Mail,
			title: 'Works with Gmail and Outlook',
			description: 'Keep your email accounts. Mailbit syncs directly with Gmail and Outlook.'
		},
		{
			icon: MonitorSmartphone,
			title: 'Meet the Mailbit email app',
			description: 'A fast email client for Mac, Windows, and iOS — built around your assistant.'
		},
		{
			icon: Inbox,
			title: 'All your inboxes together',
			description: 'See all your Gmail and Outlook accounts in one view in the Mailbit app.'
		},
		{
			icon: Bell,
			title: 'Follow-up reminders',
			description: 'Get notified when someone hasn’t replied.'
		},
		{
			icon: Bookmark,
			title: 'Learns as you work',
			description: 'Mailbit remembers your preferences and past conversations.'
		},
		{
			icon: Command,
			title: 'Keyboard shortcuts',
			description: 'The shortcuts you’d expect, so you can navigate your inbox even faster.'
		}
	];
</script>

<section class="border-b border-border">
	<div class="grid sm:grid-cols-2 lg:grid-cols-3">
		{#each features as feature, index (feature.title)}
			{@const Icon = feature.icon}
			<div
				class="border-border px-6 py-8 sm:px-8
				{index % 2 === 0 ? 'sm:border-r' : ''}
				{index % 3 !== 2 ? 'lg:border-r' : ''}
				{index < features.length - (features.length % 2 || 2) ? 'sm:border-b' : ''}
				{index < 3 ? 'lg:border-b' : ''}"
			>
				<Icon class="mb-4 size-5 text-foreground" aria-hidden="true" />
				<h3 class="text-base font-semibold tracking-tight text-foreground">{feature.title}</h3>
				<p class="mt-2 text-sm leading-relaxed text-muted-foreground">{feature.description}</p>
			</div>
		{/each}
	</div>
</section>
