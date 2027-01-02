import { createDocsSearchHandler } from '@/lib/docs-search';
import { source } from '@/lib/source';

export const GET = createDocsSearchHandler(source);
