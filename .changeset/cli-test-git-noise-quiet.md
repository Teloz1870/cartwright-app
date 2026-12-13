---
---

Test only, nothing to publish: the `hasGitRemote` test for a folder outside any git repository now holds git's own "fatal: not a git repository" line while it runs, so a green `pnpm --filter create-cartwright test` no longer prints a fatal on stderr.
