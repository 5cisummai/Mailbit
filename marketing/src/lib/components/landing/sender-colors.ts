export const senderColorClasses = [
	'bg-[#fce7e9] text-[#56242f] dark:bg-[#522e36] dark:text-[#ffdee3]',
	'bg-[#fcebdc] text-[#593219] dark:bg-[#513928] dark:text-[#ffe4cf]',
	'bg-[#f5efcf] text-[#4c3e13] dark:bg-[#494021] dark:text-[#f8edbe]',
	'bg-[#dcf2e5] text-[#164b34] dark:bg-[#234838] dark:text-[#d1f6df]',
	'bg-[#dceff2] text-[#164752] dark:bg-[#24444b] dark:text-[#d1f2f7]',
	'bg-[#e2eafa] text-[#283c64] dark:bg-[#303e5a] dark:text-[#dee9ff]',
	'bg-[#ece5f9] text-[#49315f] dark:bg-[#40344f] dark:text-[#efddff]',
	'bg-[#fae4f2] text-[#592a4a] dark:bg-[#4d3044] dark:text-[#ffddf2]'
] as const;

export function senderColorClass(sender: string, senderEmail?: string | null): string {
	const identity = (senderEmail?.trim() || sender.trim()).toLowerCase();
	let hash = 0x811c9dc5;
	for (const character of identity) {
		hash = Math.imul(hash ^ character.codePointAt(0)!, 0x01000193);
	}
	return senderColorClasses[(hash >>> 0) % senderColorClasses.length];
}

export function senderInitials(sender: string) {
	const parts = sender
		.replace(/[<>]/g, ' ')
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2);
	const letters = parts
		.map((part) => [...part].find((char) => /\p{L}|\p{N}/u.test(char)) ?? '')
		.join('');
	return letters.toUpperCase() || '?';
}
