import type { LoaderOutput, LoaderConfig } from 'fumadocs-core/source';
import type { SortedResult } from 'fumadocs-core/search';
import { createFromSource } from 'fumadocs-core/search/server';

/** Longer than any real question; past it a query only costs work. */
export const MAX_SEARCH_QUERY = 200;

/** The most rows one answer holds. */
export const MAX_SEARCH_ROWS = 60;

/** The most passages shown under one page, as in fumadocs' own search. */
const MAX_PASSAGES = 8;

/**
 * Every passage in the docs (about 5,000 in December 2026), with room to grow.
 * Not `Infinity`: Orama allocates an array of this length.
 */
const ALL_PASSAGES = 50_000;

const wordsIn = (text: string) =>
  text.replace(/<\/?mark>/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Put the pages that answer the whole query first.
 *
 * The index returns every page with any of the words, ordered so that "stripe
 * webhook" had the GDPR page above the Stripe one. Its own every-word filter
 * (`threshold: 0`) counts matching terms instead of words: it drops a passage
 * that says both "webhook" and "webhooks", and keeps one that has only
 * "plugin" and "plugins" for the query "install plugin".
 *
 * So pages are ordered by the most query words found in one passage, then in
 * the title, then anywhere on the page, then as the index had them. A word
 * counts when the text has a word that starts with it, as in the index.
 */
export function rankRows(rows: SortedResult[], query: string): SortedResult[] {
  const wanted = [...new Set(wordsIn(query))];
  const found = (row: SortedResult) => {
    const words = wordsIn(row.content);
    return wanted.filter((w) => words.some((word) => word.startsWith(w)));
  };

  const pages: {
    page: SortedResult;
    passages: { row: SortedResult; hits: number }[];
    best: number;
    title: number;
    all: Set<string>;
  }[] = [];
  for (const row of rows) {
    const words = found(row);
    if (row.type === 'page') {
      pages.push({
        page: row,
        passages: [],
        best: words.length,
        title: words.length,
        all: new Set(words),
      });
      continue;
    }
    const page = pages[pages.length - 1];
    page.passages.push({ row, hits: words.length });
    page.best = Math.max(page.best, words.length);
    for (const word of words) page.all.add(word);
  }

  return pages
    .sort((a, b) => b.best - a.best || b.title - a.title || b.all.size - a.all.size)
    .flatMap(({ page, passages }) => [
      page,
      ...passages.sort((a, b) => b.hits - a.hits).slice(0, MAX_PASSAGES).map(({ row }) => row),
    ])
    .slice(0, MAX_SEARCH_ROWS);
}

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
    // Rank every passage, then trim: a page's best one may not be in its first eight.
    search: { groupBy: { properties: ['page_id'], maxResult: ALL_PASSAGES } },
  });

  return async function GET(request: Request): Promise<Response> {
    const query = (new URL(request.url).searchParams.get('query') ?? '')
      .slice(0, MAX_SEARCH_QUERY)
      .trim();
    const results = query
      ? rankRows(await server.search(query, { limit: ALL_PASSAGES }), query)
      : [];

    return Response.json(results, {
      // The corpus only changes with a deploy, and a deploy clears this cache.
      headers: { 'Cache-Control': 'public, max-age=0, s-maxage=86400' },
    });
  };
}
