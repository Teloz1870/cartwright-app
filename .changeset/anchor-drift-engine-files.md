---
---

Test only, nothing to publish: with the network down and `CARTWRIGHT_ENGINE_DIR` naming an engine checkout that has the tag, the scaffold anchor-drift test now reads every file its anchors check at that tag (`git show <ref>:<path>`, never the working tree) and runs all of its cases against them instead of skipping; a file missing or empty at the tag fails as drift, and the skip that remains (no checkout named) is pinned to carry its reason in the reporter's skip note.
