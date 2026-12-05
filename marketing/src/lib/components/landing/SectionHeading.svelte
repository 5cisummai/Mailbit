<script lang="ts">
	import { cn } from '#lib/utils';

	interface Props {
		class?: string;
		title: string;
		description?: string;
		id?: string;
	}

	let { class: className, title, description, id }: Props = $props();
</script>

<div
	{id}
	class={cn(
		'border-b border-border px-4 py-16 text-center sm:px-6 sm:py-20 lg:px-8',
		className
	)}
>
	<h2 class="mx-auto max-w-3xl text-2xl leading-snug tracking-tight text-foreground sm:text-3xl">
		{title}
	</h2>
	{#if description}
		<p class="mx-auto mt-4 max-w-2xl text-base text-muted-foreground sm:text-lg">
			{description}
		</p>
	{/if}
</div>
