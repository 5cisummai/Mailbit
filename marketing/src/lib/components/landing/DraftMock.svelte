<script lang="ts">
	import * as Avatar from '#lib/components/ui/avatar';
	import { Badge } from '#lib/components/ui/badge';
	import * as Card from '#lib/components/ui/card';
	import { senderColorClass, senderInitials } from './sender-colors';

	const recipient = {
		name: 'Priya Natarajan',
		email: 'priya@northline.co'
	};
</script>

<Card.Root class="overflow-hidden rounded-2xl border-border/80 p-0 shadow-sm font-[system-ui,sans-serif] [&_:is(h1,h2,h3,h4,h5,h6)]:font-[system-ui,sans-serif] [--card-spacing:0]">
	<Card.Header class="gap-3 border-b border-border px-4 py-3">
		<div class="flex items-center justify-between gap-3">
			<div class="flex min-w-0 items-center gap-2.5">
				<Avatar.Root class="size-8 shrink-0" aria-hidden="true">
					<Avatar.Fallback class={['text-xs', senderColorClass(recipient.name, recipient.email)]}>
						{senderInitials(recipient.name)}
					</Avatar.Fallback>
				</Avatar.Root>
				<div class="min-w-0">
					<Card.Title class="truncate text-sm font-medium">{recipient.name}</Card.Title>
					<Card.Description class="truncate text-xs">
						To: {recipient.email} · Today, 4:22 PM
					</Card.Description>
				</div>
			</div>
			<Badge variant="secondary" class="rounded-full text-[11px] font-normal">Draft</Badge>
		</div>
	</Card.Header>
	<Card.Content class="space-y-3 px-4 py-4 text-sm leading-relaxed text-foreground">
		<p>Hi Priya,</p>
		<p>
			Thanks for sending the redlines. I accepted the indemnity language and left one comment on
			the renewal term. Happy to jump on a quick call if you want to close it today.
		</p>
		<p class="text-muted-foreground">— Drafted by Mailbit in your voice</p>
	</Card.Content>
</Card.Root>
