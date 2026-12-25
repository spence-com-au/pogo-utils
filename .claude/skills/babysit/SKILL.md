---
name: babysit
description: >-
  Watch a `pogo-utils` pull request through to merge: read its checks, answer and resolve its review threads, and clean
  up the branch once it lands. Use when babysitting, stewarding or watching a pull request, or acting on its events.
---

# Babysitting a pull request

The loop for a session watching its own pull request on
[spence-com-au/pogo-utils](https://github.com/spence-com-au/pogo-utils) until it merges. Every command is `gh api`'s
REST form: `gh pr …` and `gh issue …` go through GitHub's GraphQL API and get a 403 in a Claude Code cloud session
([anthropics/claude-code#101282](https://github.com/anthropics/claude-code/issues/101282)). `gh` fills `{owner}/{repo}`
from the checkout's remote; `<n>` is the pull request's number.

## On each event

Start from the pull request as it stands now, since an event can trail the branch:

```bash
gh api repos/{owner}/{repo}/pulls/<n> --jq '{state, merged, mergeable_state, head: .head.sha}'
```

`merged` true goes straight to [After the merge](#after-the-merge).

### Checks

Read them on the current head:

```bash
gh api "repos/{owner}/{repo}/commits/<head sha>/check-runs?per_page=100" \
  --jq '.check_runs[] | "\(.conclusion // .status) \(.name) \(.details_url)"'
```

A `check_suite.completed` event for any other sha is stale: the push after it has its own run. For a failure, take the
run id from `/actions/runs/<run id>/` in its `details_url` and read the log with `gh run view <run id> --log-failed`.

Which checks are required is read from `gh api repos/{owner}/{repo}/branches/master/protection` and
`gh api repos/{owner}/{repo}/rulesets`, not restated here. `Check for visuals`, from uploads.sh, reads `skipped` on a
pull request that touches no UI files, and skipped counts as passing.

### Review threads

The reviewer is `claude[bot]`, run on every push. A push dismisses its earlier approval, and the push itself draws the
next review, so a fix needs only the push: `claude[bot]` is not a collaborator, and asking it through
`requested_reviewers` answers 422. It reads the description too, so when a fix changes what the body says, update the
body first, then push:

```bash
gh api -X PATCH repos/{owner}/{repo}/pulls/<n> -F body=@<file in the scratchpad>
```

List the threads:

```bash
gh api repos/{owner}/{repo}/pulls/<n>/ccr/review_threads
```

Each carries `resolved`, `outdated`, `path`, `line` and `comment_ids`, the first id being the comment that opened it.
Every unresolved thread ends answered and resolved: fix what it raises or say why not, then reply to its first comment
and resolve it:

```bash
gh api repos/{owner}/{repo}/pulls/<n>/comments/<comment id>/replies -f body='<reply>'
gh api -X POST repos/{owner}/{repo}/pulls/<n>/ccr/comments/<comment id>/resolve
```

A reply ends with the Claude Code footer the session's instructions give for pull requests.

## After the merge

GitHub deletes the remote branch itself (`gh api repos/{owner}/{repo} --jq .delete_branch_on_merge` answers `true`), so
the remote needs nothing. Once `merged` reads `true`, drop the local branch, which `-D` takes because the squash commit
differs from its tip:

```bash
git fetch origin master && git checkout --detach origin/master && git branch -D <branch>
```

Then cancel the pending check-in, and stop.
