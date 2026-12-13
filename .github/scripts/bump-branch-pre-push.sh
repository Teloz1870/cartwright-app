#!/usr/bin/env bash
# pre-push check for bump-template-ref.yml (BOT-BRANCH-RACE).
#
# bump-branch-guard.sh judges the bot branch at one commit, then the workflow
# patches files and peter-evans/create-pull-request fetches the branch again
# and force-pushes it with a bare `--force-with-lease`. That lease is checked
# against the action's OWN fetch, not the guard's: a hand commit pushed in the
# seconds between the guard's fetch and the action's fetch is fetched by the
# action, passes the lease, and is overwritten — the 2026-12-10 loss again,
# through a narrower door.
#
# When the guard decides `proceed` it points this repository's hooks at a
# hook that runs this script, with the commit it judged recorded in git config
# (bump.leaseRef / bump.leaseSha; all zeros = "the branch did not exist").
# Git hands a pre-push hook the value the REMOTE advertised for each ref it is
# about to update, and then sends that same value as the expected old value of
# the update, which the server applies only if the ref still holds it. So
# refusing here unless the advertised value is the guard's commit makes the
# whole stretch guard → push one compare-and-swap: a branch that moved after
# the guard looked is never written, by the push or by the branch delete.
#
# Input: lines "<local ref> <local sha> <remote ref> <remote sha>" on stdin.
# Exit non-zero = git pushes nothing and create-pull-request fails the job.
set -euo pipefail

LEASE_REF=$(git config --get bump.leaseRef || true)
LEASE_SHA=$(git config --get bump.leaseSha || true)
if [ -z "$LEASE_REF" ] || [ -z "$LEASE_SHA" ]; then
  echo "::error::bump-branch pre-push: no lease recorded (bump.leaseRef/bump.leaseSha); refusing to push" >&2
  exit 1
fi

while read -r _ _ REMOTE_REF REMOTE_SHA; do
  [ "$REMOTE_REF" = "$LEASE_REF" ] || continue
  if [ "$REMOTE_SHA" != "$LEASE_SHA" ]; then
    echo "::error::${LEASE_REF#refs/heads/} moved after bump-branch-guard looked (it judged ${LEASE_SHA:0:7}, the remote now has ${REMOTE_SHA:0:7}); not writing over it. The next run judges the branch again." >&2
    exit 1
  fi
done
