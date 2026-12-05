<script lang="ts">
	import { onMount } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Download from '@lucide/svelte/icons/download';
	import { Button, buttonVariants } from '#lib/components/ui/button';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu';
	import { cn } from '#lib/utils';
	import {
		defaultDownloadOptions,
		detectDefaultDownload,
		resolveDownloadOptions,
		type DownloadOption
	} from './download-options';

	interface Props {
		class?: string;
		size?: 'default' | 'sm' | 'lg';
		align?: 'start' | 'center' | 'end';
	}

	let { class: className, size = 'default', align = 'center' }: Props = $props();

	const initial = defaultDownloadOptions();
	let options = $state<DownloadOption[]>(initial);
	let selected = $state<DownloadOption>(initial[0]);

	onMount(() => {
		selected = detectDefaultDownload(options);
		void resolveDownloadOptions().then((resolved) => {
			options = resolved;
			selected = detectDefaultDownload(resolved);
		});
	});

	const pill =
		'rounded-none bg-foreground text-background hover:bg-foreground/90 hover:text-background border-transparent';
</script>

<div
	role="group"
	class={cn('inline-flex h-fit shrink-0 items-center self-center', className)}
>
	<Button
		href={selected.href}
		{size}
		class={cn(size === 'lg' ? 'h-11 px-6' : size === 'sm' ? 'h-8 px-4' : 'px-5', pill, 'rounded-l-full')}
	>
		<Download class="size-4" aria-hidden="true" />
		Download
	</Button>
	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			class={cn(
				buttonVariants({ size }),
				'border-l border-l-background/20 px-2.5',
				size === 'lg' && 'h-11',
				pill,
				'rounded-r-full'
			)}
			aria-label="Choose download platform"
		>
			<ChevronDown class="size-4" />
		</DropdownMenu.Trigger>
		<DropdownMenu.Content {align} class="min-w-52">
			<DropdownMenu.Group>
				{#each options as option (option.id)}
					<DropdownMenu.Item
						class="cursor-pointer"
						onSelect={() => {
							selected = option;
							window.location.assign(option.href);
						}}
					>
						<span
							aria-hidden="true"
							class="size-4 shrink-0 bg-current {option.id.startsWith('macos')
								? '[mask:url(/apple.svg)_center/contain_no-repeat]'
								: '[mask:url(/windows.svg)_center/contain_no-repeat]'}"
						></span>
						<span class="flex-1">{option.label}</span>
						{#if !option.available}
							<span class="text-xs text-muted-foreground">View releases</span>
						{/if}
					</DropdownMenu.Item>
				{/each}
			</DropdownMenu.Group>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</div>
