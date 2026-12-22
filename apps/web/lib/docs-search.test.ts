import { readFileSync } from 'node:fs';
import { loader } from 'fumadocs-core/source';
import { fetchClient } from 'fumadocs-core/search/client/fetch';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDocsSearchHandler, MAX_SEARCH_QUERY, MAX_SEARCH_ROWS } from './docs-search';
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

  it('prefers passages with every word', async () => {
    const both = createDocsSearchHandler(
      loader({
        baseUrl: '/docs',
        source: {
          files: [
            page('gdpr.mdx', 'Privacy', 'Stripe keeps payment data.'),
            page('checkout.mdx', 'Checkout', 'Point the Stripe webhook at your shop.'),
          ],
        },
      }),
    );
    const res = await both(new Request('https://cartwright.app/api/search?query=stripe%20webhook'));
    expect((await res.json()).map((h: { url: string }) => h.url)).toEqual(['/docs/checkout', '/docs/checkout#first-steps']);
  });

  it('falls back to any word when the words are split between title and text', async () => {
    const hits = await (await get('?query=payments%20stripe')).json();
    expect(hits.map((h: { url: string }) => h.url)).toContain('/docs/payments#first-steps');
  });

  it('caps the rows, whatever the word', async () => {
    const files = Array.from({ length: MAX_SEARCH_ROWS }, (_, i) =>
      page(`p${i}.mdx`, `Shop ${i}`, 'Every page says shop.'),
    );
    const search = createDocsSearchHandler(loader({ baseUrl: '/docs', source: { files } }));
    // The second query has no passage with every word, so it takes the fallback.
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

  it('is the endpoint the search box calls', () => {
    const box = readFileSync(new URL('../components/search.tsx', import.meta.url), 'utf8');
    const api = box.match(/type: 'fetch',\s*api: '([^']+)'/)?.[1];
    expect(api).toBe('/api/search');
    expect(routeExists(api!)).toBe(true);
  });
});
