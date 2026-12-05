<script lang="ts">
	import LegalDocument from '#lib/components/landing/LegalDocument.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<LegalDocument title={data.title} html={data.html} pageTitle="Privacy" />
