<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import * as Accordion from '#lib/components/ui/accordion';

	const faqs = [
		{
			question: 'What is Mailbit?',
			answer:
				'Mailbit is an AI assistant for your work, connected to your email, calendar, and team’s context. It organizes your inbox, drafts replies, coordinates meetings, and finds the information you need.'
		},
		{
			question: 'Who is Mailbit for?',
			answer:
				'Mailbit is built for individuals and teams who spend hours of their workday in their inbox. It helps you keep up with conversations and follow-ups, so you can spend more time on the work itself.'
		},
		{
			question: 'Do I need to replace Gmail or Outlook?',
			answer:
				'No. Mailbit connects to your existing Gmail or Outlook accounts, so you keep your email addresses, inboxes, and email history. There’s no migration required.'
		},
		{
			question: 'Can I connect multiple inboxes?',
			answer:
				'Yes. You can connect multiple Gmail and Outlook accounts and manage them together in Mailbit, including both work and personal inboxes.'
		},
		{
			question: 'Do I have to use the Mailbit app?',
			answer:
				'No. Start in Gmail or Outlook, where Mailbit’s labels and drafts appear in your existing inbox. When you’re ready to go further, the Mailbit app gives you more ways to work with your assistant.'
		},
		{
			question: 'Does Mailbit automatically send emails for me?',
			answer:
				'No. Mailbit drafts replies, but you always review them and decide what to send. Nothing goes out without you.'
		},
		{
			question: 'Is Mailbit available on iPhone?',
			answer: 'Yes. Mailbit is available on iPhone. Explore Mailbit for iOS.'
		},
		{
			question: 'How do I get my team or company on Mailbit?',
			answer:
				'Contact sales and we’ll help you get your team set up. We can walk through your workflow, answer questions, and help with onboarding.'
		},
		{
			question: 'Does Mailbit train AI models on my data?',
			answer:
				'No. Neither Mailbit nor our AI providers train models on your data. Our providers are contractually prohibited from doing so.'
		},
		{
			question: 'Can Mailbit employees read my emails?',
			answer:
				'No. Your data is fully encrypted in our database with an encryption key unique to you. No person, including any Mailbit employees, can read your emails.'
		}
	] as const;
</script>

<section id="faq" class="grid border-b border-border lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
	<div class="border-border px-6 py-12 sm:px-10 sm:py-16 lg:border-r lg:px-12">
		<h2 class="text-2xl leading-snug tracking-tight text-foreground sm:text-3xl">Questions?</h2>
		<p class="mt-3 max-w-sm text-base text-muted-foreground">
			Everything you need to get started.
		</p>
		<Button href="mailto:hello@getmailbit.app" variant="secondary" class="mt-6 rounded-full px-5">Contact Us</Button>
	</div>

	<div class="px-4 py-8 sm:px-8 sm:py-10 lg:px-10">
		<Accordion.Root type="single" class="w-full">
			{#each faqs as faq (faq.question)}
				<Accordion.Item value={faq.question} class="border-border">
					<Accordion.Trigger class="py-4 text-left text-sm font-medium sm:text-base">
						{faq.question}
					</Accordion.Trigger>
					<Accordion.Content class="text-sm leading-relaxed text-muted-foreground">
						{faq.answer}
					</Accordion.Content>
				</Accordion.Item>
			{/each}
		</Accordion.Root>
	</div>
</section>
