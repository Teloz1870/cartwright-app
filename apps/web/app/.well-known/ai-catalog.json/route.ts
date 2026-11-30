import { aiCatalogResponse } from '@/lib/agent-catalogs';

/**
 * `GET /.well-known/ai-catalog.json` — the ARD v0.9 catalogue path.
 *
 * ARD v0.91 moved the catalogue to `/.well-known/ard.json`; a consumer MAY
 * still read this one, so it stays and serves the identical response.
 */

export const revalidate = false;

export function GET(): Response {
  return aiCatalogResponse();
}
