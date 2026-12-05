<script lang="ts">
	import { onMount } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Button, buttonVariants } from '#lib/components/ui/button';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu';
	import { cn } from '#lib/utils';
	import { detectDefaultDownload, downloadOptions, type DownloadOption } from './download-options';

	interface Props {
		class?: string;
		size?: 'default' | 'sm' | 'lg';
		align?: 'start' | 'center' | 'end';
	}

	let { class: className, size = 'default', align = 'center' }: Props = $props();

	let selected = $state<DownloadOption>(downloadOptions[0]);

	onMount(() => {
		selected = detectDefaultDownload();
	});

	const pill =
		'rounded-none bg-foreground text-background hover:bg-foreground/90 hover:text-background border-transparent';
</script>

<div
	role="group"
	class={cn('inline-flex overflow-hidden rounded-full', className)}
>
	<Button
		href={selected.href}
		{size}
		class={cn(size === 'lg' ? 'h-11 px-6' : size === 'sm' ? 'h-8 px-4' : 'px-5', pill)}
	>
		Download
	</Button>
	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			class={cn(
				buttonVariants({ size }),
				'border-l border-l-background/20 px-2.5',
				size === 'lg' && 'h-11',
				pill
			)}
			aria-label="Choose download platform"
		>
			<ChevronDown class="size-4" />
		</DropdownMenu.Trigger>
		<DropdownMenu.Content {align} class="min-w-52">
			<DropdownMenu.Group>
				<DropdownMenu.Label>Choose a build</DropdownMenu.Label>
				{#each downloadOptions as option (option.id)}
					<DropdownMenu.Item
						class="cursor-pointer"
						onSelect={() => {
							selected = option;
							window.location.assign(option.href);
						}}
					>
						{option.label}
					</DropdownMenu.Item>
				{/each}
			</DropdownMenu.Group>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</div>
