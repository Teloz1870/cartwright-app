import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { METHODS, NOT_A_FIT } from './when-to-use';

/**
 * The pages beside the plain-website guide agree with its "When you outgrow
 * it" recipe (APP-OUTGROW-SIBLINGS, after app#463). Until 2026-12-13 three of
 * them said the opposite: choose-your-path promised a site pack "renders
 * unchanged behind the admin later" (false for the packs light prunes),
 * ai-quick-start said to copy `brand.config.ts` across (the recipe says merge,
 * never overwrite — the new file carries the seeded admin login), and
 * industry-templates said the no-flag default is `generic` (the CLI defaults
 * to `website-corporate` unless `--profile full`). The two agent-facing copies
 * of the same advice (llms.txt's when-to-use, the docs MCP) said the same.
 */
const WEB = join(__dirname, '..');
const CLI = join(__dirname, '..', '..', 'cli');
const read = (rel: string) => readFileSync(join(WEB, rel), 'utf8');
const RECIPE = '/docs/getting-started/plain-website#when-you-outgrow-it';

function mdxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return mdxFiles(p);
    return name.endsWith('.mdx') ? [p] : [];
  });
}

describe('outgrow siblings agree with the plain-website recipe', () => {
  it('no docs page, llms.txt source or MCP answer says a site pack renders unchanged later', () => {
    const sources = [
      ...mdxFiles(join(WEB, 'content/docs')).map((p) => [p, readFileSync(p, 'utf8')] as const),
      ['lib/when-to-use.ts', read('lib/when-to-use.ts')] as const,
      ['lib/mcp-tools.ts', read('lib/mcp-tools.ts')] as const,
    ];
    expect(sources.length).toBeGreaterThan(50);
    for (const [path, src] of sources) expect(src, path).not.toMatch(/renders unchanged/i);
  });

  it('no surface tells a site owner to copy or carry over brand.config.ts', () => {
    // The recipe's step 3: merge your values into the new file, do not overwrite it.
    // A copy verb with the file among its objects, within one clause — "copy
    // `brand.config.ts`", "carry over the old brand.config.ts", "copy
    // `designs/<yours>/` and `brand.config.ts` across" — but not "copy your pack
    // over and merge your values into its brand.config.ts" (a `merge`, an `into`,
    // a sentence end, `;` or `:` closes the clause). Every docs page and both
    // agent-facing copies (NOT_A_FIT in when-to-use.ts reaches llms.txt and MCP).
    const copyOver =
      /\b(?:copy|carry|bring)\b(?:(?!\bmerge\b|\binto\b|\.\s|[;:\n])[\s\S]){0,80}?`?brand\.config\.ts/i;
    for (const bad of [
      'copy `brand.config.ts` across',
      'carry over brand.config.ts',
      'copy `designs/<yours>/` and `brand.config.ts` across',
      'copy over the old `brand.config.ts` and your pack',
    ]) {
      expect(copyOver.test(bad), bad).toBe(true);
    }
    const sources = [
      ...mdxFiles(join(WEB, 'content/docs')).map((p) => [p, readFileSync(p, 'utf8')] as const),
      ['lib/when-to-use.ts', read('lib/when-to-use.ts')] as const,
      ['lib/mcp-tools.ts', read('lib/mcp-tools.ts')] as const,
    ];
    expect(sources.length).toBeGreaterThan(50);
    for (const [path, src] of sources) expect(copyOver.exec(src)?.[0] ?? null, path).toBeNull();
    expect(NOT_A_FIT.join('\n')).toContain(RECIPE);
  });

  it('a site owner who wants a shop later is sent to --profile full, as the recipe says', () => {
    // The recipe's step 1: the no-flag default profile scaffolds website-corporate
    // (no cart); a shop is `--profile full`. A sibling that offers "a shop later"
    // must not send that reader to the bare default profile.
    expect(read('content/docs/getting-started/plain-website.mdx')).toMatch(
      /Going to be a shop\? Use `--profile full`/,
    );
    expect(read('content/docs/getting-started/ai-quick-start.mdx')).toMatch(
      /a shop or an agent tool surface later\?[^\n]*scaffold the default profile next to this one \(`--profile full` if it is going to be a shop\)/,
    );
    expect(read('lib/mcp-tools.ts')).toMatch(
      /or a shop later, scaffold the default profile next to the site \(--profile full for a shop\)/,
    );
  });

  it('every sibling that says copy your pack across says to reinstall a pack light does not ship first', () => {
    // The recipe's step 2: saas-dark, corporate-baseline, stack (and the five
    // google-fonts packs) ship in `site` but not in `light`; a copied folder is
    // not registered there until `npx create-cartwright design install <slug>`.
    expect(read('content/docs/getting-started/plain-website.mdx')).toMatch(
      /Run `npx create-cartwright design install <slug>` in the new project first, then copy your folder over it/,
    );
    expect(read('content/docs/getting-started/choose-your-path.mdx')).toMatch(
      /reinstall the packs `light` does not ship, copy your pack's folder over/,
    );
    expect(read('content/docs/getting-started/ai-quick-start.mdx')).toMatch(
      /reinstall the pack if `light` does not ship it, copy `designs\/<yours>\/` across/,
    );
    expect(read('lib/mcp-tools.ts')).toMatch(/reinstall your design pack there if light does not ship it, copy your pack across/);
    const notAFit = NOT_A_FIT.find((line) => line.includes(RECIPE));
    expect(notAFit).toMatch(/reinstall your design pack there if `light` does not ship it, copy your pack across/);
    const ownPack = METHODS.find((m) => m.id === 'own-pack');
    expect(ownPack?.summary).toMatch(
      /reinstall any pack `light` does not ship, copy your pack across and add its entries to the new `designs\/index\.ts` and `designs\/options\.ts`/,
    );
  });

  it('choose-your-path and ai-quick-start point at the recipe and say merge', () => {
    for (const path of [
      'content/docs/getting-started/choose-your-path.mdx',
      'content/docs/getting-started/ai-quick-start.mdx',
    ]) {
      const src = read(path);
      expect(src, path).toContain(`](${RECIPE})`);
      expect(src, path).toMatch(/merge your values into the new[^.]*`brand\.config\.ts`/);
    }
    expect(read('content/docs/getting-started/plain-website.mdx')).toContain('\n## When you outgrow it\n');
  });

  it('the agent-facing copies point at the recipe too', () => {
    for (const path of ['lib/when-to-use.ts', 'lib/mcp-tools.ts']) {
      expect(read(path), path).toContain(RECIPE);
    }
    expect(read('lib/mcp-tools.ts')).toMatch(/merge your values into its brand\.config\.ts instead of overwriting it/);
  });

  it('industry-templates states the CLI’s no-flag default per profile', () => {
    const index = readFileSync(join(CLI, 'src/index.ts'), 'utf8');
    expect(index).toMatch(/profile === "full" \? "generic" : "website-corporate"/);

    const page = read('content/docs/features/industry-templates.mdx');
    expect(page).not.toMatch(/Default \(generic\)/);
    expect(page).toMatch(
      /# No flag: website-corporate under the default light profile[^\n]*\nnpx create-cartwright@latest my-site\n/,
    );
    expect(page).toMatch(/# No flag under --profile full: generic\nnpx create-cartwright@latest my-shop --profile full\n/);
  });
});
