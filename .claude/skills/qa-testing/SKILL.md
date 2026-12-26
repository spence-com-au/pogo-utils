---
name: qa-testing
description: >-
  Tests the site in real browsers, with the user's own PGSharp export and made-up ones, for bugs, security holes and
  performance problems. Sends a tester to each area, tries to refute what each one proves and reports what stands. Use
  this whenever the user runs `/qa-testing`, or asks for the site, one of its pages, a release or a branch to be tested,
  QA'd, swept or hunted for bugs, holes or slowness. It is not for running the unit tests or for chasing down one bug
  already known.
---

# Testing the Site

Testers drive the built site as its readers do, an area each, and a verifier then tries to refute whatever a tester
proved. The job ends on a report and a wait, as what to fix and what to file are the user's to say.

## What to test

- **The areas** are the headings in [`AREAS.md`](AREAS.md): all of them, unless the user names some.
- **A branch or a pull request** is tested merged with `master`, in the areas its diff reaches. That is what would go
  live, and a branch older than these scripts has none of them.
- **The export** is the user's own `PGSStats.json`, given as a path or attached. It finds what made-up data cannot, and
  it is their account, so what [`BRIEF.md`](BRIEF.md) says of it holds for you too. Without one, go on with made-up
  exports and say so in the report.

## 1. Set up

Enter a worktree on the code under test and leave it as it is until the report is in. The user may ask for other work
while the testers run, and an edit or a build under them changes what they are testing.

Fill its LFS files, then run `pnpm install --frozen-lockfile` and `pnpm build`. Start the server so that it outlives the
command that starts it, since a round takes hours and the Bash tool stops whatever it runs in the background after two
at the most:

```bash
mkdir -p .cache/qa
nohup node scripts/serve.mts >.cache/qa/serve.log 2>&1 &
```

Then set the round up with the first address in that log. On the others the browser gives a page no clipboard, no WebUSB
and no folder picker:

```bash
node .claude/skills/qa-testing/scripts/prepare.mts http://127.0.0.1:8000/ [EXPORT]
```

That fills the work folder, `.cache/qa` in the worktree, which nothing commits, then opens the export in each browser
there is and compares what the page counts with what the site's own code finds under Node. Setting up is done when every
browser the round will use agrees. Where one does not, the page has moved under the harness, so mend
`scripts/harness.mts` before a dozen testers stand on it. The `browsers` area wants Firefox and WebKit too, which
[`BROWSERS.md`](BROWSERS.md) says how to get.

## 2. Sweep

Run the bundled workflow, giving absolute paths:

```js
Workflow({
  scriptPath: 'WORKTREE/.claude/skills/qa-testing/scripts/sweep.js',
  args: {
    checkout: 'WORKTREE',
    areas: ['judge', 'search', 'performance'],
    export: '/path/to/PGSStats.json', // left out where there is none
    note: 'Under test is …', // left out unless there is something every tester should know
  },
});
```

The `note` for a branch says what it changes and to start from what that touches.

The workflow takes six areas at a time, in the order given, and `performance` after the rest and alone. A tester spends
one to four hours on an area and a verifier about one more, so say how long it will be and start nothing heavy
meanwhile, or its timings mean nothing. Put `events`, `layout`, `map`, `phone` and `search` first, which take longest.
Without the Workflow tool, send the same prompts out of `sweep.js` as agents of your own, in the same order.

The sweep is done when every area has come back with findings or with none, and every finding with a verdict. Run an
area marked `failed` again, and send the verifier's prompt again for findings that no verdict came back on.

## 3. Weigh what comes back

1. Merge a defect that two areas found into one.
2. Run the proof of every critical and high finding yourself. A verdict is an agent's word until you have seen it.
3. Fetch `master`. Where it has moved on, serve a build of its tip as well, from a second worktree that
   `git worktree add` makes, run the proofs with `SITE` naming it and drop what is already fixed.
4. Read each `notCovered`. Sweep again for what matters, with a `note` of what to look at and what is found already, and
   keep the rest for the report.

## 4. Report

Report in the chat, then wait:

1. **What was tested**: the commit, the browsers, the exports and how many findings stand.
2. **Each finding that stands, worst first**: what the reader meets, how to get there, the path of its proof and the
   cause with its file and line. Say which are security findings.
3. **What held**, a line for each area.
4. **What went untested**, and why.

Then file what the user picks with the `bug-report` skill, their pick standing in for the wait it has over each draft.
`CLAUDE.md` has a defect met on the way to something else filed unasked, but here the defects are the work, and dozens
of issues at once are the user's call. A security finding is told to the user and goes in no issue, as the repository is
public and an issue tells everybody at once.

Before a text goes up, an issue's or anything else's, run it past the export it was found with:

```bash
node .claude/skills/qa-testing/scripts/leaks.mts EXPORT FILE...
```

Keep the worktree while its proofs are of use, then stop the server and remove it.
