---
"create-cartwright": patch
---
The success banner's check for a git remote no longer lets git's own error reach your terminal: if `git remote` fails in the new project, the CLI quietly treats it as "no remote" instead of printing a `fatal:` line in the middle of the banner.
