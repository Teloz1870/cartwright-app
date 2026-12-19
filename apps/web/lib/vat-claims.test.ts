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
 * "Stripe-Tax", "Stripe's tax" (also escaped or as an HTML entity),
 * "**Stripe** Tax", "Stripe{' '}Tax", "Stripe&nbsp;Tax", the two words split
 * over a line break, Stripe's `automatic_tax` and a stripe.com/tax link.
 */
const MENTION =
  /stripe(?:(?:\\?['’]|&apos;|&#0?39;|&rsquo;)s)?(?:[\s_*`~-]|&nbsp;|\{\s*['"`]\s*['"`]\s*\})*tax|automatic[\s_-]*tax|stripe\.com\/[\w/-]*tax/gi;
/** What a clause must say for a mention to be honest while the flag is unwired. */
const NOT_WIRED = /not in the box yet|does nothing|changes nothing|not implemented|not wired|reserved for/i;

/**
 * The clause a match sits in: it ends at `.`, `!`, `?`, `;` or `:` before
 * whitespace (closing quotes and emphasis may sit between) and at every line
 * break. `;` and `:` count so that "OSS is not in the box yet; Stripe Tax
 * handles it" cannot borrow its caveat from the clause before. The line break
 * is deliberate: in code one blank-line block can be a whole array
 * of comparison rows, and in a list or a table the next row is not this one's
 * caveat. A caveat wrapped onto the next line does not count — keep it on the
 * line that names Stripe Tax.
 */
function clause(src: string, at: number): string {
  const END = /[.!?;:](?=['"`’”)\]*_]*(?:\s|$))|\n/g;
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
      'VAT via **Stripe** Tax',
      "VAT via Stripe{' '}Tax",
      'VAT via Stripe&nbsp;Tax',
      'VAT via Stripe\u00a0Tax',
      'checkout sets `automatic_tax` on the session',
      'see [OSS](https://stripe.com/tax)',
    ]) {
      expect(promises(line).length, line).toBe(1);
    }
    for (const line of [
      'Multi-country VAT is not in the box yet: the `stripeTax` flag exists, but turning it on changes nothing.',
      'Per-country OSS rates are not in the box yet; the `stripeTax` flag is reserved for that and does nothing today.',
    ]) {
      expect(promises(line), line).toEqual([]);
    }
    // A caveat in the next sentence, the clause before, or the next line does not excuse this one.
    for (const line of [
      'VAT via Stripe Tax, EU OSS. Pickup points are not implemented.',
      'Per-country OSS is not in the box yet; the `stripeTax` flag handles it.',
      'Subscriptions are not implemented: Stripe Tax handles OSS.',
      '- VAT via Stripe Tax\n- Pickup rates: not implemented',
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

  it("matches the engine manifest when $CARTWRIGHT_ENGINE_DIR names an engine checkout", () => {
    const dir = process.env.CARTWRIGHT_ENGINE_DIR;
    if (!dir) return; // CI has no engine checkout; the pin above names #904.
    const manifest = join(dir, 'lib/feature-flags/manifest.ts');
    expect(existsSync(manifest), `${manifest} is missing`).toBe(true);
    const entry = /\n {2}stripeTax: \{([\s\S]*?)\n {2}\},/.exec(readFileSync(manifest, 'utf8'));
    expect(entry, `no stripeTax entry in ${manifest}`).not.toBeNull();
    const implemented = !/\bimplemented:\s*false\b/.test(entry![1]);
    expect(
      implemented,
      `${manifest} says stripeTax implemented=${implemented}: update STRIPE_TAX_IMPLEMENTED and this rule, or point CARTWRIGHT_ENGINE_DIR at engine main`,
    ).toBe(STRIPE_TAX_IMPLEMENTED);
  });
});
