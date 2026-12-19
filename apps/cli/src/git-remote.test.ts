import { execSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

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
const SCAFFOLD = join(__dirname, "scaffold.ts");

const dirs: string[] = [];

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "cw-remote-"));
  dirs.push(dir);
  execSync("git init -q", { cwd: dir });
  return dir;
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("hasGitRemote", () => {
  it("is false for a fresh repo — which is exactly what the scaffolder leaves", () => {
    expect(hasGitRemote(repo())).toBe(false);
  });

  it("is true once a remote exists", () => {
    const dir = repo();
    execSync("git remote add origin https://example.test/shop.git", { cwd: dir });

    expect(hasGitRemote(dir)).toBe(true);
  });

  it("is false outside a git repo rather than throwing", () => {
    // --no-git scaffolds still write ci.yml, so this path is reachable and must
    // degrade to 'no remote', not crash the banner.
    const dir = mkdtempSync(join(tmpdir(), "cw-nogit-"));
    dirs.push(dir);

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
      { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 },
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe("false");
    // Nothing at all: not git's complaint, not a stack.
    expect(r.stderr).toBe("");
  });
});
