export const RELEASE_REPO = '5cisummai/Mailbit-Releases';
export const RELEASES_PAGE = `https://github.com/${RELEASE_REPO}/releases/latest`;

export const downloadOptions = [
	{
		id: 'macos-universal',
		label: 'macOS Universal',
		match: (name: string) => name.endsWith('.dmg')
	},
	{
		id: 'windows-x64',
		label: 'Windows x64',
		match: (name: string) =>
			/\.(exe|msi)$/i.test(name) && /(x64|x86_64|win64|windows-x86_64)/i.test(name)
	},
	{
		id: 'windows-arm64',
		label: 'Windows ARM',
		match: (name: string) =>
			/\.(exe|msi)$/i.test(name) && /(arm64|aarch64)/i.test(name)
	}
] as const;

export type DownloadOptionId = (typeof downloadOptions)[number]['id'];

export type DownloadOption = {
	id: DownloadOptionId;
	label: string;
	href: string;
	available: boolean;
};

type GithubAsset = { name: string; browser_download_url: string };
type GithubRelease = { assets: GithubAsset[] };

export const defaultDownloadOptions = (): DownloadOption[] =>
	downloadOptions.map((option) => ({
		id: option.id,
		label: option.label,
		href: RELEASES_PAGE,
		available: false
	}));

export function detectDefaultDownload(
	options: DownloadOption[] = defaultDownloadOptions()
): DownloadOption {
	if (typeof navigator === 'undefined') return options[0];

	const platform = navigator.platform?.toLowerCase() ?? '';
	const ua = navigator.userAgent.toLowerCase();
	const isWindows = platform.includes('win') || ua.includes('windows');
	const isMac = platform.includes('mac') || ua.includes('mac os');
	const isArm = /arm|aarch64/.test(ua) || /arm|aarch64/.test(platform);

	const preferredId: DownloadOptionId = isWindows
		? isArm
			? 'windows-arm64'
			: 'windows-x64'
		: isMac
			? 'macos-universal'
			: 'macos-universal';

	return options.find((option) => option.id === preferredId) ?? options[0];
}

export async function resolveDownloadOptions(
	fetchImpl: typeof fetch = fetch
): Promise<DownloadOption[]> {
	const fallback = defaultDownloadOptions();

	try {
		const response = await fetchImpl(
			`https://api.github.com/repos/${RELEASE_REPO}/releases/latest`,
			{ headers: { Accept: 'application/vnd.github+json' } }
		);
		if (!response.ok) return fallback;

		const release = (await response.json()) as GithubRelease;
		const assets = Array.isArray(release.assets) ? release.assets : [];

		return downloadOptions.map((option) => {
			const asset = assets.find((item) => option.match(item.name));
			return {
				id: option.id,
				label: option.label,
				href: asset?.browser_download_url ?? RELEASES_PAGE,
				available: Boolean(asset)
			};
		});
	} catch {
		return fallback;
	}
}
