import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * BOT-BRANCH-OVERWRITE: `.github/workflows/bump-template-ref.yml` lets
 * peter-evans/create-pull-request force-push `bot/template-vX`, and its daily
 * schedule re-runs for as long as the bump PR is open. On 2026-12-10 22:52Z a
 * scheduled run replaced the bot's bump plus two hand-written commits on
 * `bot/template-v0.69.0` with a fresh bump commit.
 *
 * `.github/scripts/bump-branch-guard.sh` now decides first. These tests run the
 * real script against throwaway git repos (a bare `origin` plus a clone, the
 * same shape as the Actions checkout) and pin the workflow wiring around it.
 */
const REPO = join(__dirname, '..', '..', '..');
const SCRIPT = join(REPO, '.github', 'scripts', 'bump-branch-guard.sh');
const WORKFLOW = readFileSync(join(REPO, '.github', 'workflows', 'bump-template-ref.yml'), 'utf8');

const BOT = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };
const OWNER = { name: 'Owner', email: '285280158+Teloz1870@users.noreply.github.com' };
const BRANCH = 'bot/template-v9.9.9';
const SUBJECT = 'chore(cli): bump template ref → v9.9.9';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}

/** git with a clean config, so a developer's hooks or signing never leak in. */
function git(cwd: string, args: string[], committer = OWNER): string {
  return execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: '1',
      // The author is always the owner — create-pull-request records the
      // workflow's actor as author, so only the committer tells them apart.
      GIT_AUTHOR_NAME: OWNER.name,
      GIT_AUTHOR_EMAIL: OWNER.email,
      GIT_COMMITTER_NAME: committer.name,
      GIT_COMMITTER_EMAIL: committer.email,
    },
  }).trim();
}

function commit(cwd: string, file: string, subject: string, committer = OWNER): string {
  writeFileSync(join(cwd, file), `${subject}\n${Math.random()}\n`);
  git(cwd, ['add', file]);
  git(cwd, ['commit', '-q', '-m', subject], committer);
  return git(cwd, ['rev-parse', 'HEAD']);
}

/** A bare origin with `main`, and a work clone of it. */
function setup(): { work: string; origin: string } {
  const origin = tmp('cw-guard-origin-');
  git(origin, ['init', '-q', '--bare', '-b', 'main']);
  const work = tmp('cw-guard-work-');
  git(work, ['init', '-q', '-b', 'main']);
  git(work, ['remote', 'add', 'origin', origin]);
  commit(work, 'refs.ts', 'initial');
  git(work, ['push', '-q', 'origin', 'main']);
  return { work, origin };
}

/** The branch as the bot pushes it: off main, one bump commit by the bot. */
function botBranch(work: string): string {
  git(work, ['checkout', '-q', '-b', BRANCH, 'main']);
  const sha = commit(work, 'refs.ts', SUBJECT, BOT);
  git(work, ['push', '-q', 'origin', BRANCH]);
  return sha;
}

/** Runs the guard the way the workflow does: from a fresh full clone. */
function guard(origin: string): Record<string, string> {
  return guardClone(origin).out;
}

/** The guard's output plus the runner clone it ran in (and left its hook in). */
function guardClone(origin: string): { runner: string; out: Record<string, string> } {
  const runner = tmp('cw-guard-runner-');
  execFileSync('git', ['clone', '-q', origin, runner]);
  return { runner, out: parse(execFileSync('bash', [SCRIPT, BRANCH, 'main', SUBJECT], { cwd: runner, encoding: 'utf8' })) };
}

function parse(out: string): Record<string, string> {
  return Object.fromEntries(
    out
      .trim()
      .split('\n')
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
}

// Each case builds and clones a few git repos: ~1 s locally, more on a busy runner.
describe('bump-branch-guard.sh', { timeout: 30_000 }, () => {
  it('proceeds when the bot branch does not exist yet', () => {
    const { origin } = setup();
    expect(guard(origin)).toMatchObject({ decision: 'proceed' });
  });

  it('proceeds when the branch holds only the bot’s own bump commit', () => {
    const { work, origin } = setup();
    const sha = botBranch(work);
    expect(guard(origin)).toEqual({ decision: 'proceed', head: sha, reason: expect.stringContaining('only the bot') });
  });

  it('proceeds when main moved on under a branch that is still only the bump', () => {
    const { work, origin } = setup();
    botBranch(work);
    git(work, ['checkout', '-q', 'main']);
    commit(work, 'other.ts', 'chore(metrics): daily snapshot');
    git(work, ['push', '-q', 'origin', 'main']);
    expect(guard(origin)).toMatchObject({ decision: 'proceed' });
  });

  it('keeps the branch when hand commits sit on top of the bump (the 2026-12-10 shape)', () => {
    const { work, origin } = setup();
    botBranch(work);
    commit(work, 'CHANGELOG.md', 'docs(changelog): v9.9.9 entry');
    const tip = commit(work, 'CHANGELOG.md', 'docs(changelog): review fix');
    git(work, ['push', '-q', 'origin', BRANCH]);
    const out = guard(origin);
    expect(out.decision).toBe('keep');
    expect(out.head).toBe(tip);
    expect(out.reason).toContain('2 commit(s)');
  });

  it('keeps the branch when a person amended the bump commit (same subject, human committer)', () => {
    const { work, origin } = setup();
    botBranch(work);
    git(work, ['commit', '-q', '--amend', '--no-edit'], OWNER);
    git(work, ['push', '-q', '-f', 'origin', BRANCH]);
    expect(guard(origin)).toMatchObject({ decision: 'keep' });
  });

  it('keeps the branch when main was merged into it, even under the bump subject', () => {
    const { work, origin } = setup();
    botBranch(work);
    git(work, ['checkout', '-q', 'main']);
    commit(work, 'other.ts', 'feat: something on main');
    git(work, ['push', '-q', 'origin', 'main']);
    git(work, ['checkout', '-q', BRANCH]);
    // Bot committer AND the bump subject: only the two parents give it away.
    git(work, ['merge', '-q', '--no-ff', '-m', SUBJECT, 'main'], BOT);
    git(work, ['push', '-q', 'origin', BRANCH]);
    expect(guard(origin)).toMatchObject({ decision: 'keep' });
  });

  it('keeps the branch when a bot commit carries another subject', () => {
    const { work, origin } = setup();
    git(work, ['checkout', '-q', '-b', BRANCH, 'main']);
    commit(work, 'refs.ts', 'chore(cli): bump template ref → v9.9.8', BOT);
    git(work, ['push', '-q', 'origin', BRANCH]);
    expect(guard(origin)).toMatchObject({ decision: 'keep' });
  });

  it('refuses a shallow clone instead of judging the tip alone', () => {
    const { work, origin } = setup();
    botBranch(work);
    commit(work, 'CHANGELOG.md', 'docs(changelog): hand commit');
    git(work, ['push', '-q', 'origin', BRANCH]);
    const runner = tmp('cw-guard-shallow-');
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${origin}`, runner]);
    const res = spawnSync('bash', [SCRIPT, BRANCH, 'main', SUBJECT], { cwd: runner, encoding: 'utf8' });
    expect(res.status).not.toBe(0);
    expect(res.stdout).not.toContain('decision=proceed');
  });

  it('fails closed when git log fails, instead of reading an empty history as "only the bump"', () => {
    const { work, origin } = setup();
    botBranch(work);
    commit(work, 'CHANGELOG.md', 'docs(changelog): hand commit');
    git(work, ['push', '-q', 'origin', BRANCH]);
    const runner = tmp('cw-guard-runner-');
    execFileSync('git', ['clone', '-q', origin, runner]);
    // A git on PATH that fails `log` (a corrupt object, a failed promisor
    // fetch) and passes everything else to the real git.
    const realGit = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    const shim = tmp('cw-guard-shim-');
    writeFileSync(
      join(shim, 'git'),
      `#!/usr/bin/env bash\nif [ "$1" = "log" ]; then echo "fatal: simulated" >&2; exit 128; fi\nexec "${realGit}" "$@"\n`,
      { mode: 0o755 },
    );
    const res = spawnSync('bash', [SCRIPT, BRANCH, 'main', SUBJECT], {
      cwd: runner,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${shim}:${process.env.PATH}` },
    });
    expect(res.status).not.toBe(0);
    expect(res.stdout).not.toContain('decision=proceed');
  });
});

/**
 * BOT-BRANCH-RACE: what peter-evans/create-pull-request v6.1.0 does after the
 * guard, in the guard's clone — fetch the branch again (`tryFetch`), rebuild
 * it on the base, and push with a bare `--force-with-lease`, which is checked
 * against that fresh fetch. Run with the clone's own hooks (no
 * `core.hooksPath=/dev/null` here): the hook the guard installed is the point.
 */
function pushLikeTheAction(runner: string, opts: { deleteBranch?: boolean } = {}): { status: number | null; stderr: string } {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_COMMITTER_NAME: BOT.name, GIT_COMMITTER_EMAIL: BOT.email };
  const run = (args: string[]) => spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: runner, encoding: 'utf8', env });
  run(['fetch', '-q', '--force', 'origin', `${BRANCH}:refs/remotes/origin/${BRANCH}`]); // fails when absent, as tryFetch allows
  if (opts.deleteBranch) {
    const del = run(['push', '--delete', '--force', 'origin', `refs/heads/${BRANCH}`]);
    return { status: del.status, stderr: del.stderr };
  }
  git(runner, ['checkout', '-q', '-B', BRANCH, 'origin/main']);
  commit(runner, 'refs.ts', SUBJECT, BOT);
  const res = run(['push', '--force-with-lease', 'origin', `${BRANCH}:refs/heads/${BRANCH}`]);
  return { status: res.status, stderr: res.stderr };
}

function originHead(origin: string): string {
  return git(origin, ['rev-parse', '--verify', '--quiet', `refs/heads/${BRANCH}`]);
}

describe('the push keeps to the commit the guard judged (BOT-BRANCH-RACE)', { timeout: 30_000 }, () => {
  it('refuses to write over a hand commit pushed after the guard looked', () => {
    const { work, origin } = setup();
    const judged = botBranch(work);
    const { runner, out } = guardClone(origin);
    expect(out).toMatchObject({ decision: 'proceed', head: judged });
    // The window: a person pushes while the workflow patches files.
    const hand = commit(work, 'CHANGELOG.md', 'docs(changelog): hand commit in the window');
    git(work, ['push', '-q', 'origin', BRANCH]);
    const res = pushLikeTheAction(runner);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('moved after bump-branch-guard looked');
    expect(originHead(origin)).toBe(hand);
  });

  it('still rewrites the branch when it holds the judged bump and nothing else', () => {
    const { work, origin } = setup();
    botBranch(work);
    const { runner } = guardClone(origin);
    const res = pushLikeTheAction(runner);
    expect(res.status, res.stderr).toBe(0);
    expect(originHead(origin)).toBe(git(runner, ['rev-parse', 'HEAD']));
  });

  it('refuses to create the branch when someone created it after the guard saw none', () => {
    const { work, origin } = setup();
    const { runner, out } = guardClone(origin);
    expect(out.decision).toBe('proceed');
    git(work, ['checkout', '-q', '-b', BRANCH, 'main']);
    const hand = commit(work, 'CHANGELOG.md', 'docs: started by hand');
    git(work, ['push', '-q', 'origin', BRANCH]);
    const res = pushLikeTheAction(runner);
    expect(res.status).not.toBe(0);
    expect(originHead(origin)).toBe(hand);
  });

  it('creates the branch when it is still absent', () => {
    const { origin } = setup();
    const { runner } = guardClone(origin);
    const res = pushLikeTheAction(runner);
    expect(res.status, res.stderr).toBe(0);
    expect(originHead(origin)).toBe(git(runner, ['rev-parse', 'HEAD']));
  });

  it('refuses the action’s no-diff branch delete once the branch moved', () => {
    const { work, origin } = setup();
    botBranch(work);
    const { runner } = guardClone(origin);
    const hand = commit(work, 'CHANGELOG.md', 'docs(changelog): hand commit in the window');
    git(work, ['push', '-q', 'origin', BRANCH]);
    const res = pushLikeTheAction(runner, { deleteBranch: true });
    expect(res.status).not.toBe(0);
    expect(originHead(origin)).toBe(hand);
  });
});

/**
 * Runs the "Say why the bot branch was left alone" step's own bash, the way
 * Actions runs it (`bash -eo pipefail`), against a fake `gh`. `pr view`
 * prints the comment bodies and then a long thread (1 MB), like a busy PR.
 */
/** A step's `run: |` block as the bash Actions runs, de-indented like YAML does. */
function stepScript(name: string): string {
  const start = WORKFLOW.indexOf(`      - name: ${name}\n`);
  expect(start, `step "${name}"`).toBeGreaterThan(-1);
  const end = WORKFLOW.indexOf('\n      - ', start + 1);
  const stepText = WORKFLOW.slice(start, end);
  const body = stepText.slice(stepText.indexOf('        run: |\n') + '        run: |\n'.length);
  return body
    .split('\n')
    .map((l) => (l.startsWith('          ') ? l.slice(10) : l.trim()))
    .join('\n');
}

function sayStep(opts: { comments: string; viewFails?: boolean }): { status: number | null; posted: string } {
  const script = stepScript('Say why the bot branch was left alone');
  const dir = tmp('cw-say-');
  const log = join(dir, 'posted.log');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'step.sh'), script);
  writeFileSync(
    join(dir, 'gh'),
    [
      '#!/usr/bin/env bash',
      'case "$1 $2" in',
      '  "pr list") echo 42 ;;',
      '  "pr view")',
      '    if [ -n "${FAKE_VIEW_FAILS:-}" ]; then echo "HTTP 502" >&2; exit 1; fi',
      "    printf '%s\\n' \"$FAKE_COMMENTS\"",
      "    head -c 1048576 /dev/zero | tr '\\0' 'x' ;;",
      '  "pr comment") echo "$*" >> "$FAKE_LOG" ;;',
      '  *) exit 3 ;;',
      'esac',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  const res = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', join(dir, 'step.sh')], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      GH_TOKEN: 'test',
      GITHUB_REPOSITORY: 'owner/repo',
      BRANCH,
      HEAD_SHA: 'abc1234def',
      REASON: 'carries 1 commit(s)',
      FAKE_COMMENTS: opts.comments,
      FAKE_VIEW_FAILS: opts.viewFails ? '1' : '',
      FAKE_LOG: log,
    },
  });
  return { status: res.status, posted: readFileSync(log, 'utf8') };
}

describe('"Say why the bot branch was left alone" step', { timeout: 30_000 }, () => {
  it('posts no second note when the marker for this head is already on a long thread', () => {
    const res = sayStep({ comments: '<!-- bump-template-ref:kept:abc1234def -->\nleft alone' });
    expect(res.status).toBe(0);
    expect(res.posted).toBe('');
  });

  it('posts the note once when this head has none yet', () => {
    const res = sayStep({ comments: '<!-- bump-template-ref:kept:0000000 -->\nolder head' });
    expect(res.status).toBe(0);
    expect(res.posted.match(/pr comment 42/g)).toHaveLength(1);
    expect(res.posted).toContain('<!-- bump-template-ref:kept:abc1234def -->');
  });

  it('fails the step, without posting, when reading the comments fails', () => {
    const res = sayStep({ comments: '', viewFails: true });
    expect(res.status).not.toBe(0);
    expect(res.posted).toBe('');
  });
});

/**
 * APP-BUMP-SLUG: the "Add changeset" step slugged the tag with
 * `echo "$LATEST" | tr -c …`, so echo's newline became a trailing '-' —
 * app#494 and app#516 added `template-bump-v0-70-0-.md` / `-v0-71-0-.md`.
 * Runs the step's own bash in a throwaway dir and reads the file it wrote.
 */
function changesetStep(latest: string): { status: number | null; files: string[]; body: string } {
  const dir = tmp('cw-changeset-');
  writeFileSync(join(dir, 'step.sh'), stepScript('Add changeset'));
  const res = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', 'step.sh'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, LATEST: latest, CURRENT: 'v0.0.1' },
  });
  const files = readdirSync(join(dir, '.changeset'));
  const body = files.length === 1 ? readFileSync(join(dir, '.changeset', files[0]), 'utf8') : '';
  return { status: res.status, files, body };
}

describe('"Add changeset" step', { timeout: 30_000 }, () => {
  it.each([
    ['v0.71.0', 'template-bump-v0-71-0.md'],
    ['v1.2.3', 'template-bump-v1-2-3.md'],
    ['v0.70.0-rc.1', 'template-bump-v0-70-0-rc-1.md'],
    ['v1..2--3.', 'template-bump-v1-2-3.md'],
    ['.v2.0.0', 'template-bump-v2-0-0.md'],
  ])('names the file for %s without a stray or doubled hyphen', (latest, file) => {
    const res = changesetStep(latest);
    expect(res.status).toBe(0);
    expect(res.files).toEqual([file]);
    expect(res.body).toBe(
      `---\n"create-cartwright": patch\n---\nBump default template ref to ${latest} (was v0.0.1).\n`,
    );
  });
});

describe('bump-template-ref.yml wiring', () => {
  const step = (name: string): string => {
    const start = WORKFLOW.indexOf(`      - name: ${name}\n`);
    expect(start, `step "${name}"`).toBeGreaterThan(-1);
    const next = WORKFLOW.indexOf('\n      - ', start + 1);
    return WORKFLOW.slice(start, next === -1 ? undefined : next);
  };

  it('checks out the full history the guard needs', () => {
    expect(WORKFLOW).toMatch(/actions\/checkout@[0-9a-f]{40}[^\n]*\n\s+with:\n(\s+#[^\n]*\n)*\s+fetch-depth: 0\n/);
  });

  it('runs the guard before every step that writes the bump', () => {
    const guardAt = WORKFLOW.indexOf('      - name: Guard an existing bot branch\n');
    expect(step('Guard an existing bot branch')).toContain('id: guard');
    for (const name of ['Patch DEFAULT_REF', 'Add changeset', 'Open PR']) {
      expect(WORKFLOW.indexOf(`      - name: ${name}\n`)).toBeGreaterThan(guardAt);
      expect(step(name)).toContain("if: steps.resolve.outputs.skip != 'true' && steps.guard.outputs.decision == 'proceed'");
    }
  });

  it('hands the guard the exact subject the bot commits with', () => {
    const commitMessage = /commit-message: "([^"]+)"/.exec(step('Open PR'))?.[1];
    expect(commitMessage).toBe('chore(cli): bump template ref → ${{ steps.resolve.outputs.latest }}');
    expect(step('Guard an existing bot branch')).toContain('"bot/template-$LATEST" "$BASE" "chore(cli): bump template ref → $LATEST"');
    expect(step('Open PR')).toContain('branch: bot/template-${{ steps.resolve.outputs.latest }}');
  });

  it('pushes through the guard’s clone with the git CLI, where its pre-push hook runs', () => {
    // A second checkout after the guard would replace the clone and its hook;
    // `sign-commits` (create-pull-request v7+) pushes through the API, which
    // runs no hook. Either one reopens BOT-BRANCH-RACE without a failing run.
    const guardAt = WORKFLOW.indexOf('      - name: Guard an existing bot branch\n');
    expect(WORKFLOW.indexOf('actions/checkout@', guardAt)).toBe(-1);
    expect(step('Open PR')).not.toMatch(/^\s+sign-commits:/m);
    expect(step('Open PR')).toContain('peter-evans/create-pull-request@c5a7806660adbe173f04e3e038b0ccdcd758773c # v6.1.0');
  });

  it('comments on the open PR at most once per branch head when it keeps the branch', () => {
    const say = step('Say why the bot branch was left alone');
    expect(say).toContain("if: steps.guard.outputs.decision == 'keep'");
    expect(say).toContain('MARKER="<!-- bump-template-ref:kept:$HEAD_SHA -->"');
    // Behaviour (long thread, failing gh) is run for real in the describe above.
    expect(say).toContain('[[ "$COMMENTS" == *"$MARKER"* ]]');
  });
});
