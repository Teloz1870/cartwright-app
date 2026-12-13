import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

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

/**
 * The lines of `stderr` that are not git's own "not a repository" complaint.
 * git says it in one line, or in two when the walk up stops at a mount point —
 * a temp dir on its own filesystem, as with the tmpfs `/tmp` that Debian,
 * Fedora and Arch mount by default — so counting lines would fail a healthy run there.
 */
function notGitsComplaint(stderr: string): string[] {
  return stderr
    .split("\n")
    .filter(Boolean)
    .filter((line) => !/^fatal: not a git repository\b|^Stopping at filesystem boundary\b/.test(line));
}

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
    // child's stderr onto ours when it is given no stdio — so this one case
    // printed that line in the middle of a green run (APP-CLI-TEST-GIT-NOISE).
    // Hold what is written while it runs; a noisy fatal in a passing suite
    // teaches everyone to skim past the next real one.
    const written: string[] = [];
    const quiet = vi.spyOn(process.stderr, "write").mockImplementation(((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    }) as typeof process.stderr.write);
    // git's messages are translated; read them in the untranslated locale.
    vi.stubEnv("LC_ALL", "C");
    try {
      expect(hasGitRemote(dir)).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      quiet.mockRestore();
    }
    // Only git's own complaint — never a stack or another message.
    expect(notGitsComplaint(written.join(""))).toEqual([]);
  });

  it("reads git's complaint in both its shapes, and nothing else as it", () => {
    // Literal texts of git 2.56 (setup.c), in and outside a mount boundary.
    const plain = "fatal: not a git repository (or any of the parent directories): .git\n";
    const boundary =
      "fatal: not a git repository (or any parent up to mount point /tmp)\n" +
      "Stopping at filesystem boundary (GIT_DISCOVERY_ACROSS_FILESYSTEM not set).\n";
    expect(notGitsComplaint(plain)).toEqual([]);
    expect(notGitsComplaint(boundary)).toEqual([]);
    expect(notGitsComplaint("")).toEqual([]);
    const stack = `${plain}Error: Command failed: git remote\n    at checkExecSyncError (node:child_process:891:11)\n`;
    expect(notGitsComplaint(stack)).toEqual(["Error: Command failed: git remote", "    at checkExecSyncError (node:child_process:891:11)"]);
  });
});
