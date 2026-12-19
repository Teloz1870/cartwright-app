import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * No page here promises Stripe Tax while the engine does not wire it.
 *
 * History. Until app#493 (2026-12-19) in-the-box, why-cartwright, the
 * comparison pages and the use-case pages sold "VAT/Stripe Tax": managed
 * multi-country VAT, EU OSS, VAT-ID validation. Engine #904 (`7afdf347`, on
 * engine main after v0.70.0) marked the `stripeTax` flag `implemented: false`:
 * checkout, orders and receipts charge the built-in single rate
 * (`policies.vatRatePct`) whether the flag is on or off, and only the
 * invoicing module reads it, which nothing calls.
 *
 * The rule walks every text file under apps/web instead of naming pages, so a
 * new page that repeats the old promise goes red without anyone remembering
 * this list. A mention is allowed only when its own clause says the flag
 * does nothing yet. The changelog is history and keeps what each release said.
 *
 * When the engine wires Stripe Tax, flip STRIPE_TAX_IMPLEMENTED and rewrite
 * this rule. With `$CARTWRIGHT_ENGINE_DIR` naming an engine checkout, the pin
 * is checked against that checkout's manifest, so the flip cannot be missed
 * locally.
 */
const ROOT = join(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', '.next', '.source', 'changelog']);
const FILE = /\.(?:ts|tsx|js|jsx|mjs|cjs|md|mdx|json|txt|html|xml|svg|ya?ml)$/;

/** Engine #904 (`7afdf347`): lib/feature-flags/manifest.ts, `stripeTax.implemented`. */
const STRIPE_TAX_IMPLEMENTED = false;

function surfaces(): string[] {
  const found: string[] = [];
  const walk = (rel: string) => {
    for (const entry of readdirSync(join(ROOT, rel), { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(child);
      else if (FILE.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) found.push(child);
    }
  };
  walk('');
  return found;
}

/**
 * Any spelling: "Stripe Tax", "VAT/Stripe Tax", "stripeTax", "stripe_tax",
 * "Stripe-Tax", "Stripe's tax" (also with \u2019, escaped, as an
 * HTML entity \u2014 &apos; &rsquo; &#39; &#x27; &#8217; \u2014 or as the `\u2019`/`'`
 * source escape this site writes in TS strings), "**Stripe** Tax", "`Stripe` Tax",
 * "Stripe{' '}Tax", "Stripe&nbsp;Tax" (or `\u00a0`), the two words split over
 * a line break, Stripe's `automatic_tax` and a stripe.com/tax link.
 */
const MENTION =
  /stripe(?:(?:\\?['’]|\\u(?:2019|0027)|&apos;|&#(?:0?39|8217|x0*27|x2019);|&rsquo;)s)?(?:[\s_*`~-]|&nbsp;|\\u00a0|\{\s*['"`](?:\s|\\u00a0)*['"`]\s*\})*tax|automatic[\s_-]*tax|stripe\.com\/[\w/-]*tax/gi;
/**
 * What a clause must say for a mention to be honest while the flag is unwired.
 * Not "reserved for": "Stripe Tax is reserved for Plus" is a promise.
 */
const NOT_WIRED = /not in the box yet|does nothing|changes nothing|not implemented|not wired/i;

/**
 * The clause a match sits in: it ends at `.`, `!`, `?`, `;` or `:` before
 * whitespace, `,`, `}` or `<` (closing quotes and emphasis may sit between, so
 * `['… not implemented.', 'Stripe Tax …']` on one line is two clauses) and at
 * every line break. `;` and `:` count so that "OSS is not in the box yet;
 * Stripe Tax handles it" cannot borrow its caveat from the clause before. The line break
 * is deliberate: in code one blank-line block can be a whole array
 * of comparison rows, and in a list or a table the next row is not this one's
 * caveat. A caveat wrapped onto the next line does not count — keep it on the
 * line that names Stripe Tax.
 */
function clause(src: string, at: number): string {
  const END = /[.!?;:](?=['"`’”)\]*_]*(?:[\s,}<]|$))|\n/g;
  let start = 0;
  let end = src.length;
  for (const m of src.matchAll(END)) {
    const stop = m.index! + m[0].length;
    if (stop <= at) start = stop;
    else if (m.index! >= at) {
      end = m.index!;
      break;
    }
  }
  return src.slice(start, end);
}

function promises(src: string): { at: number; text: string }[] {
  const found: { at: number; text: string }[] = [];
  for (const m of src.matchAll(MENTION)) {
    if (!NOT_WIRED.test(clause(src, m.index!))) found.push({ at: m.index!, text: src.slice(m.index!, m.index! + 60) });
  }
  return found;
}

/**
 * `stripeTax.implemented` as the engine manifest's property line says it. A
 * comment that names the old value ("was implemented: false") does not count.
 */
function manifestImplemented(manifest: string): boolean | null {
  const entry = /\n {2}stripeTax: \{([\s\S]*?)\n {2}\},/.exec(manifest);
  const value = entry && /^\s*implemented:\s*(true|false)\b/m.exec(entry[1]);
  return value ? value[1] === 'true' : null;
}

function lineOf(src: string, at: number): number {
  return src.slice(0, at).split('\n').length;
}

describe('Stripe Tax claims stay honest', () => {
  const files = surfaces();

  it('walks the docs, the marketing pages and the agent-facing routes, but not the changelog — which still names Stripe Tax', () => {
    expect(files).toContain('content/docs/in-the-box.mdx');
    expect(files).toContain('lib/comparisons.ts');
    expect(files).toContain('app/(home)/compare/lovable/page.tsx');
    expect(files).toContain('app/.well-known/ai-catalog.json/route.ts');
    expect(files).toContain('app/llms.txt/route.ts');
    expect(files).toContain('lib/use-cases.ts');
    expect(files.some((f) => f.startsWith('app/changelog/'))).toBe(false);
    // The control: the changelog's mention is real, so the skip is what keeps it green.
    expect(promises(readFileSync(join(ROOT, 'app/changelog/page.tsx'), 'utf8')).length).toBeGreaterThan(0);
  });

  it('matches every spelling, and lets through only a clause that says the flag does nothing yet', () => {
    for (const line of [
      'orders, VAT/Stripe Tax, shipping zones',
      'managed multi-country VAT via StripeTax.',
      'turn on `stripeTax` for EU OSS.',
      'the stripe_tax module',
      'Stripe-Tax handles VAT-ID validation.',
      "Stripe's tax engine computes OSS rates.",
      'VAT via Stripe\n  Tax, EU OSS',
      "VAT via Stripe\\'s tax engine",
      'VAT via Stripe&apos;s Tax engine',
      'VAT via Stripe’s tax engine',
      'VAT via Stripe&rsquo;s tax engine',
      'VAT via Stripe&#39;s tax engine',
      'VAT via Stripe&#039;s tax engine',
      'VAT via Stripe&#x27;s tax engine',
      'VAT via Stripe&#8217;s tax engine',
      'VAT via Stripe\\u0027s tax engine',
      'VAT via **Stripe** Tax',
      'VAT via `Stripe` Tax',
      'VAT via ~~Stripe~~ Tax',
      "VAT via Stripe{' '}Tax",
      'VAT via Stripe&nbsp;Tax',
      'VAT via Stripe\u00a0Tax',
      // The source escapes as written in a TS string (backslash-u in the file).
      'VAT via Stripe\\u00a0Tax',
      'VAT via Stripe\\u2019s tax engine',
      "VAT via Stripe{'\\u00a0'}Tax",
      'checkout sets `automatic_tax` on the session',
      'see [OSS](https://stripe.com/tax)',
    ]) {
      expect(promises(line).length, line).toBe(1);
    }
    for (const line of [
      'Multi-country VAT is not in the box yet: the `stripeTax` flag exists, but turning it on changes nothing.',
      'Per-country OSS rates are not in the box yet; the `stripeTax` flag is reserved for that and does nothing today.',
      // Each caveat phrase on its own.
      'Stripe Tax is not in the box yet.',
      'The `stripeTax` flag is not implemented.',
      'The `stripeTax` flag is not wired to checkout.',
    ]) {
      expect(promises(line), line).toEqual([]);
    }
    // A caveat in the next sentence, the clause before, or the next line does not excuse this one.
    for (const line of [
      'VAT via Stripe Tax, EU OSS. Pickup points are not implemented.',
      'Per-country OSS is not in the box yet; the `stripeTax` flag handles it.',
      'Subscriptions are not implemented: Stripe Tax handles OSS.',
      '- VAT via Stripe Tax\n- Pickup rates: not implemented',
      // The line break alone ends a clause, in either direction.
      '- VAT via Stripe Tax\n- Pickup rates not implemented',
      'Pickup points are not implemented\nStripe Tax handles OSS',
      // `!` and `?` end a clause like `.` does.
      'Pickup points are not implemented! Stripe Tax handles EU VAT.',
      'Are pickup points not implemented? Stripe Tax handles EU VAT.',
      // One-line arrays and JSX: the item before is not this one's caveat.
      "['Pickup points are not implemented.', 'Stripe Tax handles EU VAT.']",
      "{'Pickup points are not implemented.'} Stripe Tax handles EU VAT.",
      '<p>Pickup points are not implemented.</p><p>Stripe Tax handles EU VAT.</p>',
      // Gating a live feature to a plan or region is a promise, not a caveat.
      'Managed VAT via Stripe Tax is reserved for Cartwright Plus.',
    ]) {
      expect(promises(line).length, line).toBe(1);
    }
  });

  it.skipIf(STRIPE_TAX_IMPLEMENTED)('no page promises Stripe Tax while the engine flag is not implemented', () => {
    const offenders: string[] = [];
    for (const rel of files) {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      for (const { at, text } of promises(src)) offenders.push(`${rel}:${lineOf(src, at)}: "${text}"`);
    }
    expect(offenders).toEqual([]);
  });

  it('reads the manifest property line, not a comment that names the old value', () => {
    const entry = (body: string) => `\n  stripeTax: {\n    label: "Stripe Tax (VAT)",\n${body}\n  },\n  subscriptions: {\n    implemented: true,\n  },\n`;
    expect(manifestImplemented(entry('    implemented: false,'))).toBe(false);
    expect(manifestImplemented(entry('    // was implemented: false (#904)\n    implemented: true,'))).toBe(true);
    expect(manifestImplemented(entry('    label2: "x",'))).toBeNull();
  });

  it("matches the engine manifest when $CARTWRIGHT_ENGINE_DIR names an engine checkout", () => {
    const dir = process.env.CARTWRIGHT_ENGINE_DIR;
    if (!dir) return; // CI has no engine checkout; the pin above names #904.
    const manifest = join(dir, 'lib/feature-flags/manifest.ts');
    expect(existsSync(manifest), `${manifest} is missing`).toBe(true);
    const implemented = manifestImplemented(readFileSync(manifest, 'utf8'));
    expect(implemented, `no stripeTax.implemented line in ${manifest}`).not.toBeNull();
    expect(
      implemented,
      `${manifest} says stripeTax implemented=${implemented}: update STRIPE_TAX_IMPLEMENTED and this rule, or point CARTWRIGHT_ENGINE_DIR at engine main`,
    ).toBe(STRIPE_TAX_IMPLEMENTED);
  });
});
