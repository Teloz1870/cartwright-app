import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { COLD_RUN } from './home-copy';
import { HOME_MARKDOWN } from './home-markdown';
import { getComparison } from './comparisons';

/**
 * The default profile's ~27 s / ~99 s were measured once, on engine v0.35.0
 * (June 2026), and never re-run. An undated figure reads as a promise about
 * today's release — the same rule SITE_COLD_RUN's test pins for the site
 * profile (site-cold-run.test.ts). Measured 2026-11-28 on app main 51c247d:
 * the provenance said only "Measured cold run", llms.txt and the
 * create-next-app comparison typed the figures as literals, and the
 * describe_engine MCP answer returned them with no date or version.
 */
const ROOT = join(__dirname, '..');

/** The run's date, as COLD_RUN.provenance states it. */
const RUN_DATE = COLD_RUN.provenance.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? '';

describe('COLD_RUN — measured, with provenance', () => {
  it('names the date and the engine version it was measured on', () => {
    expect(COLD_RUN.provenance).toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
    expect(COLD_RUN.provenance).toMatch(/engine v\d+\.\d+\.\d+/);
    // The run's own receipt: engine CHANGELOG `## v0.35.0 — 2026-06-11`.
    expect(COLD_RUN.provenance).toContain('engine v0.35.0');
    expect(RUN_DATE).toBe('2026-06-11');
  });

  it('says the run has not been repeated, so no reader takes it for today’s release', () => {
    expect(COLD_RUN.provenance).toMatch(/not re-run since/);
  });

  it('renders both figures with the tilde — measured, not guaranteed', () => {
    expect(COLD_RUN.running).toMatch(/^~\d+ s /);
    expect(COLD_RUN.designed).toMatch(/^~\d+ s /);
  });

  it('every surface that quotes the figures carries the provenance with them', async () => {
    const { GET } = await import('../app/llms.txt/route');
    const llms = await (await GET()).text();
    const comparison = getComparison('create-next-app');
    const timeRow = comparison?.rows.find((r) => r.dimension === 'Time to a shippable website/shop');
    const { MCP_TOOLS } = await import('./mcp-tools');
    const engine = JSON.parse((await MCP_TOOLS.describe_engine.handler()).content[0].text) as {
      profiles: {
        name: string;
        measured?: { provenance?: string; running?: string; designed?: string };
      }[];
    };
    const light = engine.profiles.find((p) => p.name === 'light');
    // Which figures each surface quotes. The comparison row is about the time to
    // a *shippable* site, so it quotes only the designed figure, by design.
    const both = [COLD_RUN.running, COLD_RUN.designed];
    const surfaces: Array<[string, string, readonly string[]]> = [
      ['home markdown', HOME_MARKDOWN, both],
      ['llms.txt', llms, both],
      ['create-next-app comparison', timeRow?.cartwright ?? '', [COLD_RUN.designed]],
      ['describe_engine light profile', JSON.stringify(light?.measured ?? {}), both],
    ];
    for (const [name, text, figures] of surfaces) {
      for (const figure of figures) {
        expect(text, `${name} quotes "${figure}"`).toContain(figure);
      }
      expect(text, `${name} dates it`).toContain(COLD_RUN.provenance);
    }
  });

  it('the AI quick-start doc dates the run the way COLD_RUN does (MDX cannot import it)', () => {
    const doc = readFileSync(
      join(ROOT, 'content/docs/getting-started/ai-quick-start.mdx'),
      'utf8',
    );
    const intro = doc.split('\n').find((l) => /measured \*\*cold run\*\* on engine v0\.35\.0/.test(l));
    expect(intro, 'the timing section names the v0.35.0 run').toBeDefined();
    expect(intro, 'the same date as COLD_RUN.provenance').toContain(RUN_DATE);
    expect(doc).toMatch(/has not been re-run since/);
    // The table carries the same two figures COLD_RUN renders.
    expect(doc).toContain(`| ${COLD_RUN.running.split(' to ')[0]} |`);
    expect(doc).toContain(`**${COLD_RUN.designed.split(' to ')[0]} on engine v0.35.0**`);
  });

  it('no literal 27 s / 99 s timing is typed outside home-copy.ts', () => {
    const timing = /\b(?:27|99)(?:\s|-)?(?:s\b|sec\b|secs\b|seconds?\b)/;
    const changelog = 'app/changelog/page.tsx';
    // The v0.35.0 changelog entry is that release's own dated history, so only
    // the lines of THAT entry may quote the figure — not the whole page.
    const changelogLines = readFileSync(join(ROOT, changelog), 'utf8').split('\n');
    const entryStart = changelogLines.findIndex((l) => /engine: 'v0\.35\.0'/.test(l));
    expect(entryStart, 'the v0.35.0 changelog entry exists').toBeGreaterThan(-1);
    const nextEntry = changelogLines.findIndex(
      (l, i) => i > entryStart && /engine: '/.test(l),
    );
    const entryEnd = nextEntry === -1 ? changelogLines.length : nextEntry;
    const allowedLine = (rel: string, index: number) =>
      rel === 'lib/home-copy.ts' ||
      (rel === changelog && index >= entryStart && index < entryEnd);

    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) return walk(p);
        return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
      });
    const offenders: string[] = [];
    // `components/` renders the landing FAQ and install band, so it is walked too.
    const files = ['app', 'lib', 'components'].flatMap((d) => walk(join(ROOT, d)));
    for (const file of files) {
      const rel = relative(ROOT, file).split(sep).join('/');
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (timing.test(line) && !allowedLine(rel, i)) {
            offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
          }
        });
    }
    expect(offenders, 'read COLD_RUN instead of typing the figure').toEqual([]);
  });
});
