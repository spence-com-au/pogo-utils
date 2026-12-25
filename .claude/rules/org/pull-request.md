# Pull Requests

- **Open a pull request; `master` is protected.** A direct push is rejected rather than queued, so branch, push the
  branch and open the PR with
  `gh api repos/{owner}/{repo}/pulls -f title=<title> -f head=<branch> -f base=master -F body=@<file>`. This rule names
  `gh api`'s REST form rather than `gh pr create` and the other `gh pr` commands, because those go through GitHub's
  GraphQL API, which a Claude Code cloud session refuses with a 403
  ([anthropics/claude-code#101282](https://github.com/anthropics/claude-code/issues/101282)). Auto-merge is the
  exception: its REST route exists only inside a cloud session, so the rule names both forms there. What the protection
  requires is deliberately not restated here, read it from `gh api repos/{owner}/{repo}/branches/master/protection` and
  `gh api repos/{owner}/{repo}/rulesets`, either of which may be the one in force. The approval comes from Claude, which
  the organization's [Common workflows ruleset](https://github.com/organizations/spence-com-au/settings/rules/25534190)
  runs on a pull request into `master` — nobody here can approve their own. So open it ready for review rather than as a
  draft: a draft gets no review, and marking it ready starts none, so the approval it needs waits for its next push.
- **A pull request is not done when it is opened.** It is reviewed automatically, and again on every push, so each fix
  can draw new feedback. Watch it after submitting, and keep addressing the reviews and failing checks until it merges.
- **Open a pull request with auto-merge off, without asking.** `gh pr merge --auto --squash`, or
  `gh api -X PUT repos/{owner}/{repo}/pulls/<n>/ccr/auto_merge -f merge_method=squash` in a cloud session, hands it to
  GitHub, which merges the moment the checks pass and the review approves — with nobody looking at it again. That is the
  user's to turn on, so leave it off unless they ask for it, and do not ask: they turn it on in GitHub when they want
  it.
- **Delete the local branch after the PR merges.** GitHub deletes the remote one itself where `delete_branch_on_merge`
  is on, as `gh api repos/{owner}/{repo} --jq .delete_branch_on_merge` shows, so leave it: a `git push --delete` after
  that fails, and auto mode refuses it as destructive. `git branch -d` refuses a squash-merged branch whose tip differs
  from the squash commit. Check the PR with `gh api repos/{owner}/{repo}/pulls/<n> --jq '{head: .head.ref, merged}'` and
  reach for `-D` only once it shows `"merged": true`.
- **Show a change to a user interface in screenshots.** A pull request that changes anything a UI draws — a web page, an
  app, a game — carries screenshots of it, so a reviewer can judge it without checking the branch out, and the
  `Check for visuals` check fails one that changes UI files without any. One with no UI to draw, such as a change to
  workflows or configuration, has nothing to show and carries none, and one that touches UI files without changing what
  they draw, such as a refactor, takes the `uploads:skip-verify` label instead.
  - **Where they come from.** The branch's come from a real build of it, served locally the way the repository's own
    instructions say, and `master`'s from wherever it is deployed, or a build of `master` where nothing serves it.
  - **What to show.** Show each state the change adds, and at phone width where the layout differs there. A change that
    reshapes something the UI already drew — a bug fix, a redesign, a restyle — shows the old state beside the new one,
    so a reviewer sees what changed without having to imagine either. A pure addition, where nothing was there before,
    shows the new state alone.
  - **Where to put them.** Upload them through the [uploads.sh](https://uploads.sh/docs/mcp) MCP server, whose GitHub
    App lists them in one comment on the PR and keeps it current. Call `sign_upload_url` with `repo`, the filenames and
    either `branch` before the PR exists or `pr` after, and run the `curl` line it returns for each file. uploads.sh
    keys a file by its name alone, so give the two states different names, as `search-before.png` and
    `search-after.png`, and pass `state` as `before` for `master`'s and `after` for the branch's so the comment pairs
    them: one name uploaded under both states keeps only the last. Upload a retaken one under the same filename, which
    replaces it in place, and once the PR is open upload it a second time with `branch` as well as with `pr`, the one
    exception to that either-or, or the next push copies the branch's older one back over it. Keep `sign_upload_url`'s
    `caption` to plain ASCII, since `…` or `é` is refused. Then call `promote` when the PR opens, to move the staged
    ones onto it, or `comment` after uploading to an open one, to list the new ones.
  - **When the check never appears.** The App only reports `Check for visuals` on a repository linked to an uploads.sh
    workspace, and the organization's ruleset requires it, so a pull request in an unlinked one waits on it until
    someone merges it past the rules. `repo_link_status` answers `none` for an unlinked repository. A workspace links
    one the first time it calls `comment` or `promote`, or uploads, against one of its pull requests, and
    `uploads github link` links one explicitly. Either way binds it to that workspace, so ask the user before doing it
    on their behalf. Only an uploads.sh account linked to a GitHub account that can push to the repository can link it,
    and the check still needs the [GitHub App](https://github.com/apps/uploads-sh) installed on it. A repository linked
    to another workspace stays with it: `repo_link_status` answers `other`, and only `uploads report` asks for it to be
    reassigned.
- **Show a change to a terminal's output in a transcript.** A pull request that changes what a command prints — a CLI's
  output, a message or error, a TUI's screen — carries the command and what it printed in its body, so a reviewer sees
  the change without running it. "It printed a trace before and that line now" asks the reviewer to take it on trust;
  the two outputs side by side do not. One that changes no output, such as a refactor, carries none.
  - **Where they come from.** Run the same command, in the same environment, on a build of `master` and of the branch,
    and paste what each printed rather than describing it.
  - **What to show.** Put each in a `console` block headed by the command after a `$` prompt, and label them before and
    after, the before left out where the output is wholly new:

    ```console
    $ path/to/cmd foo bar baz
    ERROR: Something failed
    ```

    Cut long output to the lines that changed and enough around them to place them, marking the cut with `...`, and
    replace a token, a hostname or a home directory with a placeholder, since the body is published. A TUI's screen
    comes as text from `tmux capture-pane -p` against the pane it runs in. Where colour or styling carries the change,
    which that text drops, screenshot the terminal instead and upload it as for a user interface above.
