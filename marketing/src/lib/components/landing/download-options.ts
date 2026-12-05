export const downloadOptions = [
	{
		id: 'macos-arm64',
		label: 'macOS Apple Silicon',
		href: '#download/macos-apple-silicon'
	},
	{
		id: 'macos-x64',
		label: 'macOS Intel',
		href: '#download/macos-intel'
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

	if (isWindows) return isArm ? downloadOptions[3] : downloadOptions[2];
	if (isMac) return downloadOptions[0];
	return downloadOptions[0];
}
