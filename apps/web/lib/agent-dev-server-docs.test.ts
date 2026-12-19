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

/**
 * Shell lines as the simple commands bash runs (APP-DOCS-TEST-SHELL-QUOTING).
 *
 * A command is a line plus the lines its trailing `\` continues (see endsContinued()).
 * tokenize() reads it quote-aware, and only within this supported set:
 * - plain words, `$NAME` and `${NAME}` included;
 * - '…', inside which a `\` is literal;
 * - "…" with no command substitution inside;
 * - `\` escapes the next character, which then starts no comment and no redirection. A `\`
 *   that ends a line (an odd run of them, trailing spaces counted) continues it, inside "…" as
 *   well, and bash drops that `\`-newline pair outright, so a word runs on across it;
 * - the separators `;`, `&&`, `||`, `|`, `|&` and a lone `&`, outside quotes only. The `&` of
 *   a redirection (`2>&1`, `&>`, `<&`, with an unescaped `>` or `<`) is not one;
 * - `#` comments: a `#` outside quotes, where a word starts (the command's start, after
 *   unescaped whitespace, `;`, `&`, `|`, `(`, `)`, `<` or `>`), ends the line, and a `\` in
 *   the comment continues nothing.
 * One deliberate difference from bash: a quote still open at the end of a line that is
 * not continued closes there. A fence quoting prose ("don't …") would otherwise swallow
 * every line after the apostrophe into one string, and a bad curl below it would hide.
 *
 * Outside the set: command substitution `$(…)` (`$((…))` too) and `` `…` ``, ANSI-C `$'…'`,
 * locale `$"…"`, every `${…}` but `${NAME}`, and arithmetic `$[…]`. Their quotes do not pair
 * the way tokenize() pairs them, and a `#` inside them is no comment (zsh reads `$[ #X ]` as
 * arithmetic), so it could read a separator or the rest of the line wrongly and let a bad call through.
 * A command with any of them anywhere, in a comment, in '…' or split by a `\`-newline as
 * well, is read by plainSplit() instead, never by tokenize().
 */
function commands(lines: string[]): string[] {
  const out: string[] = [];
  let group: string[] = [];
  const flush = () => {
    if (!group.length) return;
    // As written, and as bash reads it with each `\`-newline dropped (`$\` + `(` is a `$(`).
    const text = group.join('\n');
    const unsupported = UNSUPPORTED.test(text) || UNSUPPORTED.test(text.replace(/\\\n/g, ''));
    out.push(...(unsupported ? plainSplit(group) : tokenize(group)));
    group = [];
  };
  for (const line of lines) {
    group.push(line);
    if (!endsContinued(line)) flush();
  }
  flush();
  return out;
}

/** The shell forms tokenize() does not parse; see commands(). */
const UNSUPPORTED = /\$\(|`|\$'|\$"|\$\{(?![A-Za-z_]\w*\})|\$\[/;

/** A line that ends in a `\` no other `\` escapes. `\ ` is an escaped space, so trailing spaces are kept. */
function endsContinued(line: string): boolean {
  return /(?:^|[^\\])(?:\\\\)*\\$/.test(line);
}

/** A `#` where a word starts, quote-blind: see WORD_START in tokenize(). */
const WORD_START_HASH = /(^|[\s;&|()<>])#/;

/**
 * The fallback for a command with an unsupported form: read quote-blind, it may cut a command
 * more than bash does but never less, so it can only part a call from its "$BASE" (stricter).
 * - It cuts at the separators of tokenize() wherever they stand, inside quotes and after a `\`
 *   too; only a redirection's `&` (after an unescaped `>` or `<`, or before `>`) is no cut.
 * - It cuts at every `#` where a word starts, so text after a `#` that may be a comment is
 *   still read, apart from whatever stands before it.
 * - It drops text only after a `#` that is a comment for certain (certainComment()): one where a
 *   word starts, read with each `\`-newline dropped, with no quote, backtick or `\` anywhere
 *   before it in the command, its earlier lines included, and no `(` or `{` left open before it.
 * - It joins a line to the next only when the line ends in an unescaped `\` (endsContinued())
 *   and has no `#` where a word starts, which could make that `\` part of a comment. A line it
 *   does not join is read apart; after a `#` it could not prove a comment, every later `#` of the
 *   command is unproven too, as a quote or expansion may still be open there.
 */
function plainSplit(lines: string[]): string[] {
  const out: string[] = [];
  let cmd = '';
  let unproven = false;
  for (const line of lines) {
    // cmd holds no `#` where a word starts, so the first one in the joined text is on this line.
    const text = cmd + line;
    const hash = WORD_START_HASH.exec(text);
    if (!hash && endsContinued(line)) {
      cmd = text.slice(0, -1);
      continue;
    }
    const at = hash ? hash.index + hash[1].length : -1;
    const comment = hash !== null && !unproven && certainComment(text.slice(0, at));
    out.push(comment ? text.slice(0, at) : text);
    // After a comment the line's `\` continues nothing, so the next line starts a command afresh.
    if (hash !== null && !comment) unproven = true;
    cmd = '';
  }
  if (cmd) out.push(cmd);
  return out
    .flatMap((c) => c.split(/&&|\|\||\|&|;|\||(?<!(?:^|[^\\])[<>])&(?!>)|(?<=^|[\s;&|()<>])#/))
    .map((c) => c.trim())
    .filter(Boolean);
}

/**
 * Whether a `#` after `before` (the command up to it, `\`-newlines dropped) is a comment for certain.
 * No quote, backtick or `\` may stand before it, and no `(`, `{` or `[` may be open (or closed
 * more often than opened): a `#` where a word starts inside `${X:- #}` is part of the expansion
 * in bash, and inside `$(( #X ))` or `$[ #X ]` part of the arithmetic in zsh.
 */
function certainComment(before: string): boolean {
  if (/['"`\\]/.test(before)) return false;
  const depth: Record<string, number> = { '(': 0, '{': 0, '[': 0 };
  const opener: Record<string, string> = { ')': '(', '}': '{', ']': '[' };
  for (const c of before) {
    if (c in depth) depth[c]++;
    else if (c in opener && --depth[opener[c]] < 0) return false;
  }
  return Object.values(depth).every((d) => d === 0);
}

/** A command in the supported set (see commands()) as the simple commands bash runs. */
function tokenize(lines: string[]): string[] {
  /** The characters after which a word starts (and so a `#` starts a comment). */
  const WORD_START = /[\s;&|()<>]/;
  const out: string[] = [];
  let cur = '';
  let quote: "'" | '"' | null = null;
  // Read outside quotes: the last character, unescaped (null after an escape or a quote), and
  // whether a word starts at the next one. A `\`-newline leaves both as they were.
  let prev: string | null = null;
  let wordStart = true;
  const cut = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  };
  for (const line of lines) {
    let continued = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quote) {
        if (c === quote) quote = null;
        else if (c === '\\' && quote === '"') {
          // A `\` that ends the line continues it inside "…" too; the quote stays open.
          if (i === line.length - 1) {
            continued = true;
            break;
          }
          cur += c + line[++i];
          continue;
        }
        cur += c;
        continue;
      }
      if (c === '\\') {
        if (i === line.length - 1) {
          continued = true;
          break;
        }
        cur += c + line[++i];
        prev = null;
        wordStart = false;
        continue;
      }
      if (c === "'" || c === '"') {
        quote = c;
        cur += c;
        prev = null;
        wordStart = false;
        continue;
      }
      if (c === '#' && wordStart) break;
      const before = prev;
      prev = c;
      wordStart = WORD_START.test(c);
      if (c === ';') {
        cut();
        continue;
      }
      if (c === '|') {
        if (line[i + 1] === '|' || line[i + 1] === '&') i++;
        cut();
        continue;
      }
      if (c === '&') {
        if (line[i + 1] === '&') {
          i++;
          cut();
          continue;
        }
        if (line[i + 1] === '>' || before === '>' || before === '<') {
          cur += c;
          continue;
        }
        cut();
        continue;
      }
      cur += c;
    }
    // Bash drops a `\`-newline pair outright, inside "…" and outside: the next line runs on.
    if (continued) continue;
    quote = null;
    prev = null;
    wordStart = true;
    cut();
  }
  cut();
  return out;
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
      if (/\b(?:curl|wget)\b/.test(cmd) && !/"\$\{?(?:BASE|URL)\b/.test(cmd)) {
        found.push(`an HTTP call that does not target "$BASE" (or the deploy/poll "$URL"): ${cmd}`);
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
      // APP-DOCS-TEST-SHELL-QUOTING, one case per separator of the supported set (see commands()).
      'second curl after ;': fence('bash', 'curl -s "$BASE/en"; curl -s http://localhost:3001/'),
      'second curl after &&': fence('bash', 'curl -s "$BASE/en" && curl -s http://localhost:3001/'),
      'second curl after ||': fence('bash', 'curl -s "$BASE/en" || curl -s http://localhost:3001/'),
      'second curl after |&': fence('bash', 'curl -s "$BASE/en" |& curl -s http://localhost:3001/'),
      'second curl after a lone &': fence('bash', 'curl -s "$BASE/en" & curl -s http://localhost:3001/'),
      'curl after a backgrounded dev:agent': fence('bash', 'pnpm dev:agent > /tmp/cartwright-dev.log 2>&1 & curl -s http://localhost:3001/'),
      'curl after a quoted #': fence('bash', 'echo "step #1"; curl -s http://localhost:3001/'),
      'an apostrophe in prose does not swallow the lines after it': fence(
        'text',
        "It's two calls:\ncurl -s \"$BASE/en\"; curl -s http://localhost:3001/",
      ),
      // Inside '…' a line-final `\` is literal and continues nothing, so the quote still open there closes at the
      // end of the line like any other (the deliberate difference from bash, see commands()).
      "a '…' open at a line-final \\ does not swallow the next line": fence(
        'text',
        "It's a \\\ncurl -s \"$BASE/en\"; curl -s http://localhost:3001/",
      ),
      // A `\` that ends a line inside "…" continues it (bash drops the pair): the quote stays open, so the
      // `"` that closes it on the next line is not read as an opening one that hides the separators after it.
      'a quote continued across lines does not hide a bad curl': fence(
        'bash',
        'echo "hello \\\nworld" && curl -s "$BASE/en" && curl -s http://localhost:3001/',
      ),
      // Outside quotes a `\` escapes the next character, so `\"` opens no quote that would swallow the `;`.
      'an escaped " outside quotes does not hide a bad curl': fence('bash', 'curl -s "$BASE/en" \\"; curl -s http://localhost:3001/'),
      // Inside '…' a `\` is literal, so `'a\'` is closed and the `;` after it still cuts.
      "a \\ inside '…' does not keep the quote open": fence('bash', "curl -s \"$BASE/en\" -d 'a\\'; curl -s http://localhost:3001/"),
      // Outside the supported set. Read quote-aware, each of these pairs its quotes wrong and swallows
      // the `;`, so the bad curl would pass; the quote-blind fallback cuts there.
      'a "$(…)" with a quote inside': fence('bash', 'curl -s "$BASE/en" -d "$(printf \'"\')"; curl -s http://localhost:3001/'),
      "an ANSI-C $'…' with an escaped quote": fence('bash', "curl -s \"$BASE/en\" -d $'it\\'s'; curl -s http://localhost:3001/"),
      'a "`…`" with a quote inside': fence('bash', 'curl -s "$BASE/en" -d "`printf \'"\'`"; curl -s http://localhost:3001/'),
      // The fallback drops no comment where a quote or `\` stands before the `#` in the command; it cuts there instead.
      'fallback: a quoted # hides nothing': fence('bash', 'X=$(date) && echo " #"; curl -s http://localhost:3001/'),
      'fallback: an escaped space before # hides nothing': fence('bash', 'X=$(date) \\ #; curl -s http://localhost:3001/'),
      'fallback: a lone & still cuts': fence('bash', 'curl -s "$BASE/en" -d "$(true)" & curl -s http://localhost:3001/'),
      // An escaped character is part of a word: no `#` after it starts a comment, no `&` after `\>` or `\<` is a redirection.
      'an escaped | before # starts no comment': fence('bash', String.raw`curl -s "$BASE/en" -d a\|#b; curl -s http://localhost:3001/`),
      'an escaped space before # starts no comment': fence('bash', String.raw`echo "$BASE" \ #; curl -s http://localhost:3001/`),
      'an escaped > before & is no redirection': fence('bash', String.raw`echo "$BASE" \>& curl -s http://localhost:3001/`),
      'an escaped < before & is no redirection': fence('bash', String.raw`echo "$BASE" \<& curl -s http://localhost:3001/`),
      // So is a quoted one: a closing quote leaves the word going, and a quoted `>` is no redirection.
      'a # straight after a closing quote starts no comment': fence('bash', 'echo "$BASE"#; curl -s http://localhost:3001/'),
      'a quoted > before & is no redirection': fence('bash', 'echo "$BASE" ">"& curl -s http://localhost:3001/'),
      // After `>` and its target, quoted or escaped, an `&` is a separator again.
      'a quoted redirection target before &': fence('bash', 'echo "$BASE" >"x"& curl -s http://localhost:3001/'),
      'an escaped redirection target before &': fence('bash', String.raw`echo "$BASE" >\x& curl -s http://localhost:3001/`),
      // A line continues only on an unescaped `\` at its very end, and bash drops that `\`-newline outright.
      'a \\ then a space at the end of a line continues nothing': fence('bash', 'echo "$BASE" \\ \ncurl -s http://localhost:3001/'),
      'a # mid-word on a continued line starts no comment': fence('bash', 'echo "$BASE"\\\n#; curl -s http://localhost:3001/'),
      'a word continued across lines stays one word': fence('bash', 'cu\\\nrl -s http://localhost:3001/'),
      // An unsupported form is found when it is nested or split by a `\`-newline, too.
      'a nested ${…} with a quote inside': fence('bash', 'curl -s "$BASE" -d "${X:-${Y}"a\'b"}"; curl -s http://localhost:3001/'),
      'a "$(…)" split by a \\-newline': fence('bash', 'curl -s "$BASE" -d "$\\\n(printf \'"\')"; curl -s http://localhost:3001/'),
      // The fallback only cuts: the text after a `#` it cannot prove a comment is read apart from what came before.
      'fallback: a "$BASE" after a # lends itself to no call': fence(
        'bash',
        'curl -H "Accept: application/json" http://localhost:3001/ # use "$BASE" ($(date))',
      ),
      'fallback: a # in a quote opened on the line before hides nothing': fence(
        'bash',
        'X=$(date) && echo "hello \\\n #1"; curl -s http://localhost:3001/',
      ),
      'fallback: a \\ that ends a comment continues nothing': fence('bash', 'echo "$BASE" # note \\\ncurl -s http://localhost:3001/ -d "$(date)"'),
      'fallback: a \\ that ends a maybe-comment joins no "$BASE" to the next line': fence(
        'bash',
        'echo "x" # see "$BASE" \\\ncurl -s http://localhost:3001/ -d "$(date)"',
      ),
      'fallback: a \\ then a space at the end of a line continues nothing': fence('bash', 'echo "$BASE" "$(true)" \\ \ncurl -s http://localhost:3001/'),
      'fallback: a word continued across lines stays one word': fence('bash', 'cu\\\nrl -s http://localhost:3001/ -d "$(date)"'),
      'fallback: an escaped \\ at the end of a line continues nothing': fence('bash', 'echo "$BASE" "$(true)" \\\\\ncurl -s http://localhost:3001/'),
      'fallback: an escaped > before & still cuts': fence('bash', String.raw`curl -s "$BASE/en" -d "$(true)" \>& curl -s http://localhost:3001/`),
      // A `#` is a comment for certain only outside every `${…}`, `$((…))` and `$[…]` (certainComment()).
      'fallback: a # inside ${…} hides nothing': fence('bash', 'echo ${X:- #}; curl -s http://localhost:3001/'),
      'fallback: a ;# inside ${…} hides nothing': fence('bash', 'echo ${X:-;#}; curl -s http://localhost:3001/'),
      'fallback: a # inside a ${…} after a stray } hides nothing': fence('bash', 'echo ${X:-}} ${Y:- #}; curl -s http://localhost:3001/'),
      'fallback: a # inside $((…)) hides nothing': fence('zsh', 'X=a; echo $(( #X )); curl -s http://localhost:3001/'),
      'fallback: a # inside $[…] hides nothing': fence('zsh', 'X=a; echo $[ #X ]; curl -s http://localhost:3001/'),
      // Word starts are read with each `\`-newline dropped, and a `#` left unproven leaves every later one unproven.
      'fallback: a # mid-word on a continued line starts no comment': fence('bash', 'echo $(date)x\\\n#; curl -s http://localhost:3001/'),
      'fallback: a quote open across a line with a # hides nothing': fence(
        'bash',
        'echo "$(date)" " #1 \\\n #2"; curl -s http://localhost:3001/',
      ),
    };
    for (const [name, mdx] of Object.entries(BAD)) expect(violations(mdx), name).not.toEqual([]);
    const GOOD: Record<string, string> = {
      'pnpm dev:agent': fence('bash', 'pnpm dev:agent > /tmp/cartwright-dev.log 2>&1 &'),
      '"next dev" in a comment': fence('bash', 'SERVER_PID=$(cat .cartwright/dev-pid)  # the next dev an earlier call started'),
      'continued curl, $BASE on the next line': fence('bash', 'curl -s -X POST \\\n  "$BASE/api/v1/tools/features.set" \\\n  -d \'{}\''),
      'the CLI output quoted in a text fence': fence('text', '  pnpm dev                # http://localhost:3000/en'),
      'the deploy URL': fence('bash', 'curl -sI "$URL/" | grep -i location'),
      // Separators and `#` inside quotes, and the `&` of a redirection, do not cut the call from its "$BASE".
      'a ; inside single quotes': fence('bash', 'curl -s -d \'a=1;b=2\' "$BASE/api"'),
      'a | inside double quotes': fence('bash', 'curl -s -H "X-Pick: a|b" "$BASE/api"'),
      'a # inside double quotes': fence('bash', 'curl -s -H "X-Note: a #b" "$BASE/api"'),
      '2>&1 before the URL': fence('bash', 'curl -s -o /dev/null 2>&1 "$BASE/en"'),
      '&> before the URL': fence('bash', 'curl -s &>/dev/null "$BASE/en"'),
      '<& before the URL': fence('bash', 'curl -s 0<&- "$BASE/en"'),
      // A word starts after ; & and | as well as after a space, so a `#` there starts a comment.
      'a # straight after ; & or | is a comment': fence(
        'bash',
        'curl -s "$BASE/en";# curl -s http://localhost:3001/\ncurl -s "$BASE/en" &# curl -s http://localhost:3001/\ncurl -s "$BASE/en" |# curl -s http://localhost:3001/\ncat',
      ),
      'a $# is no comment': fence('bash', 'curl -s -d n=$# "$BASE/api"'),
      'a quoted header continued onto the next line': fence('bash', 'curl -s -H "X-Note: hello \\\nworld" "$BASE/api"'),
      // A word starts after `(`, `)`, `<` and `>` too.
      'a # straight after ) is a comment': fence('bash', '(curl -s "$BASE/en")# then pnpm dev'),
      // A line not continued ends any word: the quote left open by `'it\` closes there, and the next line's `#` is a comment.
      "a # that starts the line after an open '…' is a comment": fence('bash', "echo 'it\\\n# then pnpm dev"),
      'fallback: a # straight after ; is a comment': fence('bash', 'X=$(date);# curl -s http://localhost:3001/'),
      // The fallback: a redirection's `&` does not cut, and a command keeps its `\`-continued lines together
      // when only a later line carries the unsupported form.
      'fallback: 2>&1, &> and <& before the URL': fence('bash', 'curl -s 2>&1 &>/dev/null 0<&- -d "$(true)" "$BASE/en"'),
      'fallback: the unsupported form on a continued line': fence('bash', 'curl -s -X POST \\\n  "$BASE/api" -d "$(cat body.json)"'),
    };
    for (const [name, mdx] of Object.entries(GOOD)) expect(violations(mdx), name).toEqual([]);
  });

  it.each([
    ['$(…)', '$(date)'],
    ['$((…))', '$((1 + 1))'],
    ['`…`', '`date`'],
    ["$'…'", "$'x'"],
    ['$"…"', '$"x"'],
    ['$[…]', '$[1 + 1]'],
    ['a ${…} with a quote inside', '${X:-"y"}'],
    ['a ${…} other than ${NAME}', '${X:-y}'],
  ])('a command with %s is read by the quote-blind fallback, not the tokenizer', (_form, word) => {
    // The `;` inside "a;b" cuts only in the fallback, so the split shows which reader ran.
    expect(commands([`curl -s "$BASE/api" -d "a;b" ${word}`])).toEqual(['curl -s "$BASE/api" -d "a', `b" ${word}`]);
    // In a comment or inside '…' the form still sends the whole command to the fallback (which cuts at a
    // `#` that has a quote before it, and keeps the text after it).
    expect(commands([`curl -d 'a;b' "$BASE/api"  # ${word}`])).toEqual([`curl -d 'a`, `b' "$BASE/api"`, word]);
    expect(commands([`curl -d 'a;b ${word}' "$BASE/api"`])).toEqual([`curl -d 'a`, `b ${word}' "$BASE/api"`]);
    // On a `\`-continued line it takes the whole command with it.
    expect(commands(['curl -d "a;b" \\', `  "$BASE/api" ${word}`])).toEqual(['curl -d "a', `b"   "$BASE/api" ${word}`]);
  });

  it('a command in the supported set is read by the tokenizer', () => {
    // The counterpart of the test above: without an unsupported form the quoted `;` does not cut.
    expect(commands(['curl -s "$BASE/api" -d "a;b" ${BASE}'])).toEqual(['curl -s "$BASE/api" -d "a;b" ${BASE}']);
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
