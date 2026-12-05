export const downloadOptions = [
	{
		id: 'macos-universal',
		label: 'macOS Universal',
		href: '#download/macos-universal'
	},
	{
		id: 'windows-x64',
		label: 'Windows x64',
		href: '#download/windows-x64'
	},
	{
		id: 'windows-arm64',
		label: 'Windows ARM',
		href: '#download/windows-arm'
	}
] as const;

export type DownloadOption = (typeof downloadOptions)[number];

export function detectDefaultDownload(): DownloadOption {
	if (typeof navigator === 'undefined') return downloadOptions[0];

	const platform = navigator.platform?.toLowerCase() ?? '';
	const ua = navigator.userAgent.toLowerCase();
	const isWindows = platform.includes('win') || ua.includes('windows');
	const isMac = platform.includes('mac') || ua.includes('mac os');
	const isArm = /arm|aarch64/.test(ua) || /arm|aarch64/.test(platform);

	if (isWindows) return isArm ? downloadOptions[2] : downloadOptions[1];
	if (isMac) return downloadOptions[0];
	return downloadOptions[0];
}
