import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  const runner = tmp('cw-guard-runner-');
  execFileSync('git', ['clone', '-q', origin, runner]);
  const out = execFileSync('bash', [SCRIPT, BRANCH, 'main', SUBJECT], { cwd: runner, encoding: 'utf8' });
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

  it('comments on the open PR at most once per branch head when it keeps the branch', () => {
    const say = step('Say why the bot branch was left alone');
    expect(say).toContain("if: steps.guard.outputs.decision == 'keep'");
    expect(say).toContain('MARKER="<!-- bump-template-ref:kept:$HEAD_SHA -->"');
    expect(say).toMatch(/grep -qF "\$MARKER"/);
  });
});
