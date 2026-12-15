---
name: bug-report
description: >-
  File a bug against `pogo-utils` as a GitHub issue, filled against the repository bug report form. Use when the user
  runs `/bug-report`, or asks to write up, file or report a bug or an issue for something that went wrong.
---

# Filing a bug report

Turn a failure into an issue on [spence-com-au/pogo-utils](https://github.com/spence-com-au/pogo-utils), filled against
the repository's own bug report form.

An argument, when there is one, says which failure to write up — it steers a session that holds more than one, and is
never the content of the report.

The steps below are the synchronous flow, a user who asked for the issue and reads the draft. One filed along the way,
under `CLAUDE.md`'s rule for what a change leaves behind, has nobody waiting on it, so nothing is asked or shown and
Confirm's wait is skipped. A required section the session cannot fill leaves the defect to the reply rather than filed.
The search hits are judged, each closed one by the reason the search lists for it: an open issue that already covers the
defect takes a comment with whatever the new case adds instead, one closed as not planned leaves it to the reply, the
user having already decided, one closed as completed whose defect has come back is linked from the new issue, and one
closed as a duplicate is judged as the issue it duplicates would be. Once Create prints the URL, the task the defect was
found in carries on.

## Read the form first

Read `.github/ISSUE_TEMPLATE/bug_report.yaml`. It is the contract, and this document deliberately does not restate it:

- Each `body` entry carrying an `id` is one section of the issue body, and its `attributes.label` is that section's
  heading. Match the label exactly — the heading is what a later search looks for.
- `validations.required: true` marks what cannot go up empty. If you cannot fill a required section, ask; do not file
  around it.
- A `dropdown` answers with one of its own `options`. A failure that fits none of them is the form wanting a new option,
  not a label to invent.
- The top-level `labels` list is what the issue must be created with. The API call to create it does not read this file,
  so a label that is not passed on the command line is a label the issue does not get.

Two paths reach the same issue — the web form, and this skill — and only the web form reads that YAML on its own.
Anything the form declares is invisible here unless you go and read it, which is why this step is first rather than
last.

## Gather

Take from the session what the session already holds. Ask only for what is not there.

| Section                   | Where it comes from                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| Page                      | Which tab, which the fragment names: `#/events` is the Events page.                              |
| Link                      | The address in full. The fragment carries the state, so `#/pokedex?q=pika&n=25` is what to open. |
| What should have happened | What the page should have done. Ask when the session never said.                                 |
| What happened instead     | What it did instead.                                                                             |
| Browser                   | Which browser and version, phone or desktop. Ask — nothing in the session knows this.            |
| Console                   | What the browser console printed. Empty is a fair answer; a reader need not have looked.         |

The Page dropdown's own `description` says which option a command, CI, a hook or a script takes. One of those leaves
Link and Browser empty, puts the command and the Node version it ran under in `What happened instead`, and puts what it
printed in Console.

Invoked cold, with no failure in scope, interview for each section in one round rather than one question at a time.

A session that has the source can often name the file that is wrong, where a reader has only a URL and a browser. Put
that in `What happened instead` when you have it — it is the most useful sentence in the report — and still fill the
rest as the reproduction rather than as a patch.

## Confirm

Draft a title that describes the defect rather than the fix, in the voice the repository's commit subjects use —
`The Events page shows a UTC start for a local event`. No `[bug]` prefix: the label already says it.

Search for what is already filed, and show any hits above the body rather than judging them:

```bash
gh api -X GET search/issues -f q='repo:spence-com-au/pogo-utils is:issue <keywords from the title>' -f per_page=10 \
  --jq '.items[] | "#\(.number) \(.state) \(.state_reason // "") \(.title)"'
```

Then show the rendered body, the title and the label. Wait. Do not create anything until the user says to.

## Create

Write the body to a file outside the working tree — the session scratchpad — so an abandoned run leaves nothing behind
for a later `git add` to pick up. Then:

```bash
gh api 'repos/{owner}/{repo}/issues' -f title='<title>' -f 'labels[]=<label>' -F body=@'<path>' --jq .html_url
```

One `-f 'labels[]=…'` per label on the form. `{owner}/{repo}` is left for `gh` to fill from the checkout's remote, which
is the one place it is written down. The search's `q` is a value, not a path, so `gh` fills nothing in there and it
names the repository itself.

These are `gh api`'s REST forms rather than `gh issue list` and `gh issue create`, which go through GitHub's GraphQL API
and so get a 403 in a Claude Code cloud session
([anthropics/claude-code#101282](https://github.com/anthropics/claude-code/issues/101282)).

Print the URL it returns, and stop. Do not open a browser, and do not comment `@claude` on the issue: no workflow here
answers a mention, so it reaches nobody.
