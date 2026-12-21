# General

A repository's own conventions win over these — an `.editorconfig`, a formatter config, a documented convention or
simply the way the surrounding files and commits read. What follows is the default in their absence.

## Code

- **All code is a liability.** Every line is somewhere a bug can live, so less code usually means fewer bugs. Weigh the
  code a change costs against the value it delivers, and remember the cheapest code to maintain is the code not written.
  But lines are a proxy, not the liability itself: the simplest code is not the smallest, and decomposing an expression
  or lengthening a name to say what it means is worth the size it costs.
- **Reach for a library or a built-in before reimplementing a solved problem.** A repository's own internal libraries
  count the same as a dependency, and its adoption, testing and recent activity weigh the cost of owning it, since an
  unmaintained dependency is code you did not write but still own.
- **Simplify aggressively.** Prefer the shorter form when it says the same thing and consolidate duplicates rather than
  letting parallel copies drift; drop compatibility nothing depends on yet. A change that adds words without adding
  meaning is not an improvement.

## Testing

- **A test shows the presence of bugs, never their absence.** A green suite means the cases you thought to write passed,
  not that the code is correct, so read coverage as a record of what was checked rather than proof that it works, and
  weigh a test by the bug it would have caught rather than the lines it touches.
- **The most valuable test drives the real thing through its real interface.** A unit test pins one function's contract,
  but an end-to-end test — running the actual command or entry point with only the mocking a hermetic run demands —
  catches the bugs that live between the units, in the wiring and the assumptions no single unit owns. Cover the units,
  but reach for the highest level that still runs fast and deterministic.

## Comments and prose

- **Assume Markdown unless there is reason not to, even in code comments.** Fence code blocks with triple backticks,
  mark bold with `**` and write links as `[name](url)`.
- **Surround code references and paths with backticks.** The exception is referring to something by name rather than as
  a literal: Bash the shell, but `bash` the command.
- **Wrap code, comments and prose at 120 characters, filled** — filled so no line carries to the next a word that would
  fit on it; display columns, not bytes, so an em-dash counts as one column, not three. Reflow with the formatter where
  one exists rather than by hand; Markdown tables are exempt. So is anything GitHub renders as a comment — a pull
  request or issue body, a comment, a review reply: it draws every newline as a line break, so a hard-wrapped paragraph
  there comes out ragged. Write each paragraph and list item there as one line.
- **A comment earns its place or goes.** Comments explain why, not what, and a stale one is a defect. Delete dead code
  rather than commenting it out — the history already has it, and a commented-out block is a comment that explains
  nothing.
- **Leave the story of a change to its commit message.** A comment explaining what the code used to be, or why it
  replaced an earlier version, belongs in the commit that made the change: the present reader rarely needs that history,
  and the one who does is better served by `git log`. Comment why the code is as it is, not how it came to be.
- **Separate a commented block from the code around it with blank lines.** A comment binds to the code directly below
  it, so keep them together and set the group off with a blank line on either side; packed against unrelated lines,
  nothing marks where the comment's scope ends. Where order means nothing, as among an interface's members, put the
  uncommented ones first and packed together and the commented ones after them, so the blank lines do not break up a run
  of plain fields.
- **Quote the evidence a claim rests on.** A claim that cannot be checked cannot be falsified, so name the identifier,
  capture or commit.
- **Pad Markdown table columns to the widest cell** and count widths in display columns rather than bytes.
- **Link to an anchor rather than naming a heading in prose.** `[Testing](#testing)`, not "the Testing section".
- **Skip the Oxford comma.** "foo, bar and baz", never "foo, bar, and baz".
- **A title takes title case, a heading sentence case.** A title is a document's top-level `# H1`, a heading is every
  level below it, and sentence case is the easier of the two to write consistently across the many headings a document
  carries. This reaches the `# H1` only: a commit subject or a PR or issue title is no title in this sense.
