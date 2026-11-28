import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Shipping zones are charged when their flag is on, the flat rate is the
 * fallback — and every page here says so.
 *
 * History. Engine SHIP0-a (engine #619) stored zones and rates in
 * /admin/shipping without charging them, and from 2026-10-10 this test held
 * every zone mention to "not charged". Engine SHIP0-b (v0.68.0: part 1 charges
 * zones, part 2a adds checkout's delivery step) routes order creation, the
 * cart and checkout pages and every agent quote through
 * lib/shipping/price-cart.ts → resolveShipping: with `shippingZones` on, the
 * zone for the shop's country prices shipping; with it off, or no such zone,
 * the order pays the flat rate (lib/feature-flags/manifest.ts, the
 * shippingZones entry). Until 2026-11-29 in-the-box, why-cartwright, the
 * storefront route map and the ACP page still said checkout ignored zones or
 * that shipping simply "is the flat rate".
 *
 * The rule walks every surface instead of naming files, so a new page that
 * repeats the old limit, or states a flat rate as the whole truth, goes red
 * without anyone remembering this list. Pickup points (engine #783) are not
 * charged on engine main, so no zone mention may describe pickup rates until
 * they are. The changelog is history and keeps what each release said.
 */
const ROOT = join(__dirname, '..');
const DIRS = ['app', 'components', 'content', 'lib'];
const SKIP_DIRS = new Set(['node_modules', '.next', '.source', 'changelog']);
const FILE = /\.(?:ts|tsx|md|mdx)$/;

function surfaces(): string[] {
  const found: string[] = [];
  const walk = (rel: string) => {
    for (const entry of readdirSync(join(ROOT, rel), { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (FILE.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) found.push(child);
    }
  };
  for (const dir of DIRS) walk(dir);
  return found;
}

const MENTION = /shipping[- ]zones?|shippingZones|zone\/weight|zone- and weight|zone-based|\/admin\/shipping/gi;
/** The SHIP0-a limit, now false: checkout charges zones when the flag is on. */
const RETIRED_LIMIT = /not charged|(?:does not|doesn't|do not|don't) (?:use|charge) (?:them|zones)|flat rate for now|no delivery-method choice/i;
/** Every zone mention names what an order pays without one. */
const FALLBACK = /flat rate/i;
/** A sentence that gives the flat rate as what shipping IS, or what checkout charges. */
const FLAT_CLAIM = /\b(?:is|charges|pays) (?:a |the |the shop's |the cart's )?flat(?:[- ]rate\b| shipping)/gi;

describe('shipping-zone claims stay honest', () => {
  const files = surfaces();

  it('walks the docs and the marketing pages, and the pages that explain shipping still mention zones', () => {
    expect(files).toContain('content/docs/in-the-box.mdx');
    expect(files).toContain('lib/comparisons.ts');
    expect(files.some((f) => f.startsWith('app/changelog/'))).toBe(false);
    for (const rel of ['content/docs/in-the-box.mdx', 'content/docs/why-cartwright.mdx', 'content/docs/features/customer-storefront.mdx']) {
      expect([...readFileSync(join(ROOT, rel), 'utf8').matchAll(MENTION)].length, rel).toBeGreaterThan(0);
    }
  });

  it('never says checkout ignores zones, and names the flat-rate fallback beside every zone mention', () => {
    const offenders: string[] = [];
    for (const rel of files) {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      for (const m of src.matchAll(MENTION)) {
        const window = src.slice(Math.max(0, m.index! - 300), m.index! + 300);
        const at = `${rel} @${m.index}: "${src.slice(m.index!, m.index! + 60)}"`;
        if (RETIRED_LIMIT.test(window)) offenders.push(`${at} — says checkout does not charge zones`);
        if (!FALLBACK.test(window)) offenders.push(`${at} — names no flat-rate fallback`);
        if (/pick-?up/i.test(window)) offenders.push(`${at} — describes pickup rates, which engine main does not charge`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('never gives the flat rate as the whole truth: every such sentence names `shippingZones`', () => {
    const offenders: string[] = [];
    for (const rel of files) {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      for (const m of src.matchAll(FLAT_CLAIM)) {
        const window = src.slice(Math.max(0, m.index! - 400), m.index! + 400);
        if (!/shippingZones/.test(window)) offenders.push(`${rel} @${m.index}: "${src.slice(m.index!, m.index! + 60)}"`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
