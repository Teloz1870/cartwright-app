---
---

Test only, nothing to publish: the footer GitHub-gate patcher's "the engine already gates this" check is now pinned on both halves — a footer that has a `{githubHref && (` gate whose `githubHref` is not `footerGithubHref(brand.footer.githubUrl)`, or computes that href but never gates on it, still gets the old ungated block wrapped.
