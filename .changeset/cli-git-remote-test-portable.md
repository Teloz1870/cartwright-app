---
---

Test only, nothing to publish: the `hasGitRemote` child-process test imports `scaffold.ts` by file URL, runs its child without the runner's `NODE_OPTIONS` (an inherited `--inspect` printed into the stderr it requires to be empty), and names the spawn error when the child never exits.
