<script lang="ts">
	import DraftMock from './DraftMock.svelte';
	import DownloadButton from './DownloadButton.svelte';
	import FeatureGrid from './FeatureGrid.svelte';
	import FeatureSplit from './FeatureSplit.svelte';
	import MailListPreview from './MailListPreview.svelte';
	import SectionHeading from './SectionHeading.svelte';
</script>

<section id="product">
	<SectionHeading title="Mailbit handles your email." />

	<FeatureSplit
		title="Organizes your inbox"
		description="Mailbit sorts incoming email and shows what’s important and what needs a reply."
		points={[
			'Filters out marketing, newsletters and cold outreach',
			'Organizes email with your own labels and topics',
			'Syncs with Gmail or Outlook'
		]}
	>
		{#snippet media()}
			<MailListPreview />
		{/snippet}
		{#snippet actions()}
			<DownloadButton size="sm" align="start" />
		{/snippet}
	</FeatureSplit>

	<FeatureSplit
		title="Drafts your replies"
		description="Mailbit writes replies that sound like you, with the information needed to answer."
		points={[
			'Learns from how you write your emails',
			'Remembers what you discussed in emails and meetings',
			'Looks up relevant details in the tools you use',
			'You make the final changes and hit send'
		]}
		cta={{ label: 'View Integrations', href: '#integrations' }}
		reverse
	>
		{#snippet media()}
			<DraftMock />
		{/snippet}
	</FeatureSplit>

	<FeatureGrid />
</section>
