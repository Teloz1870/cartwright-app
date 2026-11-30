import { aiCatalogResponse } from '@/lib/agent-catalogs';

/**
 * `GET /.well-known/ard.json` — Agentic Resource Discovery catalogue (ARD v0.91 §5.1).
 *
 * An index of resources this origin already serves, at the well-known location
 * an AI client looks for them. It adds no capability; it removes the guessing.
 * The v0.9 path `/.well-known/ai-catalog.json` serves the same response.
 */

export const revalidate = false;

export function GET(): Response {
  return aiCatalogResponse();
}
