import source from '../../../../legal/terms-of-service.md?raw';
import { renderLegalMarkdown } from '#lib/legal/markdown';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => renderLegalMarkdown(source);
