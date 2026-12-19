import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasGitRemote } from "./scaffold.js";

/**
 * `hasGitRemote` decides whether the success banner is allowed to say the CI
 * workflow runs.
 *
 * Every scaffold gets `.github/workflows/ci.yml`, and the banner used to
 * announce it as running "on every push" unconditionally. Until GitHub has the
 * repository it runs on no push at all — and a workflow file that *looks* like
 * coverage is worse than none, because nobody goes looking for a green mark
 * that has never existed. One downstream fork ran 117 commits that way.
 *
 * So the banner asks git rather than assuming, and this pins the predicate.
 */

const require = createRequire(import.meta.url);
const TSX_CLI = join(dirname(require.resolve("tsx/package.json")), "dist", "cli.mjs");
// A file URL, not a bare path: an ESM import of `C:\…\scaffold.ts` fails with
// ERR_UNSUPPORTED_ESM_URL_SCHEME. tsx 4.22 happens to evaluate `-e` as CommonJS
// (where a bare path works) and turns a file: URL back into a path itself, so
// the URL is the one specifier that holds however tsx evaluates it.
const SCAFFOLD = pathToFileURL(join(__dirname, "scaffold.ts")).href;

const dirs: string[] = [];

/**
 * The environment every git this file starts runs with: the caller's, minus
 * every `GIT_*` variable. A git hook exports `GIT_DIR` (and in a worktree
 * `GIT_WORK_TREE` and `GIT_INDEX_FILE`) to everything it runs, and git honours
 * `GIT_DIR` over `cwd` — so run from a hook, `git init` re-initialised the
 * CALLER's repository instead of the temp dir, and `git remote add` would have
 * written into its config. Measured with git 2.56: `GIT_DIR` alone redirects
 * both; `GIT_WORK_TREE` without it makes `git init` die; `GIT_INDEX_FILE` is
 * read by neither. All of `GIT_*` goes rather than those three, because
 * `GIT_COMMON_DIR`, `GIT_CEILING_DIRECTORIES`, `GIT_CONFIG_*`, … each change
 * what git reads too. (Same helper as `scaffold-anchor-drift.test.ts`.)
 */
function isolatedGitEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.toUpperCase().startsWith("GIT_")));
}

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "cw-remote-"));
  dirs.push(dir);
  execSync("git init -q", { cwd: dir, env: isolatedGitEnv() });
  return dir;
}

function addRemote(dir: string): void {
  execSync("git remote add origin https://example.test/shop.git", { cwd: dir, env: isolatedGitEnv() });
}

/** What a hook running in `caller` exports to the commands it starts. */
function exportHookEnv(caller: string): void {
  vi.stubEnv("GIT_DIR", join(caller, ".git"));
  vi.stubEnv("GIT_WORK_TREE", caller);
  vi.stubEnv("GIT_INDEX_FILE", join(caller, ".git", "index"));
}

// `hasGitRemote` itself runs git with the process's environment — that is the
// CLI's real behaviour and is not changed here. So the in-process cases drop the
// runner's own `GIT_*` for the duration of each test; otherwise, run from a hook,
// they would be asking about the caller's repository rather than their temp dir.
beforeEach(() => {
  for (const key of Object.keys(process.env)) {
    if (key.toUpperCase().startsWith("GIT_")) vi.stubEnv(key, undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("hasGitRemote", () => {
  it("is false for a fresh repo — which is exactly what the scaffolder leaves", () => {
    expect(hasGitRemote(repo())).toBe(false);
  });

  it("is true once a remote exists", () => {
    const dir = repo();
    addRemote(dir);

    expect(hasGitRemote(dir)).toBe(true);
  });

  it("makes its repos where it is told even when a git hook exported the caller's GIT_DIR", () => {
    // The caller's repository, as a pre-commit hook in a worktree exports it.
    const caller = repo();
    addRemote(caller);
    const callerConfig = readFileSync(join(caller, ".git", "config"), "utf8");
    exportHookEnv(caller);

    const dir = repo();
    addRemote(dir);

    expect(existsSync(join(dir, ".git")), "git init ran in the caller's repository, not the temp dir").toBe(true);
    expect(execSync("git remote -v", { cwd: dir, env: isolatedGitEnv(), encoding: "utf8" })).toContain("shop.git");
    expect(readFileSync(join(caller, ".git", "config"), "utf8")).toBe(callerConfig);
  });

  it("is false outside a git repo rather than throwing", () => {
    // --no-git scaffolds still write ci.yml, so this path is reachable and must
    // degrade to 'no remote', not crash the banner.
    const dir = mkdtempSync(join(tmpdir(), "cw-nogit-"));
    dirs.push(dir);
    // Run as a git hook would run it: the runner's environment points git at a
    // repository that HAS a remote. The child must not inherit that, or its
    // `git remote` answers about the caller and this case reads "true".
    const caller = repo();
    addRemote(caller);
    exportHookEnv(caller);

    // git answers "fatal: not a git repository" on stderr, and execSync copies a
    // child's stderr onto ours when it is given no stdio — so this case printed
    // that line in the middle of a green run (APP-CLI-TEST-GIT-NOISE), and the
    // CLI printed it to the user wherever `git remote` failed
    // (APP-HASGITREMOTE-STDIO). Run it in a process of its own and read that
    // process's stderr: a spy on process.stderr.write would miss git writing
    // straight to an inherited fd 2.
    const r = spawnSync(
      process.execPath,
      [TSX_CLI, "-e", `import { hasGitRemote } from ${JSON.stringify(SCAFFOLD)}; process.stdout.write(String(hasGitRemote(process.cwd())));`],
      {
        cwd: dir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 60_000,
        // The runner's NODE_OPTIONS reach the child and every node it starts:
        // --inspect alone prints two "Debugger listening" lines into the stderr
        // the last assertion requires to be empty. undefined drops the key.
        env: { ...isolatedGitEnv(), NODE_OPTIONS: undefined },
      },
    );
    // status is null when the spawn failed or the timeout killed the child —
    // then r.error or r.signal says what happened, and whatever the child wrote
    // to stderr before it was killed says why.
    const why =
      r.status === null
        ? `no exit status: error ${r.error?.message ?? "none"}, signal ${r.signal ?? "none"}, stderr ${JSON.stringify(r.stderr)}`
        : r.stderr;
    expect(r.status, why).toBe(0);
    expect(r.stdout).toBe("false");
    // Nothing at all: not git's complaint, not a stack.
    expect(r.stderr).toBe("");
  });
});
