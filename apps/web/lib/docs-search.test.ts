import { readFileSync } from 'node:fs';
import { loader } from 'fumadocs-core/source';
import { fetchClient } from 'fumadocs-core/search/client/fetch';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocsSearchHandler, MAX_SEARCH_QUERY, MAX_SEARCH_ROWS, rankRows } from './docs-search';
import { OPENAPI_DOCUMENT } from './openapi';
import { routeExists } from './route-exists';

/**
 * The search box shipped finding nothing, for any query, with no error on
 * screen: its client and its endpoint disagreed about the payload. So these
 * tests put the real fumadocs client on the real handler instead of asserting
 * on either side alone.
 */

const page = (path: string, title: string, content: string) => ({
  type: 'page' as const,
  path,
  data: {
    title,
    description: `About ${title}`,
    structuredData: {
      headings: [{ id: 'first-steps', content: 'First steps' }],
      contents: [{ heading: 'first-steps', content }],
    },
  },
});

const GET = createDocsSearchHandler(
  loader({
    baseUrl: '/docs',
    source: {
      files: [
        page('install.mdx', 'Install', 'Run the CLI to scaffold a new shop.'),
        page('payments.mdx', 'Payments', 'Connect Stripe and take a test order.'),
      ],
    },
  }),
);

/** The page order for a query, over pages given as [slug, title, ...passages]. */
async function order(query: string, ...pages: [string, string, ...string[]][]) {
  const search = createDocsSearchHandler(
    loader({
      baseUrl: '/docs',
      source: {
        files: pages.map(([slug, title, ...passages]) => {
          const file = page(`${slug}.mdx`, title, '');
          file.data.description = 'About.';
          file.data.structuredData.contents = passages.map((content) => ({ heading: 'first-steps', content }));
          return file;
        }),
      },
    }),
  );
  const res = await search(
    new Request(`https://cartwright.app/api/search?query=${encodeURIComponent(query)}`),
  );
  const rows: { type: string; url: string; content: string }[] = await res.json();
  return { rows, pages: rows.filter((r) => r.type === 'page').map((r) => r.url.slice('/docs/'.length)) };
}

const get = (search: string) => GET(new Request(`https://cartwright.app/api/search${search}`));

afterEach(() => vi.unstubAllGlobals());

describe('the docs search', () => {
  it('finds a page through the client the search box uses', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://cartwright.app' } });
    vi.stubGlobal('fetch', (url: URL) => GET(new Request(url)));
    const client = fetchClient({ api: '/api/search', cache: new Map() });

    const hits = await client.search('scaffold');
    expect(hits.map((h) => h.url)).toEqual(['/docs/install', '/docs/install#first-steps']);
    expect(hits[1].content).toContain('<mark>scaffold</mark>');
    expect(await client.search('zzzunknown')).toEqual([]);
  });

  it('answers an empty, blank or missing query with an empty array', async () => {
    for (const search of ['', '?query=', '?query=%20%20']) {
      const res = await get(search);
      expect(res.status, search).toBe(200);
      expect(await res.json(), search).toEqual([]);
    }
  });

  it('puts the page with every word in one passage first', async () => {
    // Orama's own every-word filter drops this passage: "webhook" also matches "Webhooks".
    const both: [string, string, string] = ['b', 'Checkout', 'Register the Stripe webhook. Webhooks are retried.'];
    expect((await order('stripe webhook', ['a', 'Privacy', 'Stripe, stripe, stripe.'], both)).pages).toEqual(['b', 'a']);
    expect((await order('stripe webhook', both, ['a', 'Privacy', 'Stripe, stripe, stripe.'])).pages).toEqual(['b', 'a']);
  });

  it('does not take two forms of one word for two words', async () => {
    // … and the same filter returned only the first page here, for "plugin" + "plugins".
    const { pages } = await order(
      'install plugin',
      ['one', 'Extras', 'A plugin sits among plugins.'],
      ['two', 'Setup', 'Install it, then add a plugin.'],
    );
    expect(pages).toEqual(['two', 'one']);
  });

  it('ranks by one passage, then the title, then the whole page, then the index', () => {
    // Handmade rows in the worst order, so the index cannot get it right by luck.
    const rows = (id: string, title: string, ...passages: string[]) => [
      { id, type: 'page' as const, url: `/docs/${id}`, content: title },
      ...passages.map((content, i) => ({ id: `${id}-${i}`, type: 'text' as const, url: `/docs/${id}#${i}`, content })),
    ];
    const ranked = rankRows(
      [
        ...rows('one-word', 'Other', 'a <mark>voice</mark>'),
        ...rows('one-word-later', 'Other', 'a <mark>voice</mark>'),
        ...rows('split', 'Other', 'a <mark>voice</mark>', 'a <mark>refund</mark>'),
        ...rows('title', '<mark>Voice</mark>', 'a <mark>voice</mark>'),
        ...rows('passage', 'Other', 'a <mark>voice</mark>', 'a <mark>voice</mark> <mark>refund</mark>s'),
      ],
      'Voice refund',
    );
    expect(ranked.filter((r) => r.type === 'page').map((r) => r.id)).toEqual([
      'passage',
      'title',
      'split',
      'one-word',
      'one-word-later',
    ]);
    expect(ranked[1].id).toBe('passage-1');
  });

  it('shows the best eight passages of a page, wherever they are', async () => {
    const filler = Array.from({ length: 12 }, () => ['Stripe.', 'Webhook.']).flat();
    const long = `${'Long text. '.repeat(400)} Stripe webhook.`;
    const { rows } = await order('stripe webhook', ['a', 'Checkout', ...filler, long]);
    expect(rows).toHaveLength(1 + 8);
    expect(rows[1].content.startsWith('Long text.')).toBe(true);
  });

  it('ranks before it cuts, so the best page is found however far down the index put it', async () => {
    const loud = Array.from({ length: 2 * MAX_SEARCH_ROWS }, (_, i): [string, string, string] => {
      const word = i % 2 ? 'Stripe' : 'Webhook';
      return [`loud-${i}`, word, `${word} ${word} ${word}.`];
    });
    const { pages } = await order('stripe webhook', ...loud, [
      'answer',
      'Checkout',
      `${'Long text. '.repeat(400)} Stripe webhook.`,
    ]);
    expect(pages[0]).toBe('answer');
  });

  it('caps the rows, whatever the word', async () => {
    const files = Array.from({ length: MAX_SEARCH_ROWS }, (_, i) =>
      page(`p${i}.mdx`, `Shop ${i}`, 'Every page says shop.'),
    );
    const search = createDocsSearchHandler(loader({ baseUrl: '/docs', source: { files } }));
    for (const query of ['shop', 'shop%20zzzunknown']) {
      const res = await search(new Request(`https://cartwright.app/api/search?query=${query}`));
      expect(await res.json(), query).toHaveLength(MAX_SEARCH_ROWS);
    }
  });

  it('ignores parameters the box does not send', async () => {
    const plain = await (await get('?query=stripe')).json();
    expect(plain).not.toEqual([]);
    // fumadocs' own handler throws on `mode=vector` here (no embeddings).
    const res = await get('?query=stripe&mode=vector&limit=1&tag=x');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(plain);
  });

  it('reads only the first characters of an oversized query', async () => {
    const hits = await (await get(`?query=stripe${'%20'.repeat(MAX_SEARCH_QUERY)}scaffold`)).json();
    expect(hits.map((h: { url: string }) => h.url)).toEqual(['/docs/payments', '/docs/payments#first-steps']);
  });

  it('keeps the bounds it publishes', async () => {
    expect([MAX_SEARCH_QUERY, MAX_SEARCH_ROWS]).toEqual([200, 60]);
    const op = JSON.stringify((OPENAPI_DOCUMENT.paths as Record<string, unknown>)['/api/search']);
    expect(op).toContain('first 200 characters');
    expect(op).toContain('at most 60 rows');
    expect((await get('?query=stripe')).headers.get('cache-control')).toBe('public, max-age=0, s-maxage=86400');
  });

  it('is mounted on GET, over the docs source', async () => {
    vi.doMock('@/lib/source', () => ({
      source: loader({ baseUrl: '/docs', source: { files: [page('a.mdx', 'Mounted', 'Text.')] } }),
    }));
    const route = await import('@/app/api/search/route');
    const res = await route.GET(new Request('https://cartwright.app/api/search?query=mounted'));
    expect((await res.json())[0].url).toBe('/docs/a');
    expect(Object.keys(route)).toEqual(['GET']);
  });

  it('is the endpoint the search box calls', () => {
    const box = readFileSync(new URL('../components/search.tsx', import.meta.url), 'utf8');
    const api = box.match(/type: 'fetch',\s*api: '([^']+)'/)?.[1];
    expect(api).toBe('/api/search');
    expect(routeExists(api!)).toBe(true);
  });
});
