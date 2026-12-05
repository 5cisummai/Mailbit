function escapeHtml(value: string) {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

function inline(value: string) {
	const escaped = escapeHtml(value);
	return escaped
		.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/g, '<a href="$2" rel="noopener noreferrer">$1</a>')
		.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

export function renderLegalMarkdown(markdown: string) {
	const lines = markdown.replace(/\r\n/g, '\n').trim().split('\n');
	const html: string[] = [];
	let paragraph: string[] = [];
	let list: string[] = [];
	let title = '';

	const flushParagraph = () => {
		if (!paragraph.length) return;
		html.push(`<p>${inline(paragraph.join(' '))}</p>`);
		paragraph = [];
	};

	const flushList = () => {
		if (!list.length) return;
		html.push(`<ul>${list.map((item) => `<li>${inline(item)}</li>`).join('')}</ul>`);
		list = [];
	};

	for (const raw of lines) {
		const line = raw.trimEnd();
		const trimmed = line.trim();

		if (!trimmed) {
			flushParagraph();
			flushList();
			continue;
		}

		if (!title && /^#\s+/.test(trimmed)) {
			title = trimmed.replace(/^#\s+/, '');
			continue;
		}

		if (/^##\s+/.test(trimmed)) {
			flushParagraph();
			flushList();
			html.push(`<h2>${inline(trimmed.replace(/^##\s+/, ''))}</h2>`);
			continue;
		}

		if (/^###\s+/.test(trimmed)) {
			flushParagraph();
			flushList();
			html.push(`<h3>${inline(trimmed.replace(/^###\s+/, ''))}</h3>`);
			continue;
		}

		if (/^[-*]\s+/.test(trimmed)) {
			flushParagraph();
			list.push(trimmed.replace(/^[-*]\s+/, ''));
			continue;
		}

		flushList();
		paragraph.push(trimmed);
	}

	flushParagraph();
	flushList();

	return { title, html: html.join('') };
}
