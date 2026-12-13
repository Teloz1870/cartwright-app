import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MCP_TOOLS } from './mcp-tools';
import { METHODS, ORIGINS, WHEN_TO_USE } from './when-to-use';
import { routeExists } from './route-exists';

/**
 * The origin claims are a RATCHET.
 *
 * Until 2026-09-06 three surfaces sold a WooCommerce migration that does not
 * exist ("Hoptify can pull design + products across", "CSV covers catalog
 * exports from Shopify, WooCommerce, Magento and Squarespace", "column mapping
 * is configurable"). The V4 replay baseline measured what an AI did with that:
 * one run asserted that variants move, that `/?p=123` redirects work and that
 * "a Woo migration needs --profile full" — none true — and two more called
 * redirects undocumented (they exist; one clause on one page). So every
 * surface that names WordPress or WooCommerce must say, in the same file, what
 * is not built; the retired phrases can never return; and an origin may move
 * from planned to shipped only with a docs route that exists.
 *
 * Known limits (Gemini R2, nits 5-6), stated rather than hidden: the
 * promise-shape rule accepts any negation word within 150 chars, so "one-click
 * … no downtime" would pass — the reader of a review still has to read; and
 * the page-parity check matches names, not table cells. Both are ratchets
 * against the drift that was measured, not proofs of honesty.
 */
const ROOT = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

const SURFACES = [
  'lib/when-to-use.ts',
  'lib/mcp-tools.ts',
  'lib/comparisons.ts',
  'components/landing/faq.tsx',
  'content/docs/faq.mdx',
  'content/docs/features/product-variants.mdx',
  'content/docs/why-cartwright.mdx',
  'content/docs/getting-started/choose-your-path.mdx',
  'lib/use-cases.ts',
  // Widened after Gemini R2 (nit 4): pages that could grow a promise without
  // ever having sold one. The guards are cheap; the list is the known set of
  // surfaces that talk about migration or the profiles at all.
  'content/docs/getting-started/cli-options.mdx',
  'content/docs/getting-started/plain-website.mdx',
  'content/docs/in-the-box.mdx',
  'app/llms.txt/route.ts',
  'lib/home-markdown.ts',
  // The WooCommerce status page (TREND8-a) names the platform on nearly every line.
  'content/docs/migrate/woocommerce.mdx',
];

/** Every surface that promises redirects. Since engine v0.62.0 (RED1) the proxy serves them from the database when Redis is absent, so none may say Redis is required. */
const REDIRECT_SURFACES = ['lib/when-to-use.ts', 'lib/comparisons.ts', 'components/landing/faq.tsx', 'content/docs/faq.mdx', 'content/docs/why-cartwright.mdx', 'content/docs/getting-started/choose-your-path.mdx', 'content/docs/in-the-box.mdx', 'content/docs/migrate/woocommerce.mdx'];

/** Every surface that names Hoptify must couple it to --profile full within 600 chars. */
const HOPTIFY_SURFACES = [
  'lib/comparisons.ts',
  'lib/use-cases.ts',
  'lib/when-to-use.ts',
  'lib/mcp-tools.ts',
  'components/landing/faq.tsx',
  'content/docs/faq.mdx',
  'content/docs/why-cartwright.mdx',
  'content/docs/in-the-box.mdx',
  'content/docs/getting-started/choose-your-path.mdx',
  'app/(home)/onboarding/onboarding-client.tsx',
  'app/(home)/onboarding/page.tsx',
  // Falsifier R3 grepped all of apps/web: these three sold Hoptify with no profile.
  'app/(home)/pricing/page.tsx',
  'app/(home)/integrations/page.tsx',
  'content/docs/roadmap.mdx',
];

const RETIRED = [
  'pull design + products across',
  'covers catalog exports from',
  'column mapping is configurable',
];

describe('origin claims stay honest', () => {
  it.each(SURFACES)('%s never carries a retired phrase', (rel) => {
    const src = read(rel);
    for (const phrase of RETIRED) expect(src, phrase).not.toContain(phrase);
  });

  it.each(SURFACES)('%s qualifies every WordPress/WooCommerce mention that promises a move', (rel) => {
    // Window-level, not file-level: one honest sentence at the top of a file
    // must not license a new promise at the bottom (Gemini R1, nit 3). Only
    // promise-shaped windows count — "PHP + WordPress + MySQL" in a
    // comparison row is a description, not a migration claim.
    const src = read(rel);
    const PROMISE = /import|migrat|\bmove|bring[s]? [^.]{0,40}across|pull/i;
    const QUALIFIER = /not yet|planned, not built|not built|does not exist|no (dedicated|WordPress|WooCommerce)|simple products|by hand|Cartwright never runs on|never runs on PHP|WordPress hosting/i;
    for (const m of src.matchAll(/WooCommerce|WordPress/g)) {
      const window = src.slice(Math.max(0, m.index! - 700), m.index! + 700);
      if (!PROMISE.test(window)) continue;
      expect(window, `${rel} @${m.index}: "${src.slice(m.index!, m.index! + 60)}"`).toMatch(QUALIFIER);
    }
  });

  it.each(REDIRECT_SURFACES)('%s never says an admin-managed redirect needs Upstash Redis (engine v0.62.0, RED1)', (rel) => {
    // Per mention: the engine serves the redirect map from the database when
    // Redis is not configured (lib/redirects/load.ts), so "Redis required" is
    // now a false limit that would push a shop owner to buy what they do not need.
    const src = read(rel);
    const mentions = [...src.matchAll(/admin[- ]managed redirect|admin redirects/gi)];
    expect(mentions.length, rel).toBeGreaterThanOrEqual(1);
    for (const m of mentions) {
      const near = src.slice(Math.max(0, m.index! - 300), m.index! + 300);
      expect(near, `${rel} @${m.index}`).not.toMatch(/Redis required|need Upstash Redis|no redirect fires|nothing redirects|nothing at `\/admin\/redirects` fires/);
    }
  });

  it.each(HOPTIFY_SURFACES)('%s couples every Hoptify mention to --profile full (falsifier R2: /compare/shopify had none)', (rel) => {
    // Per mention, per surface: scoping this to one file left /compare/shopify
    // selling Hoptify with no profile and no limits.
    const src = read(rel);
    for (const m of src.matchAll(/Hoptify/gi)) {
      // 600 chars: an ORIGINS entry's `today` sits that far from its `minProfile`.
      const window = src.slice(Math.max(0, m.index! - 600), m.index! + 600);
      expect(window, `${rel} @${m.index}`).toMatch(/--profile[= ]full|profile full|full profile|only in full|minProfile: 'full'/);
    }
    expect(src).not.toContain('pull design and catalogue across');
    expect(src).not.toContain('pull your palette and products across');
  });

  it('the URL origin says imported services have no public page on a customer scaffold', () => {
    // Engine: app/[locale]/services/* is saas-gated (Teloz-only) and pruned by
    // the light profile; classify.ts still routes /services|ydelser|… there.
    const url = ORIGINS.find((o) => o.id === 'url')!;
    expect(url.notYet).toMatch(/public page for imported services/);
    expect(url.today).not.toMatch(/pages, services and posts/);
    expect(read('components/landing/faq.tsx')).toMatch(/no public page today/);
    expect(read('content/docs/getting-started/choose-your-path.mdx')).toMatch(/public page for imported services/);
  });

  it.each(SURFACES)('%s never states a promise-shaped migration claim without a negation beside it', (rel) => {
    // The window rule above accepts a promise that sits next to an honest
    // sentence (measured while proving it). Promise SHAPES are therefore
    // blocked outright unless negated within 150 chars — "A one-click
    // migration. There is no importer yet" passes; "One click imports your
    // whole catalogue. CSV covers simple products" does not.
    const src = read(rel);
    const SHAPES = [
      /one[- ]click/gi,
      /(whole|entire|full) (WooCommerce|WordPress|Shopify) (catalogue|catalog|site|shop|store)/gi,
      /(imports?|pulls?|brings?|moves?|migrates?) (your|the) (entire|whole|full|complete) /gi,
      /everything (moves|comes|carries) (across|over)/gi,
    ];
    const NEGATION = /not yet|there is no|\bno\b|\bnot\b|planned|not built|does not|never|cannot/i;
    for (const shape of SHAPES) {
      for (const m of src.matchAll(shape)) {
        const near = src.slice(Math.max(0, m.index! - 150), m.index! + 150);
        expect(near, `${rel} @${m.index}: "${m[0]}"`).toMatch(NEGATION);
      }
    }
  });

  it('the when-to-use block carries "not yet" and the query-permalink limit an AI otherwise promises', () => {
    expect(WHEN_TO_USE).toContain('Not yet:');
    expect(WHEN_TO_USE).toContain('/?p=123');
    expect(WHEN_TO_USE).toMatch(/planned, not built/);
  });

  it('describe_engine carries the axes, with the WooCommerce importer marked planned and Shopify pinned to full', async () => {
    const out = JSON.parse((await MCP_TOOLS.describe_engine.handler()).content[0].text) as {
      axes: Record<string, string>;
      methods: typeof METHODS;
      origins: typeof ORIGINS;
      goodFit: string[];
      links: { choosePath: string };
    };
    expect(Object.keys(out.axes).sort()).toEqual(['method', 'origin', 'profile']);
    expect(out.methods.map((m) => m.id)).toEqual(METHODS.map((m) => m.id));
    const woo = out.origins.find((o) => o.id === 'woocommerce')!;
    expect(woo.status).toBe('planned');
    expect(woo.notYet.length).toBeGreaterThan(40);
    expect(out.origins.find((o) => o.id === 'shopify')!.minProfile).toBe('full');
    expect(out.goodFit.join('\n')).toMatch(/planned, not built/);
    expect(routeExists(new URL(out.links.choosePath).pathname)).toBe(true);
  });

  it('comparison FAQ answers carry no backticks — they render as plain text and as FAQPage JSON-LD', () => {
    // Falsifier R3: `--profile full` rendered literally on /compare/shopify.
    expect(read('lib/comparisons.ts')).not.toMatch(/a: '[^']*`/);
  });

  it('the ratchet: exactly these origins are planned, and every origin points at a docs route that exists', () => {
    // Moving an origin to `shipped` is a one-line diff here — and it may only
    // happen with a runbook the reader can follow.
    expect(ORIGINS.filter((o) => o.status === 'planned').map((o) => o.id)).toEqual(['woocommerce']);
    for (const o of ORIGINS) expect(routeExists(o.docs), o.id).toBe(true);
  });
});

/**
 * The WooCommerce status page and the storefront route map, against the engine
 * (falsifier on app #410, measured on engine origin/main 1f861db2). Each pin is
 * a sentence that was false on that page, so it cannot come back.
 */
describe('the WooCommerce status page matches the engine', () => {
  const woo = read('content/docs/migrate/woocommerce.mdx');
  const IMPORTER = '**A WooCommerce importer in the admin.**';
  const lineWith = (src: string, needle: string) => src.split('\n').find((l) => l.includes(needle)) ?? '';

  it('dates trailingSlash routing to v0.60.0 (engine CHANGELOG v0.60.0), not v0.61.0', () => {
    const bullet = lineWith(woo, '`trailingSlash: true`');
    expect(bullet).toMatch(/v0\.60\.0/);
    expect(bullet).not.toMatch(/v0\.61\.0/);
  });

  it('names the Sheets sync for SKUs and the Drive folder import for media instead of saying nothing carries them', () => {
    // plugins/google-workspace/lib/sheets-sync.ts writes `sku`; drive-import.ts downloads at most 50 files a run.
    expect(woo).not.toMatch(/do not move by any engine path|moves one file at a time/);
    expect(woo).toMatch(/`sheetsSync`[^\n]*`sku`/);
    expect(woo).toMatch(/`drive\.import_folder`[^\n]*\b50\b/);
  });

  it('pages a Drive folder up to 20,000 files from v0.63.0, 50 downloads a run (engine #666, DRIVE-IMPORT-PAGINATION)', () => {
    // plugins/google-workspace/lib/drive-import.ts at engine f0792092: LIST_PAGE_SIZE = 1000,
    // MAX_LIST_PAGES = 20, MAX_FILES_WALKED = 20,000 (:28-31); MAX_FILES_PER_IMPORT = 50 counts
    // downloads, imported or failed (:21-23, :122-123). findImportedDriveFileIds skips a file whose
    // driveFileId is already in MediaAsset as `skipped` with no download (:103-109). `more` is true
    // when the run stops at 50 with files left (:124-125); after 20 pages with a nextPageToken it
    // pushes `drive-folder-too-large: … Split it into folders of at most 20,000 files.` and leaves
    // `more` false (:134-137). google/drive.ts orders by "modifiedTime desc,name". lib/tools/drive.ts
    // adds `more: z.boolean()`; admin/drive/actions.ts adds &more=1 / &toolarge=1 to the redirect.
    const images = lineWith(woo, '**Images are stored as the URLs you give**');
    expect(images).toMatch(/`\/admin\/drive` or the `drive\.import_folder` tool copies each new JPEG, PNG or WebP up to 5 MB in one folder into the media library \(`\/admin\/media`\) on its own Blob URL and passes over every other file/);
    expect(images).toMatch(/From v0\.63\.0 a run walks the folder newest first by modified time, through Drive's list in pages of up to 1,000 files, and downloads at most 50 files, imported or failed\./);
    expect(images).toMatch(/A file an earlier run imported counts as skipped and is not downloaded again, so the next run continues where the last one stopped: run it again until it answers `more: false`/);
    // MAX_LIST_PAGES caps pages, not files: Drive's pageSize is a maximum, so 20,000 is a ceiling.
    expect(images).toMatch(/walks at most 20 pages, so it reaches at most the folder's 20,000 most recently modified files\./);
    expect(images).toMatch(/When a run has walked all 20 pages and Drive still has a next page, it ends with `more: false` and a `drive-folder-too-large` error: the files past them are never imported, however often it runs, so split the folder into folders of at most 20,000 files\./);
    // Not changed by #666 (its CHANGELOG says so): put() runs before findOrCreateBySha256 returns an
    // existing asset by sha256, which keeps its own driveFileId, so the copy is not skipped next run;
    // a failed file creates no MediaAsset either. Both count as downloads, so 50 of them, newer than
    // a file still to import, stop every run before it with more: true.
    expect(images).toMatch(/A file that failed is tried again on every run, and one whose bytes match an image the library already holds — from another upload, or another file in the folder — is downloaded again on every run, uploaded to Blob again, unused, and counted as imported; both count toward the run's 50\./);
    expect(images).toMatch(/Once 50 of them are more recently modified than a file still to import, no run reaches that file: each spends its 50 downloads on them and answers `more: true`, so take them out of the folder\./);
    // lib/tools/images.ts: MAX_IMAGE_BYTES = 5_000_000, SNIFF_MIMES jpeg/png/webp (+ mp4 at 10 MB).
    expect(images).toMatch(/`images\.import_from_url` tool \(`lib\/tools\/images\.ts`, over `POST \/api\/v1\/tools\/images\.import_from_url` — \[MCP tools\]\(\/docs\/api\/mcp-tools\); JPEG, PNG or WebP up to 5 MB, needs `BLOB_READ_WRITE_TOKEN`\)/);
    expect(images).toMatch(/pass each folder's ID as `folderId` to `drive\.import_folder`/);
    expect(lineWith(woo, '**Copy the product images**')).toMatch(/from Google Drive with `drive\.import_folder`, one folder per run: from v0\.63\.0 run it again until it answers `more: false`, with at most 20,000 files in a folder; on v0\.62\.0 in folders of at most 50 images each/);
  });

  it('keeps v0.62.0\'s Drive import to the 50 files one run reads (falsifier R4, MUST-FIX), and drops the 50-file story as the whole truth', () => {
    // v0.62.0 drive-import.ts lists the folder once with pageSize MAX_FILES_PER_IMPORT = 50 and no
    // pageToken; a file already in MediaAsset returns { ok: true, skipped: false } and counts as imported.
    const images = lineWith(woo, '**Images are stored as the URLs you give**');
    expect(images).toMatch(/On v0\.62\.0 a run reads at most the folder's 50 most recently modified files, never asks Drive for the next page, and counts a file it copied on an earlier run as imported again, so use folders of at most 50 files there, images only\./);
    // Falsifier R5 (NIT) on the old wording: pageSize is a maximum, so 50 is a ceiling, not a count.
    expect(images).not.toMatch(/reads only the folder's first 50 files/);
    expect(images).not.toMatch(/up to 50 such images per run/);
    expect(images).not.toMatch(/copies nothing new/);
    // The pre-#666 sentence that made 50 the import's only limit, unqualified by a release.
    expect(images).not.toMatch(/use Google Drive folders of at most 50 files each, images only: a run of/);
    expect(lineWith(woo, '**Copy the product images**')).not.toMatch(/\(or from Drive folders of at most 50 images each with `drive\.import_folder`, one folder per run\)/);
  });

  it('caps a product CSV import at the 1 MB a Server Action takes (falsifier R4, MUST-FIX)', () => {
    // app/admin/produkter/import/actions.ts importProductsAction(csvText) is a Server Action; the
    // engine's next.config.ts sets no experimental.serverActions.bodySizeLimit, and Next 16.4.2
    // defaults it to 1 MB (serverActions.md, "bodySizeLimit"). Measured: 1.2 MB → "Body exceeded 1 MB limit."
    const cap = lineWith(woo, '**Under 1 MB per file.**');
    expect(cap).toMatch(/Server Action[^\n]*caps a Server Action's request at 1 MB unless `experimental\.serverActions\.bodySizeLimit`[^\n]*the engine's does not/);
    expect(cap).toMatch(/fails as a whole[^\n]*nothing saved/);
    expect(cap).toMatch(/split the file into parts well under 1 MB/);
    expect(lineWith(woo, '**Copy the product images**')).toMatch(/`\/admin\/produkter\/import`, in files under 1 MB/);
  });

  it('pins the product CSV and redirect import limits as the engine sets them', () => {
    // lib/products-csv.ts: upsert per row, no dry run, categorySlug looked up in existing categories.
    // lib/redirects/import.ts REDIRECT_IMPORT_LIMITS = { maxRows: 2000, maxBytes: 256 * 1024 };
    // lib/redirects/load.ts TTL_MS = 60_000.
    expect(lineWith(woo, '**One row is one simple product**')).toMatch(/There is no dry run\./);
    expect(lineWith(woo, '**Row rules:**')).toMatch(/`categorySlug` must name a category that already exists — the import never creates one/);
    expect(lineWith(woo, '**The rules**')).toMatch(/at most 2,000 rows and 256 KB per file; status `301` \(the default\) or `302`/);
    expect(lineWith(woo, '**No Redis needed.**')).toMatch(/cached for 60 seconds per server instance/);
    expect(woo).toMatch(/^Each answers with a `308` \(not the table's `301`\)/m);
  });

  it('tells the owner a redirect source is matched undecoded, and that a slug with æ/ø/å cannot be kept', () => {
    // lib/redirects/match.ts looks map[path] up as the request sends it; import.ts and store.ts
    // only trim and strip the trailing slash. products-csv.ts: slug must match /^[a-z0-9-]+$/.
    const rules = lineWith(woo, '**The rules**');
    expect(rules).toMatch(/character for character, without decoding it[^\n]*percent-encoded/);
    expect(rules).toMatch(/`\/r%c3%b8d-stol` for an `ø`[^\n]*the case of those letters counts[^\n]*add a second row for `\/r%C3%B8d-stol`; a row for `\/rød-stol` itself never matches/);
    expect(woo).toMatch(/a Cartwright slug holds only `a–z`, `0–9` and `-`, so a slug with `æ`, `ø` or `å` gets a new one and its old address a row/);
  });

  it('says what step 9 shows under the default localePrefix: the 301, then next-intl\'s 307, then the 200', () => {
    // An old WordPress path has no locale, so the merchant redirect's destination has none
    // (lib/redirects/match.ts) and next-intl's middleware adds it with a 307 (proxy.ts).
    const hops = lineWith(woo, '**The hops before it.**');
    expect(hops).toMatch(/The old shop's addresses carry no language, and a redirect keeps the language of the request \(`lib\/redirects\/match\.ts`\), so with the default `localePrefix: "always"` a redirected address answers `301` to the new page without a language, then next-intl's `307` to that page in a language[^\n]*and `200` there/);
    expect(hops).toMatch(/The `307` is temporary because the language depends on who asks\./);
    expect(hops).toMatch(/localePrefix: "never"/);
    // Falsifier R3 on app#412 (NIT): the `[^\n]*` gap above let the language clause say "not the
    // defaultLocale", "any language the browser asks for", or lead with a /da/ example. next-intl
    // (i18n/routing.ts: defaultLocale = brand.defaultLocale) uses it when the request names no
    // locale it has; a scaffold is locales ["en"] (apps/cli/src/scaffold.ts).
    expect(hops).toMatch(/then next-intl's `307` to that page in a language — the shop's `defaultLocale` for a request like curl's that asks for none \(`\/en\/…` in a shop from `npx create-cartwright`, which starts English-only\), or a language the browser asks for that the shop has — and `200` there \(`proxy\.ts`\)\./);
  });

  it('step 9 restores the /admin-prefixed exception to the hop order (falsifier R3 on app#412, MUST-FIX)', () => {
    // proxy.ts skips the redirect lookup for pathname.startsWith("/admin") with no slash after it,
    // and the admin gate takes only /admin, /admin/… and /<locale>/admin…. So a row for /admin-old
    // fires on the SECOND request, after next-intl's 307 has added the language. Measured (real
    // next dev, engine 1f861db2, row /admin-old → /contact, "always"): trailingSlash off:
    // /admin-old/ → 308 /admin-old → 307 /en/admin-old → 301 /en/contact → 200; on:
    // /admin-old/ → 307 /en/admin-old/ → 301 /en/contact/ → 200 — the 301 is not first.
    // Engine #693 (PROXY-SEGMENT-BOUNDARIES, merged as 07278b9a, shipped in v0.64.0): the
    // lookup skips only isAdminPath (/admin, /admin/…) and the admin gate is ADMIN_SEGMENT_RE
    // (^(/<locale>)?/admin(/|$)), so from v0.64.0 the exception is gone. The page
    // keeps it as v0.63.0's and says that.
    const hops = lineWith(woo, '**The hops before it.**');
    expect(hops).toMatch(/On v0\.63\.0, under `"always"` a row whose source only begins with `\/admin`, such as `\/administration\/` or `\/admin-old\/`, is the exception, with `trailingSlash` on or off: the lookup skips that address's first request \(above\), so the row fires one hop later, on the request that carries the language — next-intl's `307` comes before your `301`, and the `301` goes to the new page already in that language\. From v0\.64\.0 there is no such exception: that row answers like any other\./);
  });

  it('names the old addresses the proxy never looks a redirect up for, and what the owner does instead', () => {
    // proxy.ts on v0.63.0: the matcher leaves out every dotted path and anything starting /hero
    // (no slash after it); the lookup is skipped for startsWith("/api") / ("/admin") and comes
    // after the /oauth branch (lib/locale-exempt.ts). Under "never", next.config.ts sends
    // /om-os to /about and canonicalTrustRedirect sends /info/<alias> on before the lookup.
    // planRedirectImport accepts every one of those rows, so the dry run cannot warn.
    // Engine #693 (PROXY-SEGMENT-BOUNDARIES, 07278b9a, v0.64.0) makes all three whole segments: the matcher
    // reads `hero(?![^/])`, the lookup skips isApiPath / isAdminPath (/api, /api/…, /admin,
    // /admin/…). The page states v0.63.0's prefixes "on v0.63.0" and the segments "from
    // v0.64.0", so both are pinned.
    const bullet = lineWith(woo, '**Some paths never reach your redirects.**');
    expect(bullet).toMatch(/dry run counts it valid/);
    expect(bullet).toMatch(/dot anywhere[^\n]*`\/wp-content\/uploads\/`[^\n]*`matcher`/);
    expect(bullet).toMatch(/on v0\.63\.0 a path that begins with `\/hero` — `\/heroes\/`, `\/hero-sale\/` — and from v0\.64\.0 only the `\/hero` folder, `\/hero` and every path below `\/hero\/`/);
    expect(bullet).toMatch(/`\/api` and everything below `\/api\/` — on v0\.63\.0 any path that begins with `\/api`, `\/apiary\/` as well, since that check has no slash after it/);
    expect(bullet).toMatch(/`\/oauth`/);
    // Falsifier R4 (MUST-FIX): /administration skips the lookup only on its first request. The
    // admin branch takes /admin and /admin/… alone (proxy.ts), so under "always" next-intl's 307
    // adds /en and the row answers; under "never" next-intl rewrites, and it never does.
    expect(bullet).not.toMatch(/`\/apiary\/` and `\/administration\/`/);
    expect(bullet).toMatch(/localePrefix: "never"[^\n]*on v0\.63\.0, any other path that begins with `\/admin`, such as `\/administration\/`/);
    expect(bullet).toMatch(/With the default `"always"` all three reach your row/);
    expect(bullet).toMatch(/on v0\.63\.0 `\/administration\/` is skipped only on its first request: next-intl's `307` adds the language, and your row answers the request after it/);
    expect(bullet).toMatch(/From v0\.64\.0 these checks read whole path segments \(`proxy\.ts`\), so `\/heroes\/`, `\/hero-sale\/`, `\/apiary\/`, `\/administration\/` and `\/admin-old\/` reach your row on their first request, under `"always"` and `"never"` alike\./);
    expect(bullet).toMatch(/localePrefix: "never"[^\n]*`\/om-os`[^\n]*`next\.config\.ts`[^\n]*`\/info\/om-os`/);
    const instead = lineWith(woo, '**What to do with those instead.**');
    expect(instead).toMatch(/`redirects\(\)`[^\n]*`next\.config\.ts`[^\n]*before the proxy[^\n]*`\/favicon\.ico`/);
    expect(instead).toMatch(/host's or CDN's redirect rules/);
    // Step 6 must not leave the owner believing the dry run vetted them.
    expect(lineWith(woo, '**Write the redirect CSV**')).toMatch(/the dry run passes them/);
    // choose-your-path promises "a redirect for every old path you care about".
    const path = read('content/docs/getting-started/choose-your-path.mdx');
    expect(lineWith(path, 'an admin-managed redirect for every old path')).toMatch(/never a path with a dot[^\n]*`\/wp-content\/uploads\/`/);
  });

  it('step 9 counts Next\'s own 308 that an old slash address takes first when trailingSlash is off', () => {
    // next.config.ts sets skipTrailingSlashRedirect only with urls.trailingSlash on; off, Next
    // strips the slash with a 308 before the proxy runs (measured: demo.cartwright.app
    // /product-category/chairs/ → 308 → 307 → 404).
    const hops = lineWith(woo, '**The hops before it.**');
    expect(hops).toMatch(/With `trailingSlash` off \(the default\), an old address that ends in `\/` first answers Next's own `308` to the same path without it \(`next\.config\.ts` turns that redirect off only together with `trailingSlash`\), and the hops below come after that one\./);
    expect(hops).toMatch(/`trailingSlash` off[^\n]*`308`[^\n]*`301`[^\n]*`307`/);
  });

  it('step 9 reads the END of the chain: three end states, each true whatever the URL options (falsifier R2 on app#412)', () => {
    // The hop lists of R3–R5 kept growing a new exception per round. Step 9 now says what each
    // last status line means — a meaning that holds by construction of proxy.ts — and keeps only
    // the short chains whose conditions it states.
    expect(lineWith(woo, '**Check from outside**')).toMatch(/read every status line\. The last one, and the address it answers for, is what a visitor gets\. Then submit the new `\/sitemap\.xml` to your search console\./);
    // Falsifier R3 on app#412 (MUST-FIX): app/[locale]/product/[slug]/loading.tsx and
    // category/[slug]/loading.tsx make those pages stream, so the 200 is sent before notFound()
    // (product page.tsx:133, category page.tsx:145) runs. Measured read-only 2026-10-24 on
    // demo.cartwright.app: /product/no-such-product-check/ → 308 → 307 → 200 "Product not found",
    // /produkt/… → 308 → 301 → 307 → 200, /category/no-such-cat-check/ → 200 "Category not found",
    // both with <meta name="robots" content="noindex"/>; /info/no-such-info-check/ → 404.
    // Product.notFound is "Product not found" (messages/en.json) / "Produkt ikke fundet" (da.json);
    // the category title is the literal "Category not found".
    // Engine #671 (SOFT-404-PDP-PLP, branch fix/soft-404-pdp-plp 3ca267e8): both page.tsx files run
    // the redirect and the lookup, then notFound(), BEFORE their own <Suspense> (product page.tsx
    // :140-154, category page.tsx :151-167), and the loading.tsx files became product-skeleton.tsx /
    // category-skeleton.tsx, so a missing slug is a real 404 (tests/e2e/shop.spec.ts). v0.62.0 keeps
    // the streamed 200, so the page says both, each with its release.
    const ok = lineWith(woo, '**A `200` on a page of yours**');
    expect(ok).not.toMatch(/or because it already is a route\. Check/);
    expect(ok).not.toMatch(/route — except at a product or category address/);
    expect(ok).toMatch(/\(not the login page\): the address is handled — by your row, by one of the shop's own redirects \(above\), or because it already is a route\. From v0\.63\.0 that holds at a product or category address too: a product or category that does not exist answers `404` \(below\)\./);
    expect(ok).toMatch(/On v0\.62\.0 a product or category address answers `200` even when nothing is there\. Its page streams \(its `loading\.tsx`, in `app\/\[locale\]\/product\/\[slug\]\/` and `app\/\[locale\]\/category\/\[slug\]\/`\), so its `200` is sent before the page has looked the slug up: the old shop's `\/product\/<slug>\/` whose slug was not kept, the same address under `\/produkt\/`, or a row pointing at a mistyped product or category ends on a `200` page that says nothing was found\./);
    expect(ok).toMatch(/`curl -sIL` prints only the headers, so on v0\.62\.0 read the page for those addresses: `curl -sL <url> \| grep -o '<title>\[\^<\]\*'` prints `<title>Product not found` \(`Produkt ikke fundet` on a Danish page\) or `<title>Category not found`, and the page carries `<meta name="robots" content="noindex"\/>`\. Check that it is the page you meant\./);
    // A 404 is not only "no row": a row may point at no page, and some rows never fire — the
    // seven Danish segments (LEGACY_SLUG_RE runs before the lookup), the matcher's dotted paths,
    // and under "never" /administration/ (lookup and gate both skip it; measured 404 row or not) —
    // on v0.63.0 only: from engine #693 (07278b9a, v0.64.0) the lookup reads /admin as a whole segment.
    // A row → /info/typo ends 404 (info has no loading.tsx); a row → a missing product ends 200 on
    // v0.62.0 and 404 from #671.
    // Falsifier R3 (NIT): a Danish-segment path's row never fires, but a row on its English twin
    // does, one hop later — "no row can answer it" read as if nothing could.
    const notFound = lineWith(woo, '**A `404`**');
    // From #671 a missing product or category, and a soft-deleted product (`deletedAt: null` in the
    // lookup), ends on a 404; on v0.62.0 it is the 200 above.
    expect(notFound).not.toMatch(/A missing product or category does not end here/);
    expect(notFound).toMatch(/no page at the last address\. From v0\.63\.0 that includes a product or category that does not exist, and a deleted product: the old shop's `\/product\/<slug>\/` whose slug was not kept, the same address under `\/produkt\/`, and a row pointing at a mistyped product or category end here, where v0\.62\.0 answers `200` \(above\)\./);
    expect(notFound).toMatch(/The address has no row and no page, its row points at a page that does not exist \(a row to a missing `\/info\/<slug>` ends here\), or no row for it fires: a path in one of the seven Danish segments \(a row for its English path does, one hop later\), or one of the paths that never reach your redirects \(above\)/);
    expect(notFound).not.toMatch(/no row can answer it/);
    expect(notFound).toMatch(/a path with a dot among them, which the proxy never sees, and on v0\.63\.0 under `"never"` a path such as `\/administration\/`/);
    expect(woo).not.toMatch(/A `404` at the end is an address with no row and no page yet, or one the proxy never sees/);
  });

  it('step 9 names both gates that end an address on the login page, with what each takes (falsifier R2 on app#412, MUST-FIX)', () => {
    // proxy.ts, engine 1f861db2. Admin gate: pathname === "/admin" || startsWith("/admin/") ||
    // LOCALE_ADMIN_RE (^/(en)/admin, no boundary). Account gate: isKontoRoute = pathname ===
    // "/account" || includes("/account/") || LOCALE_ACCOUNT_RE (^/(en)/account, no boundary), unless
    // isPublicAuthPage (includes "/account/login" or "/account/signup"). Both answer a request without
    // a session with a 307 to /account/login, and both sit AFTER the redirect lookup, which skips
    // only startsWith("/api") / ("/admin"). The matcher's .*\..* keeps dotted paths out of the proxy.
    // Since v0.63.0 (PASSWORD-RESET-GATE) isPublicAuthPage is PUBLIC_AUTH_PAGE_RE:
    // ^(/<locale>)?/account/(login|signup|forgot-password|reset-password)/?$ — four whole pages, so
    // "containing /account/login or /account/signup" was already stale on v0.63.0.
    // Engine #693 (PROXY-SEGMENT-BOUNDARIES, 07278b9a, v0.64.0): the gates become ADMIN_SEGMENT_RE and
    // ACCOUNT_SEGMENT_RE, ^(/<locale>)?/admin(/|$) and ^(/<locale>)?/account(/|$). The page states
    // what both releases gate: the segments unmarked (true on both), the extra prefixes "on v0.63.0".
    // Measured (real next dev, locales ["en"], no session, no row): "always", trailingSlash off:
    //   /account/edit-address/ → 308 → 307 /account/login → 307 /en/account/login → 200;
    //   /accounting/ → 308 → 307 /en/accounting → 307 /account/login → 307 /en/account/login → 200.
    // "always", on: /accounts/ → 307 /en/accounts/ → 307 /account/login → 307 /en/account/login/ → 200.
    // "never", on: /account/edit-address/ → 307 /account/login → 308 /account/login/ → 200.
    // /admin/foo.php → 404 directly (never reaches the gate).
    const login = lineWith(woo, '**A `200` on the login page**');
    expect(login).toMatch(/\(`\/account\/login`, with the language and final `\/` your URL options give it\): the address that answered with a `307` to `\/account\/login` was caught by a gate in `proxy\.ts` — or, for a path with a dot under an admin section such as `\/admin\/media\/<file>`, by the admin pages' own sign-in guard \(`app\/admin\/layout\.tsx` → `lib\/admin\.ts`\) — not answered by a row; either sends a visitor without a session to sign in\./);
    expect(login).toMatch(/A gate sees each request as the proxy gets it: with `trailingSlash` off, after Next's `308` has dropped the final `\/`, and under `"always"`, again after next-intl's `307` has added the language\./);
    expect(login).toMatch(/The \*\*admin gate\*\* takes `\/admin` and every path below `\/admin\/`, with or without a configured language in front \(`\/en\/admin\/…` in a new scaffold\); on v0\.63\.0 also every other path that begins with a configured language and then `\/admin`, so under `"always"` also `\/administration\/` with no row\./);
    expect(login).toMatch(/The \*\*account gate\*\* takes `\/account` and every path below `\/account\/`, with or without a configured language in front, except the four pages a signed-out visitor needs \(`\/account\/login`, `\/account\/signup`, `\/account\/forgot-password` and `\/account\/reset-password`, each spelled exactly, with or without the language and a final `\/`\)\./);
    expect(login).not.toMatch(/except one containing `\/account\/login` or `\/account\/signup`/);
    expect(login).toMatch(/So it takes, in either mode, WooCommerce's My Account endpoints where the old account page sat at `\/account\/`, such as `\/account\/edit-address\/` \(WooCommerce's default `\/my-account\/` is caught by neither gate\)\./);
    expect(login).toMatch(/On v0\.63\.0 it also takes every path with `\/account\/` anywhere in it \(`\/x\/account\/y`\) and every path that begins with a configured language and then `\/account`, so under `"always"` also `\/accounting\/` with no row\./);
    expect(login).toMatch(/From v0\.64\.0 both gates read whole path segments \(`proxy\.ts`\): `\/administration\/`, `\/admin-old\/`, `\/accounting\/` and `\/x\/account\/y` are storefront paths, answered by a page or by the `404`\./);
    expect(login).toMatch(/A path with a dot never reaches the proxy, so never one of its gates\./);
    // The lookup runs before both gates, so a row rescues an account-gate address; /admin and below
    // skip the lookup, and a Danish-segment row never fires (LEGACY_SLUG_RE answers first).
    expect(login).toMatch(/If the address matters, give it a row — the lookup runs before both gates — except for `\/admin` and everything below it, and the seven Danish segments, whose rows never fire \(above\): redirect those ahead of the proxy, or — for a Danish segment — give its English path a row, which answers one hop later\./);
    // The R5 wording named the admin gate as the only exception and said everything below /admin
    // reaches it — false for /account/… and for dotted paths.
    expect(woo).not.toMatch(/The exception is an address the admin gate catches/);
    expect(woo).not.toMatch(/everything below it reach the gate at once/);
  });

  it('step 9 keeps the short route and "never" chains with their conditions, and the right cause for the slash forms (falsifier R2 on app#412, NIT)', () => {
    // WooCommerce's product address is also an engine route (app/[locale]/product/[slug]).
    // Measured on demo.cartwright.app 2026-10-24 (trailingSlash off, localePrefix "always"):
    // /product/ethiopia-yirgacheffe/ → 308 /product/ethiopia-yirgacheffe → 307 /en/product/… → 200,
    // and the same path without the slash → 307 → 200; with trailingSlash on both take the 307 alone.
    const hops = lineWith(woo, '**The hops before it.**');
    expect(hops).toMatch(/An old address that is already a route and has no row of its own, such as the old shop's `\/product\/<slug>\/`, takes the same hops without the `301`\./);
    // Under "never" with trailingSlash on, a route asked for without the slash takes the proxy's own
    // 308 first (trailingSlashRedirect, lib/urls.ts; proxy.ts URL2): /product/blue-chair → 308 → 200.
    expect(hops).toMatch(/On a one-language shop with `localePrefix: "never"` there is no language hop: a redirected address is `301` then `200`, and a route answers `200` without a `301` — there, with `trailingSlash` on, a route asked for without the `\/` takes the proxy's `308` to the slash form first\./);
    // Both slash forms answer the 301 first because matchRedirect reads /x and /x/ as one key
    // (withoutTrailingSlash) and the lookup runs before next-intl and URL2 — not because the
    // destination carries the slash (withSlash leaves an absolute or dotted destination alone).
    expect(hops).toMatch(/With `trailingSlash` on, a redirected address answers its `301` first in either form: the lookup reads `\/x` and `\/x\/` as one address \(`lib\/redirects\/match\.ts`\) and runs before the proxy adds a slash\./);
    expect(woo).not.toMatch(/since the destination carries the slash/);
  });

  it('ties the second 308 after a next.config.ts query rule to localePrefix "never" (falsifier R4, NIT)', () => {
    // Under "always" next-intl's 307 adds the slash itself (proxy.ts URL2 comment); only under
    // "never" does the proxy's trailingSlashRedirect answer a slashless destination with a 308.
    const para = lineWith(woo, 'Each answers with a `308`');
    expect(para).toMatch(/under `localePrefix: "never"` a destination without it takes a second `308` to the slash form; under the default `"always"` next-intl's `307` adds the slash either way/);
    expect(para).not.toMatch(/or the proxy adds a second `308`/);
  });

  it('keeps the legacy Danish segments to the configured languages, and the scaffold examples on /en/', () => {
    // proxy.ts LEGACY_SLUG_RE is built from LOCALE_ALTERNATION (brand.locales), so /da/produkt/x on
    // an en-only scaffold is not a legacy match (measured: 307 /en/da/produkt/x).
    expect(lineWith(woo, '**Seven Danish segments answer first.**')).toMatch(/with or without a configured language in front/);
    expect(read('content/docs/features/auth-magiclink.mdx')).toContain('(for example `/en/account/login`)');
    expect(read('content/docs/recipes/new-industry-template.mdx')).toContain('`/en/category/sunglasses` (your locale and slug)');
  });

  it('pins the MobilePay box to Stripe\'s published values and categories.list to its own scope', () => {
    // docs.stripe.com/payments/mobilepay: customers in DK/FI, DKK/EUR/NOK/SEK, 35 DKK a month for
    // a Danish business. lib/tools/categories.ts: categories.list scope "categories:read".
    const live = read('content/docs/deployment/go-live.mdx');
    expect(lineWith(live, '**Who sees it:**')).toMatch(/customers in Denmark and Finland, on an order charged in DKK, EUR, NOK or SEK\./);
    expect(lineWith(live, '**What it costs:**')).toMatch(/a fixed 35 DKK a month for a business registered in Denmark\./);
    const mcp = read('content/docs/api/mcp-tools.mdx');
    expect(mcp).toContain('| `categories.list` | `categories:read` |');
    expect(mcp).toContain('`categories.list` requires `categories:read` (`lib/tools/categories.ts`)');
  });

  it('scopes the query-string limit to the redirect table and gives the owner the next.config.ts `has` query rule', () => {
    // Only the table is path-only (falsifier R3, MUST-FIX): matchRedirect looks a row up by the
    // pathname, so a `/?p=123` row is planned valid and never fires, and the source `/` is refused
    // (redirectInputError). A redirects() rule in next.config.ts can match the query — Next 16.4.2
    // redirects.md, "Header, Cookie, and Query Matching" — and runs before proxy.ts (proxy.md,
    // "Execution order"). Measured 2026-10-24 on a Next 16.4.2 app whose proxy redirects `/`:
    // /?p=123 → 308 /product/blue-chair?p=123, /?p=124 → the proxy's 307.
    expect(woo).not.toMatch(/cannot be redirected/);
    const bullet = lineWith(woo, '**The redirect table matches paths only.**');
    expect(bullet).toMatch(/`\/admin\/redirects` cannot redirect a query-string address/);
    expect(bullet).toMatch(/dry run counts it valid[^\n]*never fires/);
    expect(woo).toContain('has: [{ type: "query", key: "p", value: "123" }]');
    expect(lineWith(woo, '**Write the redirect CSV**')).toMatch(/`\/\?p=123`[^\n]*`type: "query"`/);
  });

  it('names /en/ as a scaffold\'s language and keeps orders and customers at "do not move"', () => {
    // apps/cli/src/scaffold.ts patchBrandConfigForEnglishFirst: locales ["en"], defaultLocale "en".
    // Only the engine repo itself ships "da" first.
    expect(woo).not.toMatch(/`\/da\/(product\/<slug>\/|…)` as shipped/);
    expect(lineWith(woo, '**The hops before it.**')).toMatch(/`defaultLocale`[^\n]*`\/en\/…` in a shop from `npx create-cartwright`/);
    const map = read('content/docs/features/customer-storefront.mdx');
    expect(lineWith(map, 'The customer storefront covers')).toMatch(/`\/en\/product\/<slug>` in a shop from `npx create-cartwright`/);
    // Engine CHANGELOG v0.59.0 adds externalId/source to orders and customers for a later import.
    expect(woo).not.toMatch(/Orders and customers never move/);
    expect(lineWith(woo, '**Orders and customers do not move:**')).toMatch(/v0\.59\.0[^\n]*the import that would fill them is not built/);
  });

  it('does not say the admin redirect preview lists every row (it shows counts and errors)', () => {
    // app/admin/redirects/RedirectsManager.tsx renders the summary and ErrorLines only;
    // the per-row plan is the redirects.import tool's dryRun output.
    expect(woo).not.toMatch(/dry run shows every row/);
    expect(lineWith(woo, '**Admin-managed redirects**')).toMatch(/does not list the valid rows[^\n]*`dryRun: true` returns[^\n]*every row/);
  });

  it('describes the cart and checkout the storefront actually renders', () => {
    // app/[locale]/cart/page.tsx: line items + one shipping line (priceCart), no discount field or calculator;
    // components/CheckoutForm.tsx: delivery details + discount code. Engine SHIP0-b part 2a (v0.68.0,
    // app/[locale]/checkout/page.tsx deliveryOptions ← cartShippingOptions): with shippingZones on the
    // customer chooses among the zone's rates; with it off, or no zone, there is nothing to choose.
    const map = read('content/docs/features/customer-storefront.mdx');
    const cart = lineWith(map, '**`/[locale]/cart`**');
    const checkout = lineWith(map, '**`/[locale]/checkout`**');
    expect(cart).not.toMatch(/shipping calculator|discount[- ]code (field|input)/i);
    expect(cart).toMatch(/takes no discount code/);
    expect(cart).toMatch(/with `shippingZones` on, the rate of the zone for the shop's country/);
    expect(checkout).toMatch(/optional discount code/);
    expect(checkout).not.toMatch(/no delivery-method choice/);
    expect(checkout).toMatch(/With `shippingZones` on, a delivery step lets the customer choose among the zone's rates/);
    expect(checkout).toMatch(/with the flag off or no zone for the shop's country there is no choice, and every order pays the flat rate/);
    // Falsifier R5 (Gemini NIT3): CheckoutForm.tsx renders StripePaymentPanel (:147), and
    // StripePaymentPanel.tsx renders <PaymentElement /> (:150) — one name for the file, on both pages.
    // customer-storefront names the file earlier on the line, so "the form" is enough there; go-live
    // names it nowhere else, so its sentence has to carry CheckoutForm.tsx (falsifier R1 on app#412, NIT).
    expect(checkout).toMatch(/in the checkout form \(`components\/CheckoutForm\.tsx`\)/);
    expect(checkout).toMatch(/Payment Element, which the form renders through `components\/StripePaymentPanel\.tsx`/);
    const live = lineWith(read('content/docs/deployment/go-live.mdx'), 'automatic_payment_methods');
    expect(live).toMatch(/Payment Element, which the checkout form \(`components\/CheckoutForm\.tsx`\) renders through `components\/StripePaymentPanel\.tsx`/);
    // AIStylistPanel.tsx:496 renders StripePaymentPanel for an order the assistant places (createOrder →
    // createPaymentIntent, the same automatic_payment_methods as the checkout).
    expect(live).toMatch(/\(so does the AI assistant's panel, `components\/AIStylistPanel\.tsx`, for an order it places with `aiStylist` on and an AI provider configured\)/);
    // Falsifier R3 on app#412 (NIT): up to v0.62.0 app/api/commerce/agent-checkout/route.ts:57
    // created its PaymentIntent with payment_method_types: ["card"], not automatic_payment_methods.
    // Engine v0.63.0 (CW-2026-010, B84) retired the route: every verb answered 410 Gone before it
    // read the product or contacted Stripe, so "is card-only" may not come back in the present tense.
    // Engine v0.64.0 (#698, b3e544b9) deletes the file: the path falls to app/api/[...unknown]/route.ts,
    // a 404 problem+json with code "endpoint_not_found" (CHANGELOG v0.64.0, Removed), so 410 is history.
    expect(live).toMatch(/; the old agent checkout \(`app\/api\/commerce\/agent-checkout\/route\.ts`\) was card-only; v0\.63\.0 made it take no payment at all and answer `410 Gone` \(CW-2026-010\), and v0\.64\.0 removes it, so the path answers `404` with `code: "endpoint_not_found"`\. No code change and no Cartwright flag is needed\./);
    expect(live).not.toMatch(/agent-checkout\/route\.ts`\) is card-only/);
    // The whole page, not the one line above (falsifier on app #428, NIT): a present-tense 410
    // sentence anywhere on go-live.mdx is as false as one on the automatic_payment_methods line.
    // Any subject, not just "it" (reviewer NIT, R1): the history above uses the infinitive
    // "answer `410 Gone`", so only a present-tense "answers `410 Gone`" trips this.
    expect(read('content/docs/deployment/go-live.mdx')).not.toMatch(/answers\s+`410 Gone`/);
  });

  it('dates v0.65.0\'s woo_plan counts, its wp/v2 redirect and the /administration chrome, beside v0.64.0 (engine #699, #700)', () => {
    // Engine origin/main f78f8859 (after v0.64.0, 8b134686); both commits shipped in v0.65.0 (83700436):
    // #699 W21-SAFE-INT (82b97c5a) — lib/woo/client.ts:63-67 headerInt: a count that is not
    // Number.isSafeInteger reads as null (unknown), as an absent header does; :130 wpProducts, :141-142:
    // only a 400-499 other than 429 skips the status/Yoast extras, any other failure (a 3xx under
    // redirect: "manual" is a WooHttpError with that status and the URL) ends the read and aborts
    // its siblings. v0.64.0 returned Number(value) rounded, and treated every status < 500 but 429
    // (a 301 too) as "skip the extras".
    // #700 CLIENT-ADMIN-PREFIX (f4740616) — lib/path-segments.ts:19-21 isAdminPath is /admin or
    // /admin/…; components/WelcomeGuide.tsx:95, components/AIStylistButton.tsx:20 and
    // components/voice/VoiceShopButton.tsx:37 call it. v0.64.0 had pathname?.startsWith("/admin")
    // in all three, so under localePrefix "never" a storefront /administration hid them; under
    // "always" usePathname() is /en/administration, never affected.
    const importer = lineWith(woo, IMPORTER);
    expect(importer).toMatch(/From v0\.65\.0 an `X-WP-Total` or `X-WP-TotalPages` count past 2\^53 reads as unknown, as a missing one does, and a redirect on the shop's `wp\/v2` product route ends the read with the redirect's status and address \(`lib\/woo\/client\.ts`\); on v0\.64\.0 such a count is rounded, which leaves a saved plan that neither the tool nor `\/admin\/migration` can read, and the redirect only flags the plan as missing the status and Yoast fields\. A 401, 403 or 404 on that route leaves those fields out on both\./);
    const login = lineWith(woo, '**A `200` on the login page**');
    expect(login).toMatch(/On v0\.64\.0, under `"never"`, such a page — `\/administration\/` — still renders without the first-run welcome guide, the AI assistant button and the voice-shopping button \(each where its flag is on\), which hide themselves on any address that begins with `\/admin`; from v0\.65\.0 they read `\/admin` as a whole segment too \(`lib\/path-segments\.ts`\), so the page keeps them\. Under `"always"` its address carries the language \(`\/en\/administration\/`\), and it keeps them on both\./);
    // The header defines the marker as a released one (see the header assertion below).
    expect(woo).toMatch(/A line marked "from v0\.65\.0" is new in v0\.65\.0, and "on v0\.64\.0" beside it says what the release before it does instead\./);
  });

  it('names migration.woo_plan as v0.64.0\'s dry run, never as a shipped importer (engine #694, W21-live-7-a)', () => {
    // Engine #694 (merged as b9d1eb80, shipped in v0.64.0), lib/tools/migration-woo.ts: scope
    // settings:read, no confirm, openMigrationGate() (migrationDashboard) first; registered through
    // lib/tools/packs/commerce.ts, so a profile without the webshop module has no such tool. It reads
    // project.sourceUrl's origin root over GET only, plans with no `owned` projection (every row
    // create / conflict / orphan / blocked until W21-live-2), writes only settings.wooPlan on the
    // MigrationProject, and app/admin/migration/page.tsx renders it in the
    // "WooCommerce import plan (dry run)" card (WOO_PLAN_LIST_CAP = 20). v0.63.0 has none of it.
    const importer = lineWith(woo, IMPORTER);
    expect(importer).toMatch(/on v0\.63\.0 nothing calls it\. From v0\.64\.0 the `migration\.woo_plan` tool does/);
    expect(importer).toMatch(/a dry run, behind the runtime flag `migrationDashboard`, scope `settings:read`, and one of the commerce tools a scaffold without the webshop module leaves out/);
    // Engine v0.65.0 (W21-STOREPATH): lib/woo/client.ts reads <origin><path>/wp-json/, and the tool's
    // description says so; v0.64.0's said a subdirectory install "is not supported yet". The page said
    // "is not yet supported" with no release until 2026-11-29, false on every release it described.
    expect(importer).toMatch(/On v0\.64\.0 it reads the shop at the root of that address only, so a WordPress installed in a subdirectory, such as `https:\/\/example\.com\/shop\/`, is not supported there; from v0\.65\.0 it reads it at the address's path too \(`https:\/\/example\.com\/shop\/wp-json\/`\)\./);
    expect(importer).not.toMatch(/is not yet supported/);
    // v0.66.0 to v0.69.0 lib/tools/migration-woo.ts: "every simple product is blocked", and the first 50
    // rows are "conflict, orphan and blocked, then skip; a row to create or left unchanged is only counted".
    expect(importer).toMatch(/or when it differs from this shop's own setting — every simple product is blocked/);
    expect(importer).toMatch(/the first 50 rows that need a look; a row to create, or from v0\.66\.0 one left unchanged, is only counted/);
    expect(importer).toMatch(/writes nothing to the catalogue/);
    // decide() (v0.66.0, lib/woo/decide.ts): unchanged / conflict noBaseline / skip unsupportedType or
    // deletedHere; update stays 0 while no baseline exists. v0.65.1's description: create, conflict,
    // orphan or blocked only. From v0.69.0 --apply records a baseline, and decide.ts:202-205/:224 makes a
    // source-only change an update and a change on both sides a conflict (bothChanged).
    expect(importer).toMatch(/So up to v0\.68\.0 no release wrote an imported row, and the verdicts said so: from v0\.66\.0 update stayed 0, a row already here from an earlier import was unchanged when it matched the source and a conflict when it differed, since nothing said which side changed, and a product that is not simple, or one deleted here, is a skip; on v0\.65\.1 every row plans as a create, a conflict, an orphan or blocked/);
    expect(importer).toMatch(/From v0\.69\.0 a row an earlier `--apply` wrote has a baseline, so the plan updates it when only the shop changed and names a conflict when both sides did \(`lib\/woo\/decide\.ts`\)\./);
    // Engine v0.69.0 lib/woo/apply.ts:101 creates a product with images: "[]"; decide() skips unsupportedType.
    expect(importer).toMatch(/Images and variants are not imported from v0\.69\.0 either: `--apply` writes a product without its images, and a product that is not simple is a skip\./);
    expect(importer).not.toMatch(/`main`/);
    expect(importer).not.toMatch(/The run that writes, images, variants and stock are not built/);
    expect(importer).not.toMatch(/nothing calls it yet/);
    const board = lineWith(woo, '**A migration board that runs every check.**');
    expect(board).toMatch(/From v0\.64\.0 the board also shows the last WooCommerce import plan \(`migration\.woo_plan`, a dry run\) in its own card/);
    // The header defines the markers the lines above use. Since v0.65.0 shipped (and v0.65.1, a
    // dependency patch, after it), nothing on the page is an unreleased "from the release after" line.
    // Since 2026-12-13 the page describes v0.69.0, create-cartwright 2.9.22's DEFAULT_REF (apps/cli/src/refs.ts),
    // and no line names the engine's `main` branch: everything it named shipped in v0.69.0.
    expect(woo).toMatch(/The page describes engine v0\.69\.0, the release `npx create-cartwright@latest` scaffolds\. A line marked "from v0\.69\.0" is new in v0\.69\.0, and "on v0\.68\.0" or "up to v0\.68\.0" beside it says what the releases before it do instead\. A line marked "from v0\.66\.0" or "since v0\.66\.0" is new in v0\.66\.0, and "on v0\.65\.1" beside it says what the release before it does instead\. A line marked "from v0\.65\.0" is new in v0\.65\.0, and "on v0\.64\.0" beside it says what the release before it does instead\. A line marked "from v0\.64\.0" is new in v0\.64\.0, and "on v0\.63\.0" says what v0\.63\.0 does instead\. A line marked "from v0\.63\.0" is new in v0\.63\.0, and "on v0\.62\.0" says what v0\.62\.0 does instead\./);
    expect(woo).not.toMatch(/release\s+after\s+v0\.6\d\.\d/);
    expect(woo).not.toMatch(/not yet in a tagged release/);
    expect(woo).not.toMatch(/engine's `main` branch|on `main`|`main` either/);
  });
});

describe('the WooCommerce status page says what pnpm woo:import --apply writes in v0.69.0, and what it does not', () => {
  // Engine v0.69.0: scripts/woo-import.ts (flags, --source-prices-include-vat), lib/woo/run-import.ts:100
  // assertApplyKeyed (products in scope need WOO_AUTH_USER + WOO_AUTH_PASS; --scope categories does not),
  // lib/woo/map-catalog.ts mapProduct (price, sku, description, answerSummary, attributes, permalink; no
  // compare-at, weight or Yoast), lib/woo/decide.ts (simple products only; stock policy tracked /
  // backorder / untracked / unavailable on create; status from catalog visibility, never by an update),
  // lib/woo/apply.ts:101 (images: "[]"). lib/woo/media-plan.ts (planWooMedia) and media-store.ts
  // (storeWooMedia, #854) exist at the tag and nothing calls them; client.ts reads wpMedia (#855).
  const woo = read('content/docs/migrate/woocommerce.mdx');
  const section = woo.slice(woo.indexOf('### The importer: `pnpm woo:import`'), woo.indexOf('### Products: the product CSV import'));

  it('has its own section, before the product CSV import', () => {
    expect(section.length).toBeGreaterThan(500);
  });

  it('names what --apply writes, at Woo\'s price and stock, behind the read key', () => {
    expect(section).toMatch(/From v0\.69\.0, `pnpm woo:import --apply` writes what is in scope, the categories first and then the products/);
    expect(section).toMatch(/\*\*Categories\*\*, with their name, slug, description, parent and permalink/);
    expect(section).toMatch(/at WooCommerce's price, with their SKU/);
    expect(section).toMatch(/WooCommerce's exact stock count and one of four stock policies[^\n]*`tracked`, `backorder`, `untracked` or `unavailable`/);
    expect(section).toMatch(/catalog visibility is `hidden`, `catalog` or `search` arrives as a draft/);
    expect(section).toMatch(/until you pass `--source-prices-include-vat yes` or `no`[^\n]*every simple product is blocked/);
    expect(section).toMatch(/`WOO_AUTH_USER` and `WOO_AUTH_PASS`[^\n]*stops before it reads anything without it; `--apply --scope categories` needs none/);
  });

  it('says images are planned and storable in the engine but copied by no run, and names the rest it leaves out', () => {
    expect(section).toMatch(/\*\*Images\.\*\* `--apply` creates a product without images\./);
    expect(section).toMatch(/but no run calls either yet/);
    expect(section).toMatch(/\*\*Variable and grouped products\*\*, which every run skips/);
    expect(section).toMatch(/\*\*A sale's before-price, weights, and Yoast SEO titles and descriptions\.\*\*/);
    // No sentence may say the import copies, stores or carries images in v0.69.0.
    expect(woo).not.toMatch(/(?:import|--apply)[^.\n]*(?:copies|copied|carries|brings)[^.\n]*images/i);
  });
});

describe('the WooCommerce import script is named for what it is (engine scripts/woo-import.ts)', () => {
  // Engine `pnpm woo:import` (package.json; scripts/woo-import.ts, lib/woo/run-import.ts, lib/woo/apply.ts):
  // the preview, which writes nothing, shipped in v0.66.0 (#752, W21-live-2a-2b); `--apply` writes the
  // categories (#797) and then the simple products (#812, #825, #830), shipped in v0.69.0 (engine
  // CHANGELOG "## v0.69.0", tag 1e695dc0), with `images: "[]"` (lib/woo/apply.ts:101): no run calls
  // lib/woo/media-store.ts at the tag. It is an owner-run terminal script with no admin screen
  // (the site profile prunes it: scaffold/manifest.json sitePrunedScripts). Until 2026-11-29 these two
  // pages said a WooCommerce importer was simply "not in the box".
  const PAGES = ['content/docs/why-cartwright.mdx', 'content/docs/in-the-box.mdx', 'content/docs/migrate/woocommerce.mdx'];

  it.each(PAGES)('%s names `pnpm woo:import`, its preview as writing nothing and its --apply as v0.69.0, without images', (rel) => {
    const src = read(rel);
    expect(src).not.toMatch(/dedicated WooCommerce importer/);
    const at = src.indexOf('`pnpm woo:import`');
    expect(at, `${rel} names the script`).toBeGreaterThan(-1);
    const near = src.slice(Math.max(0, at - 300), at + 500);
    expect(near).toMatch(/no WooCommerce importer in the admin|not(?:\*\*)? in the box yet is a WooCommerce importer in the admin/);
    expect(near).toMatch(/owner-run terminal script/);
    expect(near).toMatch(/since engine v0\.66\.0/i);
    expect(near).toMatch(/writes nothing/);
    expect(near).toMatch(/from v0\.69\.0 its `--apply` writes the categories and the simple products, without their images/);
    expect(src).not.toMatch(/is on the engine's `main` branch but not in a release yet/);
  });

  it('the WooCommerce status page no longer says the engine has no importer (false since v0.66.0)', () => {
    // Until 2026-11-29 its first line said "there is no WooCommerce importer in the engine" while
    // v0.68.0 (create-cartwright 2.9.21's DEFAULT_REF) ships scripts/woo-import.ts and `woo:import` in package.json.
    const woo = read('content/docs/migrate/woocommerce.mdx');
    expect(woo).not.toMatch(/no WooCommerce importer in the engine/);
    expect(woo).not.toMatch(/Nothing in the engine sets a parent yet|Nothing in the engine writes those rows yet/);
    // Engine v0.69.0 lib/woo/apply.ts writes each row's permalink (READBACK); map-catalog.ts storedPermalink
    // leaves a plain permalink unset (permalinkUnset); v0.68.0's run-import.ts refuses --apply.
    expect(woo.split('\n').find((l) => l.startsWith('From v0.69.0 `pnpm woo:import --apply` writes the permalink'))).toMatch(/writes the permalink of each category and product it imports \(`lib\/woo\/apply\.ts`\)[^\n]*up to v0\.68\.0 no release writes a permalink at all\./);
  });

  it('every release qualifier on the WooCommerce status page is pinned word for word (v0.69.0 writes the first imported rows)', () => {
    // Each sentence below names what no release does yet, or dates what one does. A rewrite that drops
    // its qualifier ("v0.68.0 writes those rows") must turn this red. Engine facts at v0.68.0:
    // lib/woo/run-import.ts:75 throws "--apply is not in this version"; scripts/woo-import.ts takes
    // --json/--scope/--only and WOO_AUTH_USER/WOO_AUTH_PASS, and scaffold/manifest.json prunes it from
    // the site profile; lib/woo/apply.ts does not exist at the tag. lib/tools/migration.ts makes
    // dns.mail's status the worse of its DNS reading and the migration.attest sign-off. On engine v0.69.0
    // lib/woo/apply.ts writes permalink, parentId and extraCategories (the ProductCategory rows), and
    // nothing else writes parentId or a ProductCategory row (lib/tools/categories.ts, app/admin/kategorier,
    // lib/products-csv.ts, lib/sitepack carry neither).
    const woo = read('content/docs/migrate/woocommerce.mdx');
    const QUALIFIED = [
      '**there is no WooCommerce importer in the admin; the importer is a terminal script.**',
      'Around it a release has building blocks',
      "nothing here reads the old site; from v0.69.0 `pnpm woo:import --apply` carries the addresses of its categories and simple products across (permalinks, below), and a page's or a post's address is not yet imported:",
      'No admin field or tool writes the column, and the product CSV import carries none, so a product or category that arrives any other way still needs a redirect for its old address; up to v0.68.0 no release writes a permalink at all.',
      "From v0.69.0 `pnpm woo:import --apply` sets each imported category's parent, so WooCommerce's tree arrives with the import. Nothing else sets one:",
      "From v0.69.0 `pnpm woo:import --apply` writes those rows for the simple products it imports, one per extra category; nothing else does, and up to v0.68.0 no release writes them.",
      'it writes nothing to the catalogue; the run that writes is `pnpm woo:import --apply`, from v0.69.0, for categories and simple products (above).',
      'Since v0.66.0, `pnpm woo:import` on its own is a preview: it prints the counts per verdict and the first 50 rows (`--json` for all of them; `--scope categories`, `products` or `all`, and `--only category:<Woo id>,product:<Woo id>`, narrow it) and writes nothing.',
      'on v0.68.0 its `--apply` answers that it is not in this version (`lib/woo/run-import.ts`).',
      'So up to v0.68.0 no release wrote an imported row, and the verdicts said so:',
      // v0.68.0 lib/products-csv.ts reads its own columns (slug, name, categorySlug), not a WooCommerce export's.
      'Nothing in the engine reads a WooCommerce export file as it is.',
      "Of the other released paths above, only the Sheets sync writes a SKU, and none carries variants, weights, category parents or SEO titles; the sitepack restore that does carry variants, weights and SKUs reads only a Cartwright site's own export (`lib/sitepack/spec.ts`).",
      'The checks a machine cannot settle are signed off with `migration.attest`, and `dns.mail` needs that sign-off beside its DNS reading.',
      '`permalinks` matters only once something stores a permalink, which from v0.69.0 `pnpm woo:import --apply` does — on v0.62.0 leave it off)',
    ];
    for (const sentence of QUALIFIED) expect(woo, sentence.slice(0, 60)).toContain(sentence);
  });

  it('the status page lists the board checks that run on v0.69.0, dated, and none it does not have (lib/migration/runner.ts)', () => {
    // v0.68.0: catalog.ts has 42 checks, 14 required. RUNNABLE_CHECKS (runner.ts) = url.parity, url.content,
    // seo.head, seo.product-jsonld, data.counts, redirect.imported, redirect.active, redirect.legacy-shadow;
    // lib/tools/migration.ts adds DNS_CHECKS (dns.web, dns.ttl) and dns.mail. v0.63.0/v0.64.0 ran url.parity
    // alone, v0.65.0 added url.content, seo.head, data.counts and the two DNS checks, v0.66.0 the rest.
    // v0.69.0: catalog.ts has 43 checks (adds redirect.permalink-collision, required: false), 14 required;
    // RUNNABLE_CHECKS adds data.prices and data.stock (#804, #810), REDIRECT_CHECKS redirect.permalink-collision
    // (#833): 14 runnable with the three DNS checks.
    const woo = read('content/docs/migrate/woocommerce.mdx');
    const board = woo.split('\n').find((l) => l.includes('**A migration board that runs every check.**')) ?? '';
    expect(board).toMatch(/lists 43 checks \(42 up to v0\.68\.0\) a move has to pass before the DNS switch, marks the 14 required ones/);
    expect(board).not.toMatch(/One runs today/);
    expect(board).toMatch(/On v0\.63\.0 and v0\.64\.0 one of them runs: `url\.parity`/);
    expect(board).toMatch(/From v0\.65\.0 the tool also runs `url\.content`, `seo\.head`, `data\.counts` \(on a webshop\), `dns\.web` and `dns\.ttl`, and from v0\.66\.0 `seo\.product-jsonld`, `redirect\.imported`, `redirect\.active`, `redirect\.legacy-shadow` and `dns\.mail`: eleven of the 42 on v0\.68\.0/);
    expect(board).toMatch(/eleven of the 42 on v0\.68\.0\. From v0\.69\.0 it also runs `data\.prices` [^\n]*`data\.stock` [^\n]*and `redirect\.permalink-collision`, a check v0\.69\.0 adds and does not require: fourteen of the 43/);
    expect(board).not.toMatch(/`main` branch/);
  });
});
