<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import { Check, Mail, Tag } from '@lucide/svelte';
	import MailListPreview from './MailListPreview.svelte';
	import SectionHeading from './SectionHeading.svelte';
</script>

<section id="product" class="scroll-mt-16">
	<SectionHeading title="Mailbit handles your email." />
	<div class="grid gap-4 px-5 pb-12 pt-6 sm:px-8 md:grid-cols-3 md:pb-16 md:pt-8">
		<article class="flex min-h-96 flex-col overflow-hidden rounded-xl border border-border bg-muted/40 md:col-span-2">
			<div class="flex flex-1 items-center justify-center overflow-hidden px-5 pt-8 sm:px-10" aria-hidden="true">
				<div class="w-full max-w-xl"><MailListPreview /></div>
			</div>
			<div class="p-6 sm:p-8">
				<h3 class="text-base font-medium tracking-tight">An inbox that sorts itself</h3>
			</div>
		</article>
		<article class="flex min-h-96 flex-col overflow-hidden rounded-xl border border-border bg-muted/40">
			<div class="flex flex-1 items-center justify-center px-5 pt-8" aria-hidden="true">
				<div class="w-full max-w-sm overflow-hidden rounded-xl border border-border bg-background font-[system-ui,sans-serif] shadow-xs">
					<div class="flex items-center gap-2 border-b border-border px-4 py-3 text-sm"><Search class="size-4 text-muted-foreground" /><span>project timeline</span></div>
					<p class="px-4 pb-1 pt-3 text-xs text-muted-foreground">Emails</p>
					<div class="flex items-start gap-3 px-4 py-3 text-sm"><Mail class="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div class="min-w-0"><p class="truncate font-medium">Jordan Park</p><p class="truncate text-xs text-muted-foreground">Updated project timeline</p></div></div>
					<div class="flex items-start gap-3 px-4 pb-4 pt-2 text-sm"><Mail class="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div class="min-w-0"><p class="truncate font-medium">Maya Chen</p><p class="truncate text-xs text-muted-foreground">Re: Project timeline</p></div></div>
				</div>
			</div>
			<div class="p-6 sm:p-8">
				<h3 class="text-base font-medium tracking-tight">Find the email you need</h3>
			</div>
		</article>
		<article class="flex min-h-96 flex-col overflow-hidden rounded-xl border border-border bg-muted/40">
			<div class="flex flex-1 items-center justify-center px-5 pt-8" aria-hidden="true">
				<div class="w-full max-w-sm rounded-xl border border-border bg-background p-2 font-[system-ui,sans-serif] text-sm shadow-xs">
					<p class="px-3 py-2 text-xs text-muted-foreground">Mailboxes</p>
					<div class="flex items-center gap-3 rounded-md bg-muted px-3 py-2"><Mail class="size-4 text-muted-foreground" /><span class="min-w-0 flex-1 truncate">All inboxes</span><Check class="size-4" /></div>
					<div class="flex items-center gap-3 px-3 py-2"><img src="/gmail.svg" alt="" class="size-4" /><span class="min-w-0 truncate">alex@gmail.com</span></div>
					<div class="flex items-center gap-3 px-3 py-2"><img src="/outlook.svg" alt="" class="size-4" /><span class="min-w-0 truncate">alex@work.com</span></div>
				</div>
			</div>
			<div class="p-6 sm:p-8"><h3 class="text-base font-medium tracking-tight">All your inboxes, together</h3></div>
		</article>
		<article class="flex min-h-96 flex-col overflow-hidden rounded-xl border border-border bg-muted/40 md:col-span-2">
			<div class="flex flex-1 items-center justify-center overflow-hidden px-5 pt-8 sm:px-10" aria-hidden="true">
				<div class="w-full max-w-md rounded-xl border border-border bg-background p-4 font-[system-ui,sans-serif] text-sm shadow-xs">
					<div class="flex items-center gap-2 border-b border-border pb-3 font-medium"><Tag class="size-4 text-muted-foreground" />Labels</div>
					{#each [{ name: 'Projects', count: 12 }, { name: 'Personal', count: 8 }, { name: 'Finance', count: 5 }, { name: 'Design', count: 3 }] as label (label.name)}
						<div class="flex items-center justify-between border-b border-border/60 py-3 last:border-0"><span>{label.name}</span><span class="text-xs tabular-nums text-muted-foreground">{label.count}</span></div>
					{/each}
				</div>
			</div>
			<div class="flex flex-wrap justify-between gap-4 p-6 sm:p-8">
				<h3 class="text-base font-medium tracking-tight">A place for every message</h3>
			</div>
		</article>
	</div>
</section>
