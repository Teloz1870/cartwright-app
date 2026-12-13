import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * APP-MIN-RELEASE-AGE: the repo root's pnpm-workspace.yaml holds the engine's
 * supply-chain floor — pnpm refuses a version younger than three days — and
 * every exemption from it must still name a version the lockfile installs.
 * An exact-version exclude outlives its upgrade silently (twelve next@16.4.1
 * entries sat here after next moved to 16.4.6), so a dead one fails here.
 *
 * APP-RELEASE-AGE-TEST-REACH: the hand-rolled reader below is a YAML subset,
 * so every shape pnpm would accept must either be read or fail the test —
 * never come back as an empty list, which passes the exclude check vacuously.
 * The "reads every shape" test pins that.
 */
const REPO = join(__dirname, '..', '..', '..');
/** Line endings normalised: a checkout with CRLF must not read as "no floor". */
const readText = (rel: string) => readFileSync(join(REPO, rel), 'utf8').replace(/\r\n?/g, '\n');
const workspace = readText('pnpm-workspace.yaml');
const lockfile = readText('pnpm-lock.yaml');

const unquote = (s: string) => s.trim().replace(/^(['"])(.*)\1$/, '$2');
const dropComment = (s: string) => s.replace(/(^|\s)#.*$/, '');

/**
 * Where a top-level key sits: its line and the text after its colon. YAML
 * reads `key:`, `"key":`, `'key':` and `key :` as the same key, so all four
 * match. A line that names the key but is not one of them — a second
 * definition, a nested or otherwise unread spelling — throws, so the key can
 * never be present in a form this reader skips and come back as absent.
 */
function findKey(text: string, key: string): { lines: string[]; index: number; rest: string } | undefined {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const head = new RegExp(`^(["']?)${escaped}\\1\\s*:`);
  const named = new RegExp(`(^|[^\\w-])${escaped}(?![\\w-])`);
  let found: { lines: string[]; index: number; rest: string } | undefined;
  lines.forEach((line, index) => {
    const match = line.match(head);
    if (match && !found) found = { lines, index, rest: line.slice(match[0].length) };
    else if (named.test(dropComment(line))) throw new Error(`${key}: named on a line this reader cannot read: ${line}`);
  });
  return found;
}

/**
 * The items of the list under a top-level key, unquoted, comments dropped:
 * a block list (indented or at column 0, comments and blank lines between
 * items allowed) or a flow list (`[a, b]`, also across lines). A value of any
 * other shape throws, so an unread list can never pass as an empty one.
 */
function listUnder(text: string, key: string): string[] {
  const at = findKey(text, key);
  if (!at) return [];
  const { lines, index: start } = at;
  const value = dropComment(at.rest).trim();
  if (value.startsWith('[')) {
    let flow = value;
    for (let i = start + 1; !flow.includes(']') && i < lines.length; i++) flow += ` ${dropComment(lines[i]).trim()}`;
    const inner = flow.match(/^\[(.*)\]$/);
    if (!inner) throw new Error(`${key}: an unterminated flow list`);
    return inner[1].split(',').map(unquote).filter(Boolean);
  }
  if (value !== '') throw new Error(`${key}: neither a block nor a flow list (${value})`);
  const items: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue; // blank, or a comment at any column
    const item = line.match(/^\s*-\s+(.*)$/);
    if (item) {
      items.push(unquote(dropComment(item[1])));
      continue;
    }
    if (/^\s*-\s*$/.test(line)) throw new Error(`${key}: an empty list item, its value on the next line`);
    if (/^\s/.test(line)) throw new Error(`${key}: an indented line that is not a list item: ${line}`);
    break; // the next top-level key
  }
  return items;
}

/** The scalar of a top-level key, trailing comment dropped; undefined when absent. */
function scalarOf(text: string, key: string): string | undefined {
  const at = findKey(text, key);
  return at === undefined ? undefined : unquote(dropComment(at.rest));
}

/** True when the lockfile's packages section has exactly `name@version`. */
function locked(spec: string, lock = lockfile): boolean {
  const escaped = spec.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return new RegExp(`^ {2}'?${escaped}'?(\\(|:)`, 'm').test(lock);
}

describe('the pnpm release-age floor', () => {
  it('is set to at least three days, in minutes, as in the engine', () => {
    const floor = scalarOf(workspace, 'minimumReleaseAge');
    expect(floor, 'pnpm-workspace.yaml has no top-level minimumReleaseAge').toBeDefined();
    expect(floor, 'minimumReleaseAge is a whole number of minutes').toMatch(/^\d+$/);
    expect(Number(floor)).toBeGreaterThanOrEqual(3 * 24 * 60);
  });

  it('is not switched to a warning: minimumReleaseAgeStrict is absent (on with the floor) or true', () => {
    // Setting minimumReleaseAge turns strict mode on; `false` lets a version
    // younger than the floor install anyway, which is the floor in name only.
    const strict = scalarOf(workspace, 'minimumReleaseAgeStrict');
    if (strict !== undefined) expect(strict, 'minimumReleaseAgeStrict').toBe('true');
  });

  it('exempts only exact versions the lockfile still installs', () => {
    const excludes = listUnder(workspace, 'minimumReleaseAgeExclude');
    for (const spec of excludes) {
      expect(spec, `${spec} is not an exact name@version`).toMatch(/^(@[^/\s]+\/)?[^@\s]+@\d[^\s]*$/);
      expect(locked(spec), `${spec} matches nothing in pnpm-lock.yaml — drop the dead exclude`).toBe(true);
    }
  });

  it('can tell a locked version from a dead one', () => {
    // Guards the helpers above: a parser that never matches would pass the
    // exclude check vacuously.
    const packages = lockfile.slice(lockfile.indexOf('\npackages:\n'));
    const scoped = packages.match(/^ {2}'(@[^/\s]+\/[^@\s']+@\d[^\s'(]*)/m)?.[1];
    const plain = packages.match(/^ {2}([^@\s'][^@\s']*@\d[^\s'(:]*)/m)?.[1];
    expect(scoped && locked(scoped), `scoped entry ${scoped}`).toBe(true);
    expect(plain && locked(plain), `plain entry ${plain}`).toBe(true);
    expect(locked('next@0.0.0-never-published')).toBe(false);
    // A version prefix is not a match, in either direction.
    const lock = "packages:\n\n  next@16.4.1:\n    resolution: {}\n\n  '@next/env@16.4.1':\n    resolution: {}\n";
    expect(locked('next@16.4.1', lock)).toBe(true);
    expect(locked('@next/env@16.4.1', lock)).toBe(true);
    expect(locked('next@16.4.10', lock), 'a longer version than the locked one').toBe(false);
    expect(locked('next@16.4', lock), 'a shorter version than the locked one').toBe(false);
    expect(locked('@next/env@16.4', lock), 'a shorter scoped version').toBe(false);
  });

  it('reads every list shape pnpm accepts, and throws on one it cannot read', () => {
    const KEY = 'minimumReleaseAgeExclude';
    const want = ['next@16.4.1', '@next/env@16.4.1'];
    const shapes: Record<string, string> = {
      'indented block': `${KEY}:\n  # why\n  - next@16.4.1\n  - "@next/env@16.4.1"\nother:\n  - x\n`,
      'column-0 block': `${KEY}:\n- next@16.4.1\n- '@next/env@16.4.1'\nother: 1\n`,
      'column-0 comment between items': `${KEY}:\n  - next@16.4.1\n# 2026-12-13: the advisory\n  - "@next/env@16.4.1"\n`,
      'blank line between items': `${KEY}:\n  - next@16.4.1\n\n  - "@next/env@16.4.1"\n`,
      'trailing comments': `${KEY}: # dated\n  - next@16.4.1 # GHSA-x\n  - "@next/env@16.4.1"   # GHSA-y\n`,
      'flow list': `${KEY}: [next@16.4.1, "@next/env@16.4.1"]\nother: 1\n`,
      'multi-line flow list': `${KEY}: [\n  next@16.4.1,\n  '@next/env@16.4.1',\n]\n`,
      CRLF: `${KEY}:\r\n  - next@16.4.1\r\n  - "@next/env@16.4.1"\r\nother: 1\r\n`,
      'double-quoted key': `"${KEY}":\n  - next@16.4.1\n  - "@next/env@16.4.1"\n`,
      'single-quoted key, flow list': `'${KEY}': [next@16.4.1, "@next/env@16.4.1"]\n`,
      'space before the colon': `${KEY} :\n  - next@16.4.1\n  - "@next/env@16.4.1"\n`,
    };
    for (const [shape, yaml] of Object.entries(shapes)) expect(listUnder(yaml, KEY), shape).toEqual(want);
    expect(listUnder(`${KEY}: []\n`, KEY)).toEqual([]);
    expect(listUnder('other:\n  - x\n', KEY)).toEqual([]);
    expect(() => listUnder(`${KEY}: next@16.4.1\n`, KEY), 'a scalar').toThrow();
    expect(() => listUnder(`${KEY}:\n  next: 16.4.1\n`, KEY), 'a map').toThrow();
    expect(() => listUnder(`${KEY}: [next@16.4.1\n`, KEY), 'an unterminated flow list').toThrow();
    expect(() => listUnder(`${KEY}:\n-\n  next@16.4.1\n`, KEY), 'an item on the line after its dash').toThrow();
    expect(() => listUnder(`${KEY}: []\n${KEY}:\n  - next@16.4.1\n`, KEY), 'the key twice').toThrow();
    expect(() => listUnder(`pnpm:\n  ${KEY}:\n    - next@16.4.1\n`, KEY), 'the key nested').toThrow();
    // The key's name in a comment is prose, not a definition.
    expect(listUnder(`# see ${KEY} below\n${KEY}: []\n`, KEY)).toEqual([]);
  });

  it('reads a quoted or spaced strict switch, so `false` cannot hide behind a spelling', () => {
    const KEY = 'minimumReleaseAgeStrict';
    for (const yaml of [`"${KEY}": false\n`, `'${KEY}': false\n`, `${KEY} : false\n`, `${KEY}: false\n`]) {
      expect(scalarOf(yaml, KEY), yaml).toBe('false');
    }
    // The floor's own key is a prefix of the strict switch's: neither reads the other.
    const both = `minimumReleaseAgeStrict: false\nminimumReleaseAge: 4320\n`;
    expect(scalarOf(both, 'minimumReleaseAge')).toBe('4320');
    expect(scalarOf('minimumReleaseAge: 4320\n', KEY)).toBeUndefined();
    expect(() => scalarOf(`${KEY}: true\n${KEY}: false\n`, KEY), 'the switch twice').toThrow();
  });

  it('reads the floor and the strict switch with a trailing comment or CRLF', () => {
    const yaml = 'minimumReleaseAge: 4320 # three days\r\nminimumReleaseAgeStrict: false  # warn only\r\n';
    expect(scalarOf(yaml, 'minimumReleaseAge')).toBe('4320');
    expect(scalarOf(yaml, 'minimumReleaseAgeStrict')).toBe('false');
    expect(scalarOf(yaml, 'minimumReleaseAgeExclude')).toBeUndefined();
  });
});
