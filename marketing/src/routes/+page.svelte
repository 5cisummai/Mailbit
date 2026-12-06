<script lang="ts">
	import Hero from '#lib/components/Hero.svelte';
	import CodeModeSection from '#lib/components/landing/CodeModeSection.svelte';
	import EmailSection from '#lib/components/landing/EmailSection.svelte';
	import FinalCta from '#lib/components/landing/FinalCta.svelte';
	import PricingSection from '#lib/components/landing/PricingSection.svelte';
	import SecuritySection from '#lib/components/landing/SecuritySection.svelte';
	import ViewsSection from '#lib/components/landing/ViewsSection.svelte';
</script>

<svelte:head>
	<title>Mailbit — A lighter way to do email</title>
	<meta
		name="description"
		content="A simple, lightweight email client for your Gmail and Outlook accounts."
	/>
</svelte:head>

<main class="relative mx-auto max-w-[88rem]">
	<div aria-hidden="true" class="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-full max-w-[88rem] -translate-x-1/2 border-x border-foreground/5"></div>
	<Hero />
	<EmailSection />
	<ViewsSection />
	<CodeModeSection />
	<SecuritySection />
	<PricingSection />
	<FinalCta />
</main>
