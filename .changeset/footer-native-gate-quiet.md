---
"create-cartwright": patch
---
Scaffolding engine v0.69.1 or later no longer prints a "footer GitHub block … anchor not found" warning: the engine now hides the GitHub link itself when `footer.githubUrl` is empty, so there is nothing for the CLI to patch.
