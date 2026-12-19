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
 * A command is a line plus the lines its trailing `\` continues (see endsContinued()). The
 * reader models a small set of shell forms with certainty and refuses the rest: a command with
 * a form outside the set is returned as unsupported, never guessed through. The set:
 * - plain words, `$NAME` and `${NAME}`. Only a space or a tab breaks a word;
 * - '…' closed on its own line, inside which a `\` is literal;
 * - "…" closed on its own line, inside which a `\` escapes the next character;
 * - `$(…)` closed on its own line, outside quotes or inside "…", with no `case` and no word-start
 *   `#` inside it. Each simple command inside it is read as a command of its own;
 * - outside quotes, `\` escapes the next character, which then starts no comment and no
 *   redirection. A `\` that ends a line right after an unescaped space or tab continues it;
 * - the separators `;`, `&&`, `||`, `|`, `|&` and a lone `&`, outside quotes. The `&` of a
 *   redirection (`2>&1`, `&>`, `<&`) and the `|` of `>|` are none;
 * - a `#` where a word starts (at the command's start, or after an unescaped space, tab, `;`,
 *   `&`, `|`, `<` or `>`), outside quotes and outside `$(…)`: a comment to the end of the line,
 *   whose `\` continues nothing.
 * Unsupported: UNQUOTED (QUOTED inside "…"); any unquoted `(` or `)` that is not one end of a
 * `$(`…`)` pair, anywhere (a subshell, `f()`, `case`, `[[ =~ ( ]]`, extglob `@(…)`, a zsh glob
 * qualifier `*(…)`); any whitespace but a space or a tab anywhere on a line (NBSP, VT, FF, CR:
 * bash reads them as word characters); a quote or `$(…)` still open at the end of a line; a `\`
 * that continues a line in a word; and a `case` or a word-start `#` inside `$(…)`.
 */
function commands(lines: string[]): { cmds: string[]; unsupported: string[] } {
  const cmds: string[] = [];
  const unsupported: string[] = [];
  let group: string[] = [];
  const flush = () => {
    if (!group.length) return;
    const read = tokenize(group);
    if (read) cmds.push(...read);
    else unsupported.push(group.join('\n'));
    group = [];
  };
  for (const line of lines) {
    group.push(line);
    if (!endsContinued(line)) flush();
  }
  flush();
  return { cmds, unsupported };
}

/**
 * The forms the reader does not model, where they start (an unquoted `(` is refused on its own,
 * see tokenize()): `$[`, every `${…}` but `${NAME}`, `` ` ``, `$'…'`, `$"…"`, here-docs `<<`, `[[`
 * and a subscript `name[`. Inside most of them a word-start `#` is no comment, or quotes pair otherwise.
 */
const UNQUOTED = /\$\[|\$\{(?![A-Za-z_]\w*\})|`|\$['"]|<<|\[\[|\w\[/y;
/** The ones that stay live inside "…" (`$((` is a `$(` whose first character is an unquoted `(`). */
const QUOTED = /\$\[|\$\{(?![A-Za-z_]\w*\})|`/y;
/** Sticky: whether `re` matches at `at` in `line`. */
const at = (re: RegExp, line: string, i: number) => ((re.lastIndex = i), re.test(line));

/** A line that ends in a `\` no other `\` escapes. `\ ` is an escaped space, so trailing spaces are kept. */
function endsContinued(line: string): boolean {
  return /(?:^|[^\\])(?:\\\\)*\\$/.test(line);
}

/** A command (see commands()) as the simple commands bash runs, or null when it leaves the set. */
function tokenize(lines: string[]): string[] | null {
  if (lines.some((l) => /[^\S \t]/.test(l))) return null;
  /** The characters after which a word starts (and so a `#` starts a comment). */
  const WORD_START = /[ \t;&|<>]/;
  type Frame = { cur: string; prev: string | null; wordStart: boolean };
  const frame = (): Frame => ({ cur: '', prev: null, wordStart: true });
  // The command, then one Frame per open `$(…)` and one '"' per open "…", innermost last.
  const stack: (Frame | '"')[] = [frame()];
  const cmd = (): Frame => {
    for (let k = stack.length - 1; ; k--) if (stack[k] !== '"') return stack[k] as Frame;
  };
  const out: string[] = [];
  const cut = (f: Frame) => {
    if (f.cur.trim()) out.push(f.cur.trim());
    f.cur = '';
  };
  for (const line of lines) {
    let continued = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      const f = cmd();
      const quoted = stack[stack.length - 1] === '"';
      if (at(quoted ? QUOTED : UNQUOTED, line, i)) return null;
      if (c === '$' && line[i + 1] === '(') {
        f.cur += '$()';
        i++;
        f.prev = null;
        f.wordStart = false;
        stack.push(frame());
        continue;
      }
      if (quoted) {
        if (c === '"') stack.pop();
        else if (c === '\\') {
          // At the end of a line this leaves the quote open, which the end of the line refuses.
          f.cur += line.slice(i, i + 2);
          i++;
          continue;
        }
        f.cur += c;
        continue;
      }
      const inner = stack.length > 1;
      if (c === '\\') {
        if (i === line.length - 1) {
          if (inner || (f.prev !== ' ' && f.prev !== '\t')) return null;
          continued = true;
          break;
        }
        f.cur += c + line[++i];
        f.prev = null;
        f.wordStart = false;
        continue;
      }
      if (c === "'" || c === '"') {
        const end = c === "'" ? line.indexOf("'", i + 1) : i;
        if (end < 0) return null;
        if (c === '"') stack.push('"');
        f.cur += line.slice(i, end + 1);
        i = end;
        f.prev = null;
        f.wordStart = false;
        continue;
      }
      // Inside `$(…)` the comment hides its `)`, which the end of the line refuses.
      if (c === '#' && f.wordStart) break;
      // Only `$(` opens a `(`. Inside `$(…)` a case pattern's `)` would close it early (and, in
      // "$(…)", leave the rest quoted), so `case` is refused there; at top level its `)` is.
      if (c === '(' || (inner && f.wordStart && at(/case(?![\w-])/y, line, i))) return null;
      if (c === ')') {
        if (!inner) return null;
        cut(f);
        stack.pop();
        const outer = cmd();
        outer.prev = null;
        outer.wordStart = false;
        continue;
      }
      const before = f.prev;
      f.prev = c;
      f.wordStart = WORD_START.test(c);
      if (c === ';') {
        cut(f);
        continue;
      }
      if (c === '|') {
        if (before === '>') {
          f.cur += c;
          continue;
        }
        if (line[i + 1] === '|' || line[i + 1] === '&') i++;
        cut(f);
        continue;
      }
      if (c === '&') {
        if (line[i + 1] === '&') {
          i++;
          cut(f);
          continue;
        }
        if (line[i + 1] === '>' || before === '>' || before === '<') {
          f.cur += c;
          continue;
        }
        cut(f);
        continue;
      }
      f.cur += c;
    }
    // A `\`-newline is dropped: the next line runs on, after the space or tab before the `\`.
    if (continued) continue;
    if (stack.length > 1) return null;
    const top = stack[0] as Frame;
    cut(top);
    top.prev = null;
    top.wordStart = true;
  }
  cut(stack[0] as Frame);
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
    const { cmds, unsupported } = commands(lines);
    // A shell fence refuses what the reader does not model; any other fence only where a call is at stake.
    for (const text of unsupported) {
      if (shell || /\b(?:curl|wget)\b/.test(text.replace(/\\\n/g, ''))) found.push(`unsupported shell form in a runbook fence: ${text}`);
    }
    for (const cmd of cmds) {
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
      // One case per separator of the supported set (see commands()).
      'second curl after ;': fence('bash', 'curl -s "$BASE/en"; curl -s http://localhost:3001/'),
      'second curl after &&': fence('bash', 'curl -s "$BASE/en" && curl -s http://localhost:3001/'),
      'second curl after ||': fence('bash', 'curl -s "$BASE/en" || curl -s http://localhost:3001/'),
      'second curl after |&': fence('bash', 'curl -s "$BASE/en" |& curl -s http://localhost:3001/'),
      'second curl after a lone &': fence('bash', 'curl -s "$BASE/en" & curl -s http://localhost:3001/'),
      'curl after a backgrounded dev:agent': fence('bash', 'pnpm dev:agent > /tmp/cartwright-dev.log 2>&1 & curl -s http://localhost:3001/'),
      'curl after a quoted #': fence('bash', 'echo "step #1"; curl -s http://localhost:3001/'),
      // Escapes and quotes: a `\"` opens no quote, a `\` inside '…' closes nothing early, an escaped or
      // quoted character is part of a word (no comment after it, no redirection `&` after `\>`, `\<`, ">").
      'an escaped " outside quotes does not hide a bad curl': fence('bash', 'curl -s "$BASE/en" \\"; curl -s http://localhost:3001/'),
      "a \\ inside '…' does not keep the quote open": fence('bash', "curl -s \"$BASE/en\" -d 'a\\'; curl -s http://localhost:3001/"),
      'an escaped | before # starts no comment': fence('bash', String.raw`curl -s "$BASE/en" -d a\|#b; curl -s http://localhost:3001/`),
      'an escaped space before # starts no comment': fence('bash', String.raw`echo "$BASE" \ #; curl -s http://localhost:3001/`),
      'an escaped > before & is no redirection': fence('bash', String.raw`echo "$BASE" \>& curl -s http://localhost:3001/`),
      'an escaped < before & is no redirection': fence('bash', String.raw`echo "$BASE" \<& curl -s http://localhost:3001/`),
      'a # straight after a closing quote starts no comment': fence('bash', 'echo "$BASE"#; curl -s http://localhost:3001/'),
      'a quoted > before & is no redirection': fence('bash', 'echo "$BASE" ">"& curl -s http://localhost:3001/'),
      'a quoted redirection target before &': fence('bash', 'echo "$BASE" >"x"& curl -s http://localhost:3001/'),
      'an escaped redirection target before &': fence('bash', String.raw`echo "$BASE" >\x& curl -s http://localhost:3001/`),
      // Continuation: only an unescaped `\` at the very end of a line, and only after a space or tab.
      'a \\ then a space at the end of a line continues nothing': fence('bash', 'echo "$BASE" \\ \ncurl -s http://localhost:3001/'),
      'an escaped \\ at the end of a line continues nothing': fence('bash', 'echo "$BASE" \\\\\ncurl -s http://localhost:3001/'),
      'a \\ that ends a comment continues nothing': fence('bash', 'echo "$BASE" # note \\\ncurl -s http://localhost:3001/'),
      // `$(…)`: each simple command inside it is a command of its own, and its "$BASE" lends itself to no other.
      'a bad curl inside $(…)': fence('bash', 'X="$(curl -s http://localhost:3001/)"; echo "$BASE"'),
      'a bad curl after ; inside $(…)': fence('bash', 'X="$(curl -s http://localhost:3001/; echo "$BASE")"'),
      'a "$BASE" inside $(…) lends itself to no outer curl': fence('bash', 'curl -s http://localhost:3001/ -d "$(echo "$BASE")"'),
      'a case pattern inside "$(…)"': fence('bash', 'curl "$BASE" -d "$(case x in a) curl -s http://localhost:3001/;; esac)"'),
      'a "$(…)" with a quote inside': fence('bash', 'curl -s "$BASE/en" -d "$(printf \'"\')"; curl -s http://localhost:3001/'),
      'a # after $(…) starts no comment': fence('bash', 'echo $(date)#; curl -s http://localhost:3001/'),
      'a lone & after $(…) still cuts': fence('bash', 'curl -s "$BASE/en" -d "$(true)" & curl -s http://localhost:3001/'),
      // Every trigger the earlier rounds found, now refused as unsupported (see UNSUPPORTED_TEXT and tokenize()).
      "an apostrophe in prose": fence('text', "It's two calls:\ncurl -s \"$BASE/en\"; curl -s http://localhost:3001/"),
      "a '…' open at a line-final \\": fence('text', "It's a \\\ncurl -s \"$BASE/en\"; curl -s http://localhost:3001/"),
      'a "…" continued across lines': fence('bash', 'echo "hello \\\nworld" && curl -s "$BASE/en" && curl -s http://localhost:3001/'),
      "a # on the line after an open '…'": fence('bash', "echo 'it\\\n# then pnpm dev"),
      'a word continued across lines': fence('bash', 'cu\\\nrl -s http://localhost:3001/'),
      'a # mid-word on a continued line': fence('bash', 'echo "$BASE"\\\n#; curl -s http://localhost:3001/'),
      "an ANSI-C $'…' with an escaped quote": fence('bash', "curl -s \"$BASE/en\" -d $'it\\'s'; curl -s http://localhost:3001/"),
      'a "`…`" with a quote inside': fence('bash', 'curl -s "$BASE/en" -d "`printf \'"\'`"; curl -s http://localhost:3001/'),
      'a nested ${…} with a quote inside': fence('bash', 'curl -s "$BASE" -d "${X:-${Y}"a\'b"}"; curl -s http://localhost:3001/'),
      'a "$(…)" split by a \\-newline': fence('bash', 'curl -s "$BASE" -d "$\\\n(printf \'"\')"; curl -s http://localhost:3001/'),
      'a # inside ${…}': fence('bash', 'echo ${X:- #}; curl -s http://localhost:3001/'),
      'a # inside $((…))': fence('zsh', 'X=a; echo $(( #X )); curl -s http://localhost:3001/'),
      'a # inside $[…]': fence('zsh', 'X=a; echo $[ #X ]; curl -s http://localhost:3001/'),
      'a } inside $(…) inside ${…}': fence('bash', 'echo ${X:-$(echo }) # }; curl -s http://localhost:3001/'),
      'a ] inside $(…) inside $[…]': fence('zsh', 'echo $[ $(echo ]) # ]; curl -s http://localhost:3001/'),
      'a # inside a bare ((…))': fence('zsh', 'X=a; (( #X )); curl -s http://localhost:3001/'),
      'a # inside a bare ((…)) before ||': fence('bash', '(( # )) || curl -s http://localhost:3001/'),
      'a # inside a subscript': fence('bash', 'declare -A a; a[ # ]=1; curl -s http://localhost:3001/'),
      'an NBSP before #': fence('bash', 'echo "$BASE" #; curl -s http://localhost:3001/'),
      'a VT before #': fence('bash', 'echo "$BASE"\v#; curl -s http://localhost:3001/'),
      // The old fallback's triggers, each beside a $(…) or ${…} (the forms that used to send a command there).
      'a quoted # beside a $(…)': fence('bash', 'X=$(date) && echo " #"; curl -s http://localhost:3001/'),
      'an escaped space before # beside a $(…)': fence('bash', 'X=$(date) \\ #; curl -s http://localhost:3001/'),
      'a "$BASE" after a # beside a $(…)': fence('bash', 'curl -H "Accept: application/json" http://localhost:3001/ # use "$BASE" ($(date))'),
      'a \\ that ends a comment beside a $(…)': fence('bash', 'echo "$BASE" # note \\\ncurl -s http://localhost:3001/ -d "$(date)"'),
      'a \\ that ends a comment with "$BASE" beside a $(…)': fence('bash', 'echo "x" # see "$BASE" \\\ncurl -s http://localhost:3001/ -d "$(date)"'),
      'a \\ then a space at the end of a line beside a $(…)': fence('bash', 'echo "$BASE" "$(true)" \\ \ncurl -s http://localhost:3001/'),
      'a word continued across lines beside a $(…)': fence('bash', 'cu\\\nrl -s http://localhost:3001/ -d "$(date)"'),
      'an escaped \\ at the end of a line beside a $(…)': fence('bash', 'echo "$BASE" "$(true)" \\\\\ncurl -s http://localhost:3001/'),
      'an escaped > before & beside a $(…)': fence('bash', String.raw`curl -s "$BASE/en" -d "$(true)" \>& curl -s http://localhost:3001/`),
      'a ;# inside ${…}': fence('bash', 'echo ${X:-;#}; curl -s http://localhost:3001/'),
      // Any unquoted ( or ) but the ends of a $(…) (APP-DOCS-TEST-SHELL-QUOTING R5).
      'a top-level case with a "$BASE" pattern': fence('bash', 'case "$BASE" in "$BASE") curl -s http://localhost:3001/;; esac'),
      'a # inside [[ =~ (…) ]]': fence('bash', '[[ x =~ (#) ]] && curl -s http://localhost:3001/'),
      'a # inside an extglob @(…)': fence('bash', 'ls @(a|#); curl -s http://localhost:3001/'),
      'a # inside a zsh glob qualifier': fence('zsh', 'ls *(#q.); curl -s http://localhost:3001/'),
      'a # straight after a subshell )': fence('bash', '(curl -s "$BASE/en")# then pnpm dev'),
      'a curl split mid-word in a text fence': fence('text', 'cu\\\nrl -s http://localhost:3001/'),
      'a # inside a ${…} after a stray }': fence('bash', 'echo ${X:-}} ${Y:- #}; curl -s http://localhost:3001/'),
      'a # mid-word on a continued line after a $(…)': fence('bash', 'echo $(date)x\\\n#; curl -s http://localhost:3001/'),
      'a quote open across a line with a # beside a $(…)': fence('bash', 'echo "$(date)" " #1 \\\n #2"; curl -s http://localhost:3001/'),
      'a # in a "…" opened on the line before': fence('bash', 'X=$(date) && echo "hello \\\n #1"; curl -s http://localhost:3001/'),
    };
    for (const [name, mdx] of Object.entries(BAD)) expect(violations(mdx), name).not.toEqual([]);
    const GOOD: Record<string, string> = {
      'pnpm dev:agent': fence('bash', 'pnpm dev:agent > /tmp/cartwright-dev.log 2>&1 &'),
      '"next dev" in a comment': fence('bash', 'SERVER_PID=$(cat .cartwright/dev-pid)  # the next dev an earlier call started'),
      'continued curl, $BASE on the next line': fence('bash', 'curl -s -X POST \\\n  "$BASE/api/v1/tools/features.set" \\\n  -d \'{}\''),
      'the CLI output quoted in a text fence': fence('text', '  pnpm dev                # http://localhost:3000/en'),
      'the deploy URL': fence('bash', 'curl -sI "$URL/" | grep -i location'),
      // Separators and `#` inside quotes, and the `&` or `|` of a redirection, do not cut the call from its "$BASE".
      'a ; inside single quotes': fence('bash', 'curl -s -d \'a=1;b=2\' "$BASE/api"'),
      'a | inside double quotes': fence('bash', 'curl -s -H "X-Pick: a|b" "$BASE/api"'),
      'a # inside double quotes': fence('bash', 'curl -s -H "X-Note: a #b" "$BASE/api"'),
      '2>&1 before the URL': fence('bash', 'curl -s -o /dev/null 2>&1 "$BASE/en"'),
      '&> before the URL': fence('bash', 'curl -s &>/dev/null "$BASE/en"'),
      '<& before the URL': fence('bash', 'curl -s 0<&- "$BASE/en"'),
      '>| before the URL': fence('bash', 'curl -s >|/dev/null "$BASE/en"'),
      // A word starts after ; & | < > as well as after a space, so a `#` there starts a comment.
      'a # straight after ; & or | is a comment': fence(
        'bash',
        'curl -s "$BASE/en";# curl -s http://localhost:3001/\ncurl -s "$BASE/en" &# curl -s http://localhost:3001/\ncurl -s "$BASE/en" |# curl -s http://localhost:3001/\ncat',
      ),
      'a $# is no comment': fence('bash', 'curl -s -d n=$# "$BASE/api"'),
      // `$(…)`, in quotes or not: its quotes are its own, and the outer call keeps its "$BASE".
      'a $(…) with quotes inside "…"': fence('bash', `[ "$(curl -sL -o /dev/null -w '%{http_code}' "$URL")" = 200 ] && break`),
      'a $(…) beside the URL': fence('bash', 'curl -s 2>&1 &>/dev/null 0<&- -d "$(cat body.json)" "$BASE/en"'),
      'a $(…) on a continued line': fence('bash', 'curl -s -X POST \\\n  "$BASE/api" -d "$(cat body.json)"'),
      'a # straight after ; behind a $(…) is a comment': fence('bash', 'X=$(date);# curl -s http://localhost:3001/'),
    };
    for (const [name, mdx] of Object.entries(GOOD)) expect(violations(mdx), name).toEqual([]);
  });

  it.each([
    ['((', '(( 1 ))', false],
    ['$((', '$(( 1 ))', true],
    ['$[', '$[ 1 ]', true],
    ['a ${…} other than ${NAME}', '${X:-y}', true],
    ['`…`', '`date`', true],
    ["$'…'", "$'x'", false],
    ['$"…"', '$"x"', false],
    ['a here-doc', 'cat <<EOF', false],
    ['<(…)', 'diff <(date) x', false],
    ['>(…)', 'tee >(cat) x', false],
    ['=(…)', 'a=(x y)', false],
    ['a subscript', 'a[1]=x', false],
    ['[[', '[[ -n x ]]', false],
  ])('%s fails red as an unsupported shell form where bash reads it', (_form, text, liveInQuotes) => {
    const line = `curl -s "$BASE/api" ${text}`;
    expect(commands([line])).toEqual({ cmds: [], unsupported: [line] });
    // A line continues only after a space or tab, so a `\`-newline neither forms nor hides one.
    expect(commands(['curl -s "$BASE/api" \\', `  ${text}`]).unsupported).toHaveLength(1);
    // Inside "…" only the forms bash still expands there count; in '…' and in a comment none does.
    expect(commands([`curl -s "$BASE/api" -d "${text}"`]).unsupported).toHaveLength(liveInQuotes ? 1 : 0);
    expect(commands([`curl -s "$BASE/api" -d '${text}'  # ${text}`]).unsupported).toEqual([]);
  });

  it.each([
    ['an NBSP', ['curl -s "$BASE/api"\u00a0#x']],
    ['a VT', ['curl -s "$BASE/api"\v#x']],
    ['an FF', ['curl -s "$BASE/api"\f#x']],
    ['a CR', ['curl -s "$BASE/api"\r#x']],
    ["a '…' open at the end of a line", ["echo 'it"]],
    ['a "…" open at the end of a line', ['echo "it']],
    ['a \\ that continues a line inside "…"', ['echo "a \\', 'b"']],
    ['a \\ that continues a line inside a word', ['cu\\', 'rl -s "$BASE"']],
    ['a \\ that continues a line after an escaped space', ['echo a\\ \\', '#b']],
    ['a $(…) open at the end of a line', ['X=$(date', ')']],
    ['a \\ that continues a line inside $(…)', ['X=$(date \\', ')']],
    ['an unquoted ( inside $(…)', ['X=$( (date) )']],
    ['a word-start # inside $(…)', ['X=$(date # x)']],
    ['a case inside $(…)', ['X=$(case x in x) echo y;; esac)']],
    ['a top-level )', ['echo a)']],
    ['a top-level (', ['f() { echo; }']],
  ])('%s fails red as an unsupported shell form', (_form, lines) => {
    // Reported from the command its first line starts.
    expect(commands(lines).unsupported[0]?.split('\n')[0]).toBe(lines[0]);
  });

  it('a command in the supported set is read as bash reads it', () => {
    // A quoted `;` does not cut, and each command inside a $(…) is read on its own.
    expect(commands(['curl -s "$BASE/api" -d "a;b" ${BASE}'])).toEqual({ cmds: ['curl -s "$BASE/api" -d "a;b" ${BASE}'], unsupported: [] });
    expect(commands(['X="$(curl -s "$URL"; echo a)" && curl -d "a;b" "$BASE/en"']).cmds).toEqual([
      'curl -s "$URL"',
      'echo a',
      'X="$()"',
      'curl -d "a;b" "$BASE/en"',
    ]);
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
