import type { LoaderOutput, LoaderConfig } from 'fumadocs-core/source';
import { createFromSource } from 'fumadocs-core/search/server';

/** Longer than any real question; past it a query only costs work. */
export const MAX_SEARCH_QUERY = 200;

/** Passed on every search: fumadocs drops its own default of 60 when `limit` is undefined. */
export const MAX_SEARCH_ROWS = 60;

/**
 * The handler behind the docs search box: `GET /api/search?query=…`.
 *
 * The box used to download `/static.json` and search in the browser. That
 * client expects a serialized Orama database, and `/static.json` publishes the
 * documents themselves, so every query found nothing. Serving the database
 * instead would cost each searching visitor about 1.6 MB gzipped and would
 * change a published format, so the index stays on the server.
 *
 * Only `query` is read. fumadocs' own GET also honours `limit`, `tag` and
 * `mode=vector`; this is an anonymous endpoint and the box sends none of them.
 *
 * The index is built on the first query and reused by the instance after that.
 */
export function createDocsSearchHandler<C extends LoaderConfig>(
  loader: LoaderOutput<C>,
) {
  const server = createFromSource(loader, {
    language: 'english',
    // Every word must be in the same passage. By default one matching word is
    // enough, and "stripe webhook" listed the GDPR page above the Stripe one.
    search: { threshold: 0 },
  });

  return async function GET(request: Request): Promise<Response> {
    const query = (new URL(request.url).searchParams.get('query') ?? '')
      .slice(0, MAX_SEARCH_QUERY)
      .trim();
    const results = query ? await server.search(query, { limit: MAX_SEARCH_ROWS }) : [];

    return Response.json(results, {
      // The corpus only changes with a deploy, and a deploy clears this cache.
      headers: { 'Cache-Control': 'public, max-age=0, s-maxage=86400' },
    });
  };
}
