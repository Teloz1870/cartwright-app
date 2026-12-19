---
---

Test only, nothing to publish: the scaffold anchor-drift test now fails on a local run when `DEFAULT_REF` names a tag GitHub does not have (a 404 is an answer, not being offline), checks the tag in a local engine checkout when `CARTWRIGHT_ENGINE_DIR` names one and the network is down, and otherwise skips with the reason in the reporter and on stderr instead of passing in silence.
