<script lang="ts">
	const columns = [
		{
			title: 'Product',
			links: [
				{ label: 'Email Management', href: '#product' },
				{ label: 'Meetings & Scheduling', href: '#scheduling' },
				{ label: 'Mailbit for iOS', href: '#ios' }
			]
		},
		{
			title: 'Solutions',
			links: [
				{ label: 'Sales', href: '#sales' },
				{ label: 'Customer Success', href: '#customer-success' },
				{ label: 'Founders & Executives', href: '#founders' },
				{ label: 'Executive Assistants', href: '#executive-assistants' },
				{ label: 'Venture Capital', href: '#venture-capital' },
				{ label: 'Enterprise', href: '#demo' }
			]
		},
		{
			title: 'Resources',
			links: [
				{ label: 'Use cases', href: '#product' },
				{ label: 'Integrations', href: '#integrations' },
				{ label: 'Blog', href: '#blog' },
				{ label: 'Changelog', href: '#changelog' }
			]
		},
		{
			title: 'Security',
			links: [
				{ label: 'Overview', href: '#security' },
				{ label: 'Trust Center', href: '#trust' },
				{ label: 'GDPR', href: '#trust' },
				{ label: 'SOC 2 Type II', href: '#trust' }
			]
		},
		{
			title: 'Company',
			links: [
				{ label: 'Pricing', href: '#pricing' },
				{ label: 'Support', href: '#contact' },
				{ label: 'Download', href: '#download' },
				{ label: 'Careers', href: '#careers' },
				{ label: 'Log in', href: '#login' }
			]
		}
	] as const;
</script>

<footer class="border-t border-border bg-background">
	<div class="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
		<a href="/" class="text-base font-semibold tracking-tight text-foreground">Mailbit</a>

		<div class="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-5">
			{#each columns as column (column.title)}
				<div>
					<h3 class="text-sm font-semibold text-foreground">{column.title}</h3>
					<ul class="mt-4 space-y-2.5">
						{#each column.links as link (link.label)}
							<li>
								<a
									href={link.href}
									class="text-sm text-muted-foreground transition-colors hover:text-foreground"
								>
									{link.label}
								</a>
							</li>
						{/each}
					</ul>
				</div>
			{/each}
		</div>

		<div
			class="mt-12 flex flex-col gap-3 border-t border-border pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between"
		>
			<p>© {new Date().getFullYear()} Mailbit. All rights reserved.</p>
			<div class="flex flex-wrap gap-4">
				<a href="#terms" class="hover:text-foreground">Terms of Service</a>
				<a href="#privacy" class="hover:text-foreground">Privacy Policy</a>
				<a href="#dpa" class="hover:text-foreground">DPA</a>
			</div>
		</div>
	</div>
</footer>
