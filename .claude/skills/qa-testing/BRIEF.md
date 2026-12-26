# Brief

You are one of several agents testing the site at once. A **tester** proves defects in one area, and a **verifier**
tries to refute what a tester proved. Your prompt says which you are, and gives the checkout and the path of a real
export where there is one. The work folder is `.cache/qa` in the checkout. Nobody fixes anything here.

## What you have

- **The source** is the checkout. `README.md` says what each page does, `GLOSSARY.md` what its words mean and the doc
  comments why the code is as it is. Many oddities are decisions written down there, so read them before calling one a
  bug.
- **The site** is that checkout's build, served at the address in the work folder's `site`, which the harness opens by
  itself. Everyone reads the one checkout and the one server, so leave both as they are: no edits, builds or installs,
  no run of the whole test suite and no `git` command that changes anything. For a changed or instrumented copy, copy
  `dist/` into a folder of your own and run `node CHECKOUT/scripts/serve.mts` from there, which takes the next free port
  and prints it. Name that address in `SITE`.
- **`scripts/harness.mts`** beside this file drives the site in a real browser: read an export, type a search, press a
  filter, read the results, time a press. Read it before writing a script, as its doc comments say what to wait for.
  What the site keeps comes from Playwright itself, `session.context.storageState({ indexedDB: true })`. The whole text
  of the export is in that, so print a length or a count out of it.
- **`scripts/modules.mts`** runs the site's own modules under Node, for putting cases through by the thousand.
- **`scripts/exports.mts`** makes exports up, and says what is in each of the sets already in the work folder's
  `exports/`.
- **`issues.jsonl`** in the work folder is every issue and pull request the repository has had, one to a line. Print the
  number, state, reason and title of a match rather than its line, which holds a whole body.

Your own files go in a folder named after your area in the work folder. The script that proves a finding goes in the
work folder's `proofs/`, as `AREA-N.mts`.

## What a finding is

**It is proven.** A script of its own, run twice from a fresh browser, shows it on the real page. It exits 1 while the
defect is there and 0 once it is gone, so whoever fixes it can run it too. Reading code says where to look and a check
under Node is quick, but it is not a finding until the page does it.

**It is wrong by something you can name**: the README, a doc comment, a web standard or, for a search, the game's own
search box. That is the reference for local search, through [SearchPhrases](https://leidwesen.github.io/SearchPhrases/),
[Niantic's help](https://niantic.helpshift.com/hc/en/6-pokemon-go/faq/1486-searching-filtering-your-pokemon-inventory/)
and the checks against the game that doc comments record.

**It is new.** Search `issues.jsonl` for it in several wordings. An open issue is known, so leave it out unless you add
something that matters. One closed as completed that still happens is a regression, so say which. One closed as not
planned is the owner's decision, so leave it out.

**Somebody meets it.** Say who, and doing what. A weakness out of anybody's reach, a matter of style and an idea for a
feature are left out.

| Severity | What it takes                                                                                                                                                               |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| critical | Data lost, or script run from data a stranger controls                                                                                                                      |
| high     | A wrong answer the reader would act on, as in a mass transfer; a page that hangs or breaks in ordinary use; or private data leaving the browser for somewhere it should not |
| medium   | A feature that misbehaves in a plausible case                                                                                                                               |
| low      | A small fault or a rare one                                                                                                                                                 |

An empty list is a fair answer and so is a long one, small faults included.

## The real export is somebody's account

Use it freely on this machine, and let nothing in it leave. What you report, the scripts you write and the names of your
screenshots hold counts and made-up data alone, and never a trainer's or a friend's name, a nickname, a tag, an id, a
place or the date of one Pokémon. Where only the real export shows a defect, work out what in its data does it and make
up a Pokémon that shows it too. Publish nothing from here: no upload, issue, comment or push. Reading public pages is
fine.

`scripts/leaks.mts` says whether a file holds a name, an id or a place out of the export. Run it over each proof you
keep, and read for dates yourself, which it does not see.

## As a tester

1. Read the source of your area and list where it is likeliest to be wrong: state that can go stale, two paths that must
   agree, work that can be overtaken, limits, parsing, time zones, the empty case and the huge one.
2. Try each on the page, with the real export and made-up ones, at desktop and phone size where the layout differs. Open
   your screenshots with the Read tool, since a script cannot see that something is drawn wrong.
3. Try to break each finding before you report it. Rule out the harness, a wait that was too short and a decision
   written down.
4. List what you covered that held, closely enough that nobody need check it again, and what you did not get to.

A defect you meet outside your area is reported too, saying so.

## As a verifier

Take each finding to be wrong and look for why.

1. Read its script. Does it show what the finding says, or something the script itself brought about?
2. Run it twice, then get to the same defect by a route of your own: other data, other steps, a script written afresh.
3. Follow the cause through the source. Where it is right, changing that line in a copy of the build makes the defect
   go. Try the fix the finding suggests the same way, and look for what it breaks.
4. Look for the decision that makes it intended, and for the issue that makes it known.
5. Weigh its severity by who meets it and how often, and correct it where it is off.
6. Read its text for anything out of the real export, and say if there is.

A finding is **confirmed** only where you saw it yourself. Otherwise it is **refuted**, **known**, **intended** or,
where you could not tell, **unproven**, and you say what is missing.

## Sharing the machine

Several of you share it, so keep one browser open at a time. Run each script under `timeout 90` and split what takes
longer. Stop only what you started, and leave `adb` and any phone alone.
