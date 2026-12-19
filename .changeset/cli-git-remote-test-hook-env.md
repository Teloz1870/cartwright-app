---
---

Test only, nothing to publish: the `hasGitRemote` tests run every git they start without the caller's `GIT_*` variables, so run from a git hook they make their temp repos where they are told instead of re-initialising (and adding a remote to) the caller's repository, and a child that never exits now reports its error, signal and stderr together.
