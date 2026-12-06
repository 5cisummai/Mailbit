<script lang="ts">
	type ChangelogEntry = {
		version: string;
		label?: string;
		date: string;
		dateTime: string;
		summary: string;
		changes: string[];
	};

	const entries: ChangelogEntry[] = [
		{
			version: '0.1.3',
			label: 'Desktop test build',
			date: 'December 5, 2026',
			dateTime: '2026-12-05',
			summary: 'Unsigned test build for macOS and Windows x64 with updates to search, message links, and Settings.',
			changes: [
				'Search results use the standard mailbox list and show a result count.',
				'Fixed opening links from HTML emails on macOS.',
				'Privacy Policy and Terms of Service in Settings open in your browser.',
				'Added a Windows x64 installer for testing.'
			]
		},
		{
			version: '0.1.0',
			label: 'Beta',
			date: 'December 5, 2026',
			dateTime: '2026-12-05',
			summary: 'First public beta of the Mailbit desktop app for macOS.',
			changes: [
				'Desktop app for macOS (universal). Windows coming soon.',
				'Connect Gmail and Outlook accounts in one place.',
				'Unified inbox that keeps your mailboxes together.',
				'Search, labels, and keyboard shortcuts.',
				'AI categorization and views, with zero data retention (ZDR) on AI requests.',
				'Product analytics off by default.',
				'Sessions stored in your OS credential store.'
			]
		}
	];
</script>

<svelte:head>
	<title>Changelog · Mailbit</title>
</svelte:head>

<main class="mx-auto min-h-screen max-w-3xl px-6 py-20">
	<h1 class="text-3xl tracking-tight">Changelog</h1>

	<div class="mt-12 space-y-12">
		{#each entries as entry (entry.version)}
			<article class="border-t border-border pt-8">
				<header class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
					<h2 class="font-sans text-lg tracking-tight text-foreground">{entry.version}</h2>
					{#if entry.label}
						<span
							class="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground"
						>
							{entry.label}
						</span>
					{/if}
					<time class="text-sm text-muted-foreground" datetime={entry.dateTime}>{entry.date}</time>
				</header>
				<p class="mt-3 text-muted-foreground">{entry.summary}</p>
				<ul class="mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed">
					{#each entry.changes as change (change)}
						<li>{change}</li>
					{/each}
				</ul>
				<p class="mt-6 text-sm text-muted-foreground">
					<a href="/download" class="underline-offset-4 hover:text-foreground hover:underline">
						View downloads
					</a>
				</p>
			</article>
		{/each}
	</div>
</main>
