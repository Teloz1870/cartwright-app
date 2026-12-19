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
 * charged on engine main, so no shipping paragraph may describe pickup rates
 * until they are. The changelog is history and keeps what each release said.
 *
 * Every check reads the paragraph, list item or heading the match sits in,
 * not a window of characters around it. A window crossed those boundaries, so
 * a heading or the next bullet could supply what the sentence itself left out
 * (app#471: in-the-box kept "or a flat rate" in its heading after its fallback
 * sentence was dropped, and a cart bullet could say shipping "is the flat
 * rate" because the checkout bullet below it named `shippingZones`). In code
 * files, where a blank-line block can be a whole array, the old window still
 * clamps the block.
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
const RETIRED_LIMIT = /not charged|(?:does not|doesn't|do not|don't) (?:use|charge) (?:them|zones)|flat rate for now|no delivery-method choice/gi;
/** Every zone mention names what an order pays without one. */
const FALLBACK = /flat rate/i;
/** A sentence that gives the flat rate as what shipping IS, or what checkout charges. */
const FLAT_CLAIM = /\b(?:is|charges|pays) (?:a |the |the shop's |the cart's )?flat(?:[- ]rate\b| shipping)/gi;
/**
 * Flat-rate shipping listed as a capability ("VAT, flat-rate shipping, GDPR"),
 * or named bare ("the shop's flat shipping rate"). Until 2026-12-19 the
 * comparison pages listed it that way six times, and the AI-sale walkthrough
 * priced its ACP session with "the shop's flat shipping rate", as if a flat
 * rate were all the engine could charge.
 */
const FLAT_LISTED = /flat[- ](?:rate[- ])?shipping/i;
/**
 * The flat rate named as THE default shipping cost. Until 2026-12-19 the
 * brand.config schema page documented `shippingDefaultDkk` as "default
 * shipping cost", as if it were what every order pays; it is what an order
 * pays with `shippingZones` off or no zone for the shop's country.
 */
const DEFAULT_SHIPPING = /\b(?:default|standard|base|fixed) (?:shipping|delivery)\b/i;
/** A paragraph about shipping at all: no such paragraph may describe pickup rates. */
const SHIPPING_TOPIC = new RegExp(`${MENTION.source}|shipping|delivery|flat rate`, 'i');

/** Blank lines, or a line break before a list item or a heading, end a block. */
const BOUNDARY = /\n(?:[ \t]*\n)+|\n(?=[ \t]*(?:[-*+]|\d+\.)[ \t]|#{1,6}[ \t])/g;
const PROSE = /\.mdx?$/;

type Block = { start: number; text: string };

/** The paragraphs, list items and headings of a file, with their offsets. */
function blocks(src: string): Block[] {
  const out: Block[] = [];
  let start = 0;
  for (const b of src.matchAll(BOUNDARY)) {
    out.push({ start, text: src.slice(start, b.index) });
    start = b.index! + b[0].length;
  }
  out.push({ start, text: src.slice(start) });
  return out;
}

/** Each match of `re`, with the text its check reads: the block (in code, clamped to ±radius). */
function scoped(rel: string, src: string, re: RegExp, radius: number) {
  const found: { at: string; scope: string }[] = [];
  for (const block of blocks(src)) {
    for (const m of block.text.matchAll(re)) {
      const i = m.index!;
      const scope = PROSE.test(rel) ? block.text : block.text.slice(Math.max(0, i - radius), i + radius);
      found.push({ at: `${rel} @${block.start + i}: "${block.text.slice(i, i + 60)}"`, scope });
    }
  }
  return found;
}

describe('shipping-zone claims stay honest', () => {
  const files = surfaces();

  it('walks the docs and the marketing pages, and the pages that explain shipping still mention zones', () => {
    expect(files).toContain('content/docs/in-the-box.mdx');
    expect(files).toContain('lib/comparisons.ts');
    expect(files.some((f) => f.startsWith('app/changelog/'))).toBe(false);
    for (const rel of [
      'content/docs/in-the-box.mdx',
      'content/docs/why-cartwright.mdx',
      'content/docs/features/customer-storefront.mdx',
      'content/docs/features/agentic-commerce-protocol.mdx',
      'content/docs/guides/ai-sale-walkthrough.mdx',
      'lib/comparisons.ts',
      'app/(home)/compare/lovable/page.tsx',
    ]) {
      expect([...readFileSync(join(ROOT, rel), 'utf8').matchAll(MENTION)].length, rel).toBeGreaterThan(0);
    }
  });

  it('splits a file into its paragraphs, list items and headings', () => {
    const src = '## Shipping → zones or a flat rate\n\nZones price it.\nSame paragraph.\n- **cart** — one\n  wrapped line\n- **checkout** — two\n\n\nLast.';
    expect(blocks(src).map((b) => b.text)).toEqual([
      '## Shipping → zones or a flat rate',
      'Zones price it.\nSame paragraph.',
      '- **cart** — one\n  wrapped line',
      '- **checkout** — two',
      'Last.',
    ]);
    for (const b of blocks(src)) expect(src.slice(b.start, b.start + b.text.length)).toBe(b.text);
  });

  it('never says checkout ignores zones or offers no delivery choice, on any page', () => {
    const offenders: string[] = [];
    for (const rel of files) {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      for (const { at } of scoped(rel, src, RETIRED_LIMIT, 0)) {
        offenders.push(`${at} — says checkout does not charge zones`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('names the flat-rate fallback in the paragraph of every zone mention, and no shipping paragraph prices pickup', () => {
    const offenders: string[] = [];
    for (const rel of files) {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      for (const { at, scope } of scoped(rel, src, MENTION, 300)) {
        if (!FALLBACK.test(scope)) offenders.push(`${at} — names no flat-rate fallback in its paragraph`);
      }
      for (const block of blocks(src)) {
        if (SHIPPING_TOPIC.test(block.text) && /pick-?up/i.test(block.text)) {
          offenders.push(`${rel} @${block.start} — describes pickup rates, which engine main does not charge`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('never gives the flat rate as the whole truth: every such paragraph names `shippingZones`', () => {
    const offenders: string[] = [];
    for (const rel of files) {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      for (const { at, scope } of scoped(rel, src, FLAT_CLAIM, 400)) {
        if (!/shippingZones/.test(scope)) offenders.push(at);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('catches flat shipping named bare as well as listed as a capability', () => {
    for (const line of [
      'VAT, flat-rate shipping, GDPR',
      'VAT, flat rate shipping, GDPR',
      "the subtotal, the shop's flat shipping rate and any discount",
    ]) {
      expect(FLAT_LISTED.test(line), line).toBe(true);
    }
    expect(FLAT_LISTED.test("with it off, the shop's flat rate, waived from its threshold")).toBe(false);
  });

  it('never lists flat-rate shipping as a capability without `shippingZones` on the same line', () => {
    // The line, not the block or a window: in comparisons.ts one blank-line
    // block is a whole comparison, so a neighbouring row could supply the flag.
    const offenders: string[] = [];
    for (const rel of files) {
      readFileSync(join(ROOT, rel), 'utf8')
        .split('\n')
        .forEach((line, n) => {
          if (FLAT_LISTED.test(line) && !/shippingZones/.test(line)) offenders.push(`${rel}:${n + 1}`);
        });
    }
    expect(offenders).toEqual([]);
  });

  it('catches the flat rate named as the default shipping cost', () => {
    const old = '  shippingDefaultDkk: number        // in øre — default shipping cost';
    expect(DEFAULT_SHIPPING.test(old)).toBe(true);
    expect(/shippingZones/.test(old)).toBe(false);
    expect(DEFAULT_SHIPPING.test('the standard delivery fee')).toBe(true);
    expect(DEFAULT_SHIPPING.test("flat rate: charged when shippingZones is off")).toBe(false);
  });

  it('never names a default shipping cost without `shippingZones` on the same line', () => {
    // The line, as above: in a config block every field is one line of one
    // blank-line block, so a neighbouring field's comment could supply the flag.
    const offenders: string[] = [];
    for (const rel of files) {
      readFileSync(join(ROOT, rel), 'utf8')
        .split('\n')
        .forEach((line, n) => {
          if (DEFAULT_SHIPPING.test(line) && !/shippingZones/.test(line)) offenders.push(`${rel}:${n + 1}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
