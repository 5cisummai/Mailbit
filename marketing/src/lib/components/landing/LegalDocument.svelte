<script lang="ts">
	interface Props {
		title: string;
		html: string;
		pageTitle: string;
	}

	let { title, html, pageTitle }: Props = $props();
</script>

<svelte:head>
	<title>{pageTitle} · Mailbit</title>
</svelte:head>

<main class="mx-auto min-h-screen max-w-3xl px-6 py-20">
	<h1 class="text-3xl tracking-tight">{title}</h1>
	<div
		class="legal-doc mt-10 space-y-4 text-sm leading-relaxed text-foreground [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-10 [&_h2]:font-sans [&_h2]:text-lg [&_h2]:tracking-tight [&_h3]:mt-8 [&_h3]:font-sans [&_h3]:text-base [&_h3]:tracking-tight [&_li]:my-2 [&_p]:text-muted-foreground [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5 [&_ul]:text-muted-foreground"
	>
		<!-- Trusted legal markdown from the repo; plain text is escaped before tags are added. -->
		{@html html}
	</div>
</main>
