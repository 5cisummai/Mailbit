<script lang="ts">
	import * as Avatar from '#lib/components/ui/avatar';
	import { Badge } from '#lib/components/ui/badge';
	import { Checkbox } from '#lib/components/ui/checkbox';
	import * as Card from '#lib/components/ui/card';
	import { senderColorClass, senderInitials } from './sender-colors';

	type PreviewMessage = {
		id: string;
		sender: string;
		email: string;
		subject: string;
		preview: string;
		time: string;
		unread: boolean;
		category: { id: string; name: string; className: string };
	};

	interface Props {
		title?: string;
		messages?: PreviewMessage[];
	}

	const defaultMessages: PreviewMessage[] = [
		{
			id: '1',
			sender: 'Priya Natarajan',
			email: 'priya@northline.co',
			subject: 'Contract redlines from legal',
			preview: 'Two clauses still need your sign-off before we can send the final packet.',
			time: '4:18 PM',
			unread: true,
			category: {
				id: 'primary',
				name: 'Primary',
				className: 'border-0 bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200'
			}
		},
		{
			id: '2',
			sender: 'Orbit Weekly',
			email: 'hello@orbitweekly.com',
			subject: 'This week in product launches',
			preview: 'Five launches worth watching, plus a short note on pricing experiments.',
			time: '2:41 PM',
			unread: false,
			category: {
				id: 'newsletters',
				name: 'Newsletters',
				className: 'border-0 bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-200'
			}
		},
		{
			id: '3',
			sender: 'Jonah Reed',
			email: 'jonah@fieldwork.io',
			subject: 'Can we push the demo to Thursday?',
			preview: 'The customer asked for one more stakeholder. Happy to reshuffle if you are free.',
			time: '1:05 PM',
			unread: true,
			category: {
				id: 'primary',
				name: 'Primary',
				className: 'border-0 bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200'
			}
		},
		{
			id: '4',
			sender: 'Lumen Cloud',
			email: 'billing@lumencloud.com',
			subject: 'Your March invoice is ready',
			preview: 'Invoice #48219 for $1,280.00 is available in your billing portal.',
			time: '11:22 AM',
			unread: false,
			category: {
				id: 'updates',
				name: 'Updates',
				className: 'border-0 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200'
			}
		},
		{
			id: '5',
			sender: 'Summit Supply',
			email: 'deals@summitsupply.com',
			subject: '30% off office essentials ends tonight',
			preview: 'Restock chairs, monitors, and standing desks before the sale closes.',
			time: '9:47 AM',
			unread: false,
			category: {
				id: 'promotions',
				name: 'Promotions',
				className: 'border-0 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
			}
		}
	];

	let { title = 'Today', messages = defaultMessages }: Props = $props();
</script>

<Card.Root class="overflow-hidden rounded-2xl border-border/80 p-0 shadow-sm font-[system-ui,sans-serif] [&_:is(h1,h2,h3,h4,h5,h6)]:font-[system-ui,sans-serif] [--card-spacing:0]">
	<div class="border-b border-border bg-muted px-3 py-2">
		<p class="truncate px-1 text-sm font-medium text-foreground">{title}</p>
	</div>
	<ul aria-label={title} class="bg-background py-1">
		{#each messages as message (message.id)}
			<li>
				<div class="group flex items-start gap-2.5 rounded-md px-3 py-2.5 text-sm hover:bg-muted/70">
					<Checkbox
						class="pointer-events-none pointer-fine:opacity-0 mt-2.5 group-hover:opacity-100"
						aria-hidden="true"
						tabindex={-1}
						checked={false}
					/>
					<span
						class="mt-3 size-1.5 shrink-0 rounded-full {message.unread ? 'bg-primary' : 'bg-transparent'}"
						aria-hidden="true"
					></span>
					<Avatar.Root size="default" class="mt-0.5 size-8 shrink-0" aria-hidden="true">
						<Avatar.Fallback class={['text-xs', senderColorClass(message.sender, message.email)]}>
							{senderInitials(message.sender)}
						</Avatar.Fallback>
					</Avatar.Root>
					<div class="flex min-w-0 flex-1 flex-col gap-0.5">
						<div class="flex min-w-0 items-center gap-2">
							<span
								class="max-w-[40%] shrink-0 truncate {message.unread ? 'font-medium' : ''}"
								title={message.sender}
							>
								{message.sender}
							</span>
							<span class="min-w-0 flex-1 truncate {message.unread ? 'font-medium' : ''}">
								{message.subject}
							</span>
							<Badge class={message.category.className}>{message.category.name}</Badge>
						</div>
						<div class="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
							<span class="min-w-0 flex-1 truncate">{message.preview}</span>
							<span class="shrink-0 tabular-nums">{message.time}</span>
						</div>
					</div>
				</div>
			</li>
		{/each}
	</ul>
</Card.Root>
