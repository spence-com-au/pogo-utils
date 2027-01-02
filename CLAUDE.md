# CLAUDE.md

- **Give every subtask its own worktree.** A subagent takes `isolation: "worktree"`; a session enters one with
  `EnterWorktree`. Two agents in one checkout collide — they edit the same file at the same time, and a `git add -A`
  from either commits the other's half-finished work. `/subtask` forks share the parent session's cwd, so each one's
  `EnterWorktree` drags every sibling onto its worktree and a commit can land on the wrong branch — spawn fresh
  subagents with `isolation: "worktree"` for parallel independent work, and reach for `/subtask` one at a time. Every
  worktree branches from `origin/master`, which is `worktree.baseRef`'s default and why `.claude/settings.json` does not
  set it: work goes through pull requests, so a branch wants the tip of what has already merged rather than whatever a
  local `master` happens to be at. Nothing to fast-forward, and nothing carried in from a `master` somebody forgot to
  pull. The cost is that a worktree cannot build on an unmerged branch, so stacked work waits for the branch beneath it
  to land.
- **Fill Git LFS files before anything reads them.** A worktree from `EnterWorktree` or `isolation: "worktree"` checks
  out every file in LFS as its pointer — `file` calls it `ASCII text` — so a test that reads one fails there, and a
  change checked against that suite is checked against one already red. `git lfs checkout` writes them out of the store
  the worktrees share with the main checkout, in a second or two and without the network. It leaves a pointer for an
  object the store lacks, as one vended since the main checkout last pulled; `git lfs pull` fetches those, though it
  reaches GitHub even when there is nothing to fetch. A cloud session's main checkout starts with pointers too, and an
  empty store, so there `git lfs pull` comes first: without it `pnpm build`, and `pnpm lint` through `lint:types`, stop
  at `build:assemble` with "In the artifact as Git LFS pointers, not pulled".
- **An unresolved conversation can block the merge.** When the rulesets require review threads resolved, green checks
  are not enough, and clearing an open thread falls to the pull request's author: fix what it raises or reply with why
  not, then resolve it.
- **Run the tests a change touches before pushing it, and leave the full suite to CI.** The whole of `pnpm test` ties up
  the machine the user is working on for minutes, and CI runs all of it on every push anyway. So once a change bound for
  a pull request is committed, run `pnpm test --changed origin/master`, then push and open the pull request. That runs
  only the test files that import something the branch changed, so a test that reads its input from disk instead, such
  as a stylesheet, a workflow, `data/game-master.json` or a script it runs, is missed. For each changed file nothing
  imports, grep `src` for its name and run the tests that name it as well, as `pnpm test styles` runs the one that reads
  the stylesheets and `index.html`. A branch that changes `package.json` or `vitest.config.ts` skips `--changed`, which
  runs every test file for those. Leave the rest to its checks rather than a local run of the full suite, in the
  foreground or the background:
  `gh api "repos/{owner}/{repo}/commits/$(git rev-parse HEAD)/check-runs?per_page=100" --jq '.check_runs[] | "\(.conclusion // .status) \(.name) \(.details_url)"'`
  rather than `gh pr checks`, which goes through GitHub's GraphQL API and so gets a 403 in a Claude Code cloud session
  ([anthropics/claude-code#101282](https://github.com/anthropics/claude-code/issues/101282)). Then
  `gh run view <run id> --log-failed` for what failed, taking the run id from the `/actions/runs/<run id>/` in the
  failed check's URL.
- **Run `pnpm lint` before pushing.** CI's `Lint` runs the same `lint:*` scripts off the same configs plus `lint:dex`,
  which `pnpm lint` skips because it wants a specific JDK release's `javac` CI sets up for it. So a rule `pnpm lint`
  catches that the push ignored comes back as a red check minutes later and costs another push to clear. The whole lint
  takes under a minute on this machine; `pnpm lint:fix` first handles what `prettier` and `eslint --fix` can rewrite on
  their own, and the rest — `preserve-caught-error` wanting `{ cause }` on a wrapped throw, `html-validate` on a dropped
  attribute — want hand edits. Push green rather than push and chase. Run a package's own tool with `pnpm exec`, as
  `pnpm exec prettier`, not `npx`: `package.json`'s `devEngines` asks for Node 24, which pnpm fetches for itself, and
  `npx` stops with `EBADDEVENGINES` under an older `node` on the PATH.
- **Take a pull request's screenshots with `pnpm shot`.** After `pnpm build` it serves `dist/`, shoots a fragment route
  at 1280 and 390 wide in en-AU, and stops the server and the browser however the run ends:
  `pnpm shot search --demo --search 'shiny & 4*'` for the branch, the same with `--before` for `master` as deployed.
  `--demo` holds the demo phone, so there are Pokémon to show and no account to cover, `--search` types into the Search
  box and `--open filters` presses open the Filters panel where it is folded. Files are named
  `NAME-before|after-desktop|phone.png`, so a pair never overwrites itself, and go to `--out`, a temporary directory by
  default rather than the checkout. `--name`, `--dark` and `--full` cover the rest, and `--help` says it all. A Claude
  Code cloud session has a Chromium but not the build Playwright looks for, so name it there:
  `CHROMIUM=/opt/pw-browsers/chromium pnpm shot search`.
- **Light alone is enough for a pull request's screenshots.** Take a dark set as well only when dark draws the change
  meaningfully differently: a change that only follows the theme's colours gains nothing from a second set.
- **File an issue for what a change leaves behind.** A defect met on the way to something else, or a follow-up a change
  leaves open, goes into an issue rather than only the reply, a memory note or a pull request's "What's left", which one
  session reads once; an idea nobody asked for stays a sentence in the reply. File it with `bug-report` or
  `feature-request`, which say what an issue already filed makes of it, without asking — this rule is the approval their
  wait gives way to — before the pull request opens, so its body links the number, or at the end of the task when there
  is none. Reproduce it once first, from a frame, a command or a log line, and say what went unchecked, since a guess
  filed as a finding misleads whoever picks it up. Say where it was found (`Found while working on #807`). Text only:
  filed unasked, it publishes with nobody looking. A problem in another repository, the organization's or a third
  party's, is named in the reply and left to the user, and a subagent that opens no pull request reports what it found
  to its parent rather than file it.
- **Take turns with the phone.** Sessions share the phone plugged in here, so the `SessionStart` hook in
  `.claude/settings.json` puts `bin/adb` first on the PATH of a session's Bash commands and names it as `ADB`, which
  scrcpy runs in place of the `adb` on the PATH or a portable build's own. So every way to the phone — by hand, from
  scrcpy, and from `pnpm battle` and `pnpm phone` — runs `bin/adb`, which takes the phone's lease or is refused while
  another session holds it. A subagent shares its session's lease, but two subagents of one session, as forks run side
  by side, take turns as two sessions do. `bin/adb` runs the first other `adb` on the PATH, so a machine whose only
  `adb` is one bundled with scrcpy needs one there too. The refusal names the holder and says how to wait for it or ask
  it with `SendMessage`; do one of those rather than run the real `adb` by its path, which is the one way past the lease
  and taps over the other session's run. A session lets go of the phone when a turn ends with no command that reached it
  still running and no background agent — or, after a turn interrupted with `Esc` or ended by an API error, neither of
  which fires `Stop`, once it has sat idle about a minute — or when it exits, and a crashed one holds nothing; a
  subagent lets go of what it took as it finishes. Settings are read as a session starts, so one started before these
  hooks were in its checkout runs the bare `adb` until it restarts.
- **Cover the account in every capture of the phone.** A fixture, a PR screenshot or a recording hides each of the
  account's trainer names — on the VS screen, under the avatar on the map and as the partner under "OBTAINED IN A TRADE"
  on a detail screen — and the Nearby Battle QR code on the Battle tab, which is tied to the account. A detail screen
  also hides where and when its Pokémon was caught, in the CAUGHT panel and on the date badge at the top right. Fill
  them solid, since text can be read back out of a mosaic, and check every frame before the first push: the repository
  is public, and a pushed LFS object outlives a force-push. Rewrite an edited capture with `encodePng` from
  `src/core/png.mts`, because other tools drop the `Viewport` `tEXt` chunk a stitched capture carries. The map's
  location needs nothing, since the in-game location is spoofed.
- **Make up any value that stands in for an export's.** The repository is public and what merges stays in its history,
  so a test, a fixture, a comment or a doc never copies one from a real export: no Pokémon or tag ID, no catch or export
  time, no trainer name or nickname, no name of a tag, a game favourite or a battle team, and nothing of where a Pokémon
  was caught. The same goes for a commit message, an issue and a pull request. Keep only the shape the test needs:
  `3000000000000000001` is an ID past what a double holds, and a catch time can fall on the hour. What a real export
  shows goes in as a count or the shape of a field, and the export itself stays out of the checkout. Read the diff for
  copied values before the first push, since a pushed commit outlives a force-push.
- **Keep media in Git LFS by its extension.** `.gitattributes` sends every PNG, WebP and H.264 clip to LFS wherever it
  lands, so a picture or clip in a format it does not name yet, such as a `.jpg` or an `.mp4`, adds its rule in the
  change that brings the first one. Without it the file goes in as a plain blob, and since `master`'s history is not
  rewritten, every clone carries every version of it for good. `git check-attr filter -- <path>` answers `lfs` for a
  path that will go there, before the file exists.
- **Keep the site's text short and plain.** A page says what the reader can do, in everyday words and short sentences,
  and states each rule once, where it applies: the Search box's help dialog says what `&`, a comma and `!` do, so the
  Search intro does not. How the code works stays in its comments unless it changes what the reader types or presses,
  and so does the comments' voice — `either way round`, `brackets and all` and `a pill apiece` read well in a doc
  comment and trip a reader of the page.
- **Use the words in `GLOSSARY.md`.** Write code, comments, commit messages and pull requests in its terms, and add an
  entry when a change brings in a new one. Where it qualifies a word, as _event feed_ against _nearby feed_, use the
  qualified name.
