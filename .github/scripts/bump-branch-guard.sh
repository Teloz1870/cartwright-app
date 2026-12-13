#!/usr/bin/env bash
# Decides whether bump-template-ref.yml may (re)write its bot branch.
#
# Why this exists: peter-evans/create-pull-request force-pushes its branch
# every time it runs and the result differs from what is there. The daily
# schedule re-runs the bump for as long as the bump PR is open, so on
# 2026-12-10 22:52Z it replaced `bot/template-v0.69.0` — the bot's bump commit
# plus two hand-written commits on top (a changelog entry and a review fix) —
# with a fresh bump commit, and the hand-written work was gone from the branch
# until it was restored by hand.
#
# Rule: the workflow may rewrite the branch only while every commit on it
# (beyond the base) is the bot's own bump commit. Anything else on it — a hand
# commit, a merge, a rebased or amended bump — means a person has worked
# there, and the branch is left alone.
#
# Usage: bump-branch-guard.sh <branch> <base> <bot-commit-subject>
#   Run inside a full (non-shallow) clone whose remote `origin` holds both
#   branches. Writes `decision=proceed|keep`, `reason=…` and (when the
#   branch exists) `head=<sha>` to stdout — one key=value per line, ready to
#   append to $GITHUB_OUTPUT. Any error exits non-zero, which fails the job
#   before anything is pushed: when in doubt, nothing is overwritten.
#   On `proceed` it also installs a pre-push hook in this clone that lets a
#   later push touch the branch only while it still holds the judged commit
#   (see pin_lease below and bump-branch-pre-push.sh).
#
# A bot commit is recognised by all three of: exactly one parent, the subject
# the workflow commits with, and the GitHub Actions bot as COMMITTER. The
# author is no help — create-pull-request records the workflow's actor (the
# owner) as author, the same identity as the hand commits.
set -euo pipefail

BRANCH="${1:?branch}"
BASE="${2:?base}"
SUBJECT="${3:?bot commit subject}"
BOT_COMMITTER_EMAIL="${BOT_COMMITTER_EMAIL:-41898282+github-actions[bot]@users.noreply.github.com}"

# A shallow clone can show the bot commit at the tip and hide the hand commits
# under it, which would read as "only the bot's own work". Refuse to guess.
if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
  echo "::error::bump-branch-guard needs a full clone (actions/checkout with fetch-depth: 0)" >&2
  exit 1
fi

# Every `proceed` is a promise about ONE commit: the one judged here (or "no
# branch"). pin_lease makes the later push keep it — create-pull-request's own
# --force-with-lease is checked against a fetch it makes after this script
# ran, so on its own it would write over a commit pushed in between. The hook
# runs bump-branch-pre-push.sh, which refuses unless the remote still holds
# exactly this commit (BOT-BRANCH-RACE).
pin_lease() {
  local expect="$1" hooks
  hooks="$(git rev-parse --absolute-git-dir)/bump-template-ref-hooks"
  mkdir -p "$hooks"
  printf '#!/usr/bin/env bash\nexec bash %q "$@"\n' "$SCRIPT_DIR/bump-branch-pre-push.sh" > "$hooks/pre-push"
  chmod 755 "$hooks/pre-push"
  git config --local bump.leaseRef "refs/heads/$BRANCH"
  git config --local bump.leaseSha "$expect"
  git config --local core.hooksPath "$hooks"
}
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

set +e
git ls-remote --exit-code --heads origin "refs/heads/$BRANCH" >/dev/null
LS=$?
set -e
if [ "$LS" -eq 2 ]; then
  # The all-zeros name of this repository's hash format: "must not exist".
  pin_lease "$(git rev-parse HEAD | tr '0-9a-f' '0')"
  echo "decision=proceed"
  echo "reason=branch $BRANCH does not exist yet"
  exit 0
elif [ "$LS" -ne 0 ]; then
  echo "::error::git ls-remote failed (exit $LS) for $BRANCH" >&2
  exit 1
fi

git fetch --quiet --no-tags origin \
  "+refs/heads/$BASE:refs/remotes/origin/$BASE" \
  "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"

HEAD_SHA=$(git rev-parse "refs/remotes/origin/$BRANCH")
echo "head=$HEAD_SHA"

# Read the history into a variable first: a `done < <(git log …)` would drop
# git log's exit status, and a failed log would read as an empty branch and
# give decision=proceed. As an assignment, set -e stops the script here.
LOG=$(git log --format='%H%x09%P%x09%ce%x09%s' "refs/remotes/origin/$BASE..refs/remotes/origin/$BRANCH")

OWN=0
FOREIGN=0
FIRST_FOREIGN=""
# %x09 = tab: subject may contain spaces, the email and parent list cannot.
while IFS=$'\t' read -r SHA PARENTS CEMAIL SUBJ; do
  [ -n "$SHA" ] || continue
  NPARENTS=$(printf '%s\n' "$PARENTS" | wc -w | tr -d ' ')
  if [ "$NPARENTS" = "1" ] && [ "$CEMAIL" = "$BOT_COMMITTER_EMAIL" ] && [ "$SUBJ" = "$SUBJECT" ]; then
    OWN=$((OWN + 1))
  else
    FOREIGN=$((FOREIGN + 1))
    [ -n "$FIRST_FOREIGN" ] || FIRST_FOREIGN="$SHA"
  fi
done <<< "$LOG"

if [ "$FOREIGN" -gt 0 ]; then
  echo "decision=keep"
  echo "reason=$BRANCH carries $FOREIGN commit(s) that are not the bot's own bump (e.g. ${FIRST_FOREIGN:0:7}); leaving it alone"
else
  pin_lease "$HEAD_SHA"
  echo "decision=proceed"
  echo "reason=$BRANCH holds only the bot's own bump commit(s) ($OWN)"
fi
