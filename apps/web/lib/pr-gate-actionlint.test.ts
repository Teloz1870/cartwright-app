import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * APP-ACTIONLINT: the PR gate lints every workflow with actionlint, a release
 * binary checked against a SHA-256 written in the workflow before it runs.
 * These run the step's own bash against a fake `curl` (no network), so what is
 * pinned is the behaviour — nothing executes unless the checksum matches.
 */
const REPO = join(__dirname, '..', '..', '..');
const GATE = readFileSync(join(REPO, '.github', 'workflows', 'pr-gate.yml'), 'utf8');

function stepText(name: string): string {
  const start = GATE.indexOf(`      - name: ${name}\n`);
  expect(start, `step "${name}"`).toBeGreaterThan(-1);
  const next = GATE.indexOf('\n      - ', start + 1);
  return GATE.slice(start, next === -1 ? undefined : next);
}

const STEP = stepText('actionlint');
const envOf = (key: string): string => new RegExp(`^\\s+${key}: (\\S+)$`, 'm').exec(STEP)?.[1] ?? '';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Runs the step's bash as Actions does, with `curl` serving a local tarball. */
function runStep(sha256: (tarball: Buffer) => string): { status: number | null; ran: string | null; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), 'cw-actionlint-'));
  dirs.push(dir);
  const pkg = join(dir, 'pkg');
  const marker = join(dir, 'ran.txt');
  execFileSync('mkdir', ['-p', pkg, join(dir, 'runner-temp'), join(dir, 'bin')]);
  // A stand-in binary that records how it was called.
  writeFileSync(join(pkg, 'actionlint'), `#!/usr/bin/env bash\necho "$*" > "${marker}"\n`, { mode: 0o755 });
  const tarball = join(dir, 'served.tar.gz');
  execFileSync('tar', ['-czf', tarball, '-C', pkg, 'actionlint']);
  writeFileSync(
    join(dir, 'bin', 'curl'),
    `#!/usr/bin/env bash\nwhile [ "$#" -gt 0 ]; do if [ "$1" = "-o" ]; then cp "${tarball}" "$2"; shift; fi; shift; done\n`,
    { mode: 0o755 },
  );
  const body = STEP.slice(STEP.indexOf('        run: |\n') + '        run: |\n'.length);
  const script = body
    .split('\n')
    .map((l) => l.slice(10))
    .join('\n');
  writeFileSync(join(dir, 'step.sh'), script);
  const res = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', join(dir, 'step.sh')], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      RUNNER_TEMP: join(dir, 'runner-temp'),
      ACTIONLINT_VERSION: envOf('ACTIONLINT_VERSION'),
      ACTIONLINT_SHA256: sha256(readFileSync(tarball)),
    },
  });
  return { status: res.status, ran: existsSync(marker) ? readFileSync(marker, 'utf8').trim() : null, stderr: res.stderr };
}

describe('PR gate: actionlint (APP-ACTIONLINT)', { timeout: 30_000 }, () => {
  it('pins an exact release and a full SHA-256, with no third-party action', () => {
    expect(envOf('ACTIONLINT_VERSION')).toMatch(/^\d+\.\d+\.\d+$/);
    expect(envOf('ACTIONLINT_SHA256')).toMatch(/^[0-9a-f]{64}$/);
    expect(STEP).not.toMatch(/^\s+uses:/m);
    expect(STEP).toContain('releases/download/v${ACTIONLINT_VERSION}/$TARBALL');
  });

  it('runs actionlint over the workflows once the checksum matches', () => {
    const res = runStep((buf) => createHash('sha256').update(buf).digest('hex'));
    expect(res.status, res.stderr).toBe(0);
    expect(res.ran).toBe('-color -shellcheck= -pyflakes=');
  });

  it('runs nothing when the download does not match the pinned checksum', () => {
    const res = runStep(() => '0'.repeat(64));
    expect(res.status).not.toBe(0);
    expect(res.ran).toBeNull();
  });

  it('runs on every pull request, in the job that already holds the pin check', () => {
    expect(GATE).toMatch(/^on:\n  pull_request:\n/m);
    expect(GATE.indexOf('      - name: actionlint\n')).toBeGreaterThan(GATE.indexOf('      - name: Actions are pinned to a commit SHA\n'));
    expect(GATE.indexOf('      - name: actionlint\n')).toBeLessThan(GATE.indexOf('\n  design-system:\n'));
  });
});
