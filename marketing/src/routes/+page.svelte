<script lang="ts">
	import Hero from '#lib/components/Hero.svelte';
	import EmailSection from '#lib/components/landing/EmailSection.svelte';
	import FaqSection from '#lib/components/landing/FaqSection.svelte';
	import FinalCta from '#lib/components/landing/FinalCta.svelte';
	import SchedulingSection from '#lib/components/landing/SchedulingSection.svelte';
	import SecuritySection from '#lib/components/landing/SecuritySection.svelte';
	import SiteFooter from '#lib/components/landing/SiteFooter.svelte';
	import SiteHeader from '#lib/components/landing/SiteHeader.svelte';
	import UseCasesSection from '#lib/components/landing/UseCasesSection.svelte';
</script>

<svelte:head>
	<title>Mailbit — The AI assistant for teams that work in email</title>
	<meta
		name="description"
		content="Stay on top of conversations and keep opportunities moving. Available for Gmail and Outlook."
	/>
</svelte:head>

<SiteHeader />
<main>
	<Hero />
	<EmailSection />
	<SchedulingSection />
	<UseCasesSection />
	<SecuritySection />
	<FaqSection />
	<FinalCta />
</main>
<SiteFooter />
