# Pull Requests

- **Open a pull request; `master` is protected.** A direct push is rejected rather than queued, so branch, push the
  branch and open the PR with `gh pr create`. What the protection requires is deliberately not restated here, read it
  from `gh api repos/{owner}/{repo}/branches/master/protection` and `gh api repos/{owner}/{repo}/rulesets`, either of
  which may be the one in force. The approval comes from Claude, which the organization's
  [Common workflows ruleset](https://github.com/organizations/spence-com-au/settings/rules/25534190) runs on a pull
  request into `master` — nobody here can approve their own. So open it ready for review rather than as a draft: a draft
  gets no review, and marking it ready starts none, so the approval it needs waits for its next push.
- **A pull request is not done when it is opened.** It is reviewed automatically, and again on every push, so each fix
  can draw new feedback. Watch it after submitting, and keep addressing the reviews and failing checks until it merges.
- **Ask whether a pull request should merge itself.** `gh pr merge --auto --squash` hands it to GitHub, which merges the
  moment the checks pass and the review approves — with nobody looking at it again. That is the user's call rather than
  a default to assume either way, so when they have not said, ask before opening it, and leave auto-merge off until they
  answer.
- **Delete the branch after the PR merges.** `git branch -d` refuses a squash-merged branch whose tip differs from the
  squash commit. Check the PR with `gh pr view <n> --json headRefName,state` and reach for `-D` only once it shows
  `MERGED`.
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
    either `branch` before the PR exists or `pr` after, and run the `curl` line it returns for each file. Pass `state`
    as `before` for `master`'s and `after` for the branch's, so the comment pairs them, and upload a retaken one under
    the same filename, which replaces it in place. Then call `promote` when the PR opens, to move the staged ones onto
    it, or `comment` after uploading to an open one, to list the new ones.
  - **When the check never appears.** The App only reports `Check for visuals` on a repository linked to an uploads.sh
    workspace, and the organization's ruleset requires it, so a pull request in an unlinked one waits on it until
    someone merges it past the rules. `repo_link_status` answers `none` for an unlinked repository. A workspace links
    one the first time it calls `comment` or `promote`, or uploads, against one of its pull requests, so ask the user
    before doing that on their behalf.
