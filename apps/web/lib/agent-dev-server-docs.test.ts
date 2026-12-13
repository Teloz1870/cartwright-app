import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The docs' agent runbooks start the dev server the way the scaffold's own
 * rules files do.
 *
 * Four doors tell an AI how to run a fresh scaffold: the CLI's "Next steps"
 * agent block, the scaffold's AGENTS.md / .claude/CLAUDE.md ("Start the dev
 * server (agents)"), the engine README, and this site's AI quick start. Until
 * 2026-11-28 the quick start said `pnpm dev &   # assumes :3000 is free` and
 * curled `http://localhost:3000` in every later step — while the other three
 * say never assume port 3000 (Next moves to 3001, 3002, … when it is taken),
 * run `pnpm dev:agent`, and read the URL it chose from `.cartwright/dev-url`.
 * An agent that obeyed the page polled a port its server was not on, or a
 * server that was someone else's.
 *
 * Human lines ("open http://localhost:3000") are not policed here; only the
 * shell blocks of the runbooks an agent executes are — plus any `curl`/`wget`
 * in any fence, since an agent copies a call out of a `text` block as readily.
 * APP-DEVSERVER-DOCS-TEST-NITS widened the rule to every way a step goes wrong
 * that it used to miss; the "catches every way" test pins each one.
 */
const WEB = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(WEB, rel), 'utf8');

const QUICK_START = 'content/docs/getting-started/ai-quick-start.mdx';
const AGENT_RUNBOOKS = [QUICK_START, 'content/docs/getting-started/plain-website.mdx'];

/** The CLI's own constants — the agent block the scaffold prints uses them. */
function cliConstant(name: string): string {
  const src = readFileSync(join(WEB, '..', 'cli', 'src', 'next-steps.ts'), 'utf8');
  const m = new RegExp(`export const ${name} = "([^"]+)";`).exec(src);
  if (!m) throw new Error(`apps/cli/src/next-steps.ts no longer exports ${name}`);
  return m[1];
}

/** Fence languages an agent runs. `text` and code fences may quote CLI output, which is not run. */
const SHELL_LANGS = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'shellscript', '']);

/** Every fenced block, indented fences (inside <Steps>) included, with its language. */
function fences(mdx: string): { lang: string; lines: string[] }[] {
  return [...mdx.matchAll(/^[ \t]*```(\w*)[^\n]*\n([\s\S]*?)^[ \t]*```/gm)].map((m) => ({
    lang: m[1],
    lines: m[2].split('\n'),
  }));
}

/** The lines of every shell fence (see SHELL_LANGS). */
function shellLines(mdx: string): string[] {
  return fences(mdx).flatMap((f) => (SHELL_LANGS.has(f.lang) ? f.lines : []));
}

/** Shell lines as the commands bash runs: `# comments` dropped, `\` continuations joined. */
function commands(lines: string[]): string[] {
  const out: string[] = [];
  let pending = '';
  for (const line of lines) {
    const code = line.replace(/(^|\s)#.*$/, '').trimEnd();
    if (code.endsWith('\\')) {
      pending += `${code.slice(0, -1)} `;
      continue;
    }
    out.push((pending + code).trim());
    pending = '';
  }
  if (pending) out.push(pending.trim());
  return out.filter(Boolean);
}

/** Starts a dev server any way but `dev:agent`: `pnpm dev`, `pnpm run dev &`, `npm run dev`, `npx next dev`, … */
const STARTS_PLAIN_DEV = /\b(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?dev(?![:\w-])|\bnext\s+dev\b/;

/** What the runbook rule finds wrong in a page; empty when it holds. */
function violations(mdx: string): string[] {
  const found: string[] = [];
  for (const { lang, lines } of fences(mdx)) {
    const shell = SHELL_LANGS.has(lang);
    if (shell) {
      for (const line of lines) {
        if (/localhost:3000|127\.0\.0\.1:3000|:3000 is free/.test(line)) found.push(`hardcodes the port: ${line}`);
      }
    }
    // Every fence: a `text` fence an agent copies from is as much a step as a bash one.
    for (const cmd of commands(lines)) {
      if (shell && STARTS_PLAIN_DEV.test(cmd)) found.push(`starts a dev server without dev:agent: ${cmd}`);
      for (const part of cmd.split(/&&|\|\||;|\|/)) {
        if (/\b(?:curl|wget)\b/.test(part) && !/"\$\{?(?:BASE|URL)\b/.test(part)) {
          found.push(`an HTTP call that does not target "$BASE" (or the deploy/poll "$URL"): ${part.trim()}`);
        }
      }
    }
  }
  return found;
}

describe('agent runbooks start the dev server like the rules files', () => {
  it.each(AGENT_RUNBOOKS)('%s: no step assumes port 3000, starts a plain dev server, or calls past $BASE', (rel) => {
    const page = read(rel);
    expect(shellLines(page).length, `${rel} has shell blocks`).toBeGreaterThan(0);
    expect(violations(page), rel).toEqual([]);
  });

  it('the runbook rule catches every way a step can go wrong, and passes the right ones', () => {
    // Guards violations(): a rule that never fires would pass the pages vacuously.
    const fence = (lang: string, body: string) => `Intro.\n\n   \`\`\`${lang}\n${body}\n   \`\`\`\n`;
    const BAD: Record<string, string> = {
      'bare pnpm dev': fence('bash', 'pnpm dev &'),
      'pnpm run dev': fence('bash', 'pnpm run dev &'),
      'npm run dev': fence('sh', 'npm run dev'),
      'npx next dev': fence('bash', 'npx next dev &'),
      'yarn dev in a zsh fence': fence('zsh', 'yarn dev'),
      'port 3000 in a comment': fence('bash', '# the server is on localhost:3000'),
      'curl in a text fence': fence('text', 'curl -s localhost:3000/en'),
      wget: fence('bash', 'wget -qO- http://localhost:3001/en'),
      '$BASE only in the comment': fence('bash', 'curl -s http://localhost:3001/  # not "$BASE"'),
      'second curl of a pipeline': fence('bash', 'curl -s "$BASE/en" | curl -s http://localhost:3001/'),
      'continued curl without $BASE': fence('bash', 'curl -s -X POST \\\n  -H "Accept: */*" \\\n  http://localhost:3001/api'),
    };
    for (const [name, mdx] of Object.entries(BAD)) expect(violations(mdx), name).not.toEqual([]);
    const GOOD: Record<string, string> = {
      'pnpm dev:agent': fence('bash', 'pnpm dev:agent > /tmp/cartwright-dev.log 2>&1 &'),
      '"next dev" in a comment': fence('bash', 'SERVER_PID=$(cat .cartwright/dev-pid)  # the next dev an earlier call started'),
      'continued curl, $BASE on the next line': fence('bash', 'curl -s -X POST \\\n  "$BASE/api/v1/tools/features.set" \\\n  -d \'{}\''),
      'the CLI output quoted in a text fence': fence('text', '  pnpm dev                # http://localhost:3000/en'),
      'the deploy URL': fence('bash', 'curl -sI "$URL/" | grep -i location'),
    };
    for (const [name, mdx] of Object.entries(GOOD)) expect(violations(mdx), name).toEqual([]);
  });

  it('the quick start never gives a port-3000 URL as a fact, anywhere on the page', () => {
    // "Never assume `localhost:3000`" (the rules files' own words) may stay; a URL may not.
    expect(read(QUICK_START)).not.toMatch(/https?:\/\/(localhost|127\.0\.0\.1):3000/);
  });

  it('the quick start names the same script, file and rules section as the CLI agent block', () => {
    const page = read(QUICK_START);
    expect(page).toContain(`pnpm ${cliConstant('DEV_AGENT_SCRIPT')}`);
    expect(page).toContain(cliConstant('DEV_URL_FILE'));
    expect(page).toContain(cliConstant('AGENT_RULES_SECTION'));
  });

  it("the quick start's start block is the engine's: PID reuse, a bounded poll, BASE from dev-url before its first use", () => {
    const shell = shellLines(read(QUICK_START)).join('\n');
    // Each statement of the engine's block must be a whole line of its own, in
    // the engine's order. A substring check is not enough: `kill -0 "$SERVER_PID"`
    // and `.cartwright/dev-pid` also occur in the poll's liveness line and the
    // stale-file rm, so the reuse gate itself could be dropped (`if true; then`)
    // and the page would start a second `next dev` on every call, unnoticed.
    const code = shell.split('\n').map((l) => l.replace(/\s+# .*$/, '').trim());
    const ENGINE_BLOCK = [
      // One `next dev` per project: read the PID, reuse a live server, start only when it is dead or missing.
      'SERVER_PID=$(cat .cartwright/dev-pid 2>/dev/null)',
      'if ! kill -0 "$SERVER_PID" 2>/dev/null; then',
      'rm -f .cartwright/dev-url .cartwright/dev-pid',
      'pnpm dev:agent > /tmp/cartwright-dev.log 2>&1 &',
      'DEV_PID=$!',
      'SERVER_PID=$DEV_PID',
      'fi',
      // Bounded — an agent must never wait forever, and stops at once on a server that died.
      'for i in $(seq 90); do',
      'kill -0 "$SERVER_PID" 2>/dev/null || break',
      'URL=$(cat .cartwright/dev-url 2>/dev/null) &&',
      `[ "$(curl -sL -m 60 -o /dev/null -w '%{http_code}' "$URL")" = 200 ] && break`,
      // Paced: without it the 90 tries are spent in under a second on a server that answers no-200 at once.
      'sleep 2',
      'done',
      // Read after the loop, so it is the URL the server that answered wrote.
      "BASE=$(sed -E 's#^(https?://[^/]+).*#\\1#' .cartwright/dev-url 2>/dev/null)",
    ];
    let at = -1;
    for (const stmt of ENGINE_BLOCK) {
      const next = code.indexOf(stmt, at + 1);
      expect(next, `the start block is missing, or reorders, the engine line: ${stmt}`).toBeGreaterThan(at);
      at = next;
    }
    const define = shell.indexOf("BASE=$(sed -E 's#^(https?://[^/]+).*#\\1#' .cartwright/dev-url");
    expect(define, 'BASE is derived from .cartwright/dev-url').toBeGreaterThan(-1);
    expect(define, 'BASE is defined before the first step uses it').toBeLessThan(shell.indexOf('"$BASE'));
  });

  it.each(AGENT_RUNBOOKS)('%s: before its first "$BASE", the page defines it or sends the reader to the block that does', (rel) => {
    // plain-website has no start block of its own: one comment in its verify fence says to run the
    // quick start's, and that is what sets $BASE. Without it, the next line curls an empty "$BASE/".
    const page = read(rel);
    const first = page.indexOf('"$BASE');
    expect(first, `${rel} uses $BASE`).toBeGreaterThan(-1);
    // Close the fence the first use sits in, so its lines above that use count too.
    const shellBefore = shellLines(`${page.slice(0, first)}\n${'`'.repeat(3)}`).join('\n');
    expect(shellBefore, `${rel}: nothing defines $BASE, or points at the block that does, before its first use`).toMatch(
      /^\s*BASE=\$\(sed -E .* \.cartwright\/dev-url|^\s*#.*"Start the dev server" block.*sets \$BASE/m,
    );
  });

  it('the start block the other runbooks point at is where they say it is', () => {
    const quickStart = read(QUICK_START);
    expect(quickStart, 'the heading behind #start-the-dev-server-both-paths').toMatch(/^## Start the dev server \(both paths\)$/m);
    const plain = read('content/docs/getting-started/plain-website.mdx');
    expect(plain).toContain('](/docs/getting-started/ai-quick-start#start-the-dev-server-both-paths)');
  });

  it('the plain-website guide tells a person that `pnpm dev` serves on the port it prints, beside the quoted localhost:3000', () => {
    // A human line, so the shell-block rule above does not reach it: the page quotes the CLI's next
    // steps (apps/cli/src/next-steps.ts prints `# http://localhost:3000/en`), and Next moves to 3001,
    // 3002, … when 3000 is taken — what app#465 made `--start` print. Every port-3000 URL on the page
    // sits within reach of the sentence that says so.
    const page = read('content/docs/getting-started/plain-website.mdx');
    const SAYS = /`pnpm dev` serves on the port it prints — 3000, or the next free one \(3001, 3002, …\) when 3000 is taken — so open the `Local:` address it shows/;
    expect(page).toMatch(SAYS);
    const urls = [...page.matchAll(/https?:\/\/localhost:3000/g)];
    expect(urls.length, 'the page still quotes the CLI line').toBeGreaterThan(0);
    for (const m of urls) expect(page.slice(m.index!, m.index! + 600), `localhost:3000 @${m.index}`).toMatch(SAYS);
  });

  it('a quoted timing says which release it was measured on', () => {
    // The ~99 s Path B run was measured once, on engine v0.35.0 (June 2026),
    // before dev:agent existed (apps/web/app/changelog/page.tsx, v0.35.0 entry).
    // An undated figure reads as a promise about today's release.
    const page = read(QUICK_START);
    const timed = page.split('\n').filter((l) => /\b99(\s|-)?(s\b|sec|second)/.test(l));
    expect(timed.length, 'the page still quotes the run').toBeGreaterThan(0);
    for (const line of timed) expect(line, 'an undated ~99 s claim').toContain('v0.35.0');
  });
});
