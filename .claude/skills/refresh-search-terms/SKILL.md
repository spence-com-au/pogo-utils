---
name: refresh-search-terms
description: >-
  Audits the Search page's hand-kept facts — the legacy moves list, the search terms and the mega and buddy levels in
  `src/search/terms.ts`, the precedence rule and negation caveats in `src/search/clauses.ts` and the species that cannot
  be traded in `src/pokemon/trades.ts` — against Niantic's help articles, the SearchPhrases community list, p337 and the
  raw game master, then proposes the edits. Use this whenever the user asks to refresh, audit or update the search terms
  or search logic, asks whether the legacy moves are current, mentions a new search keyword or mega level, or a season's
  move rebalance has landed.
---

# Refreshing the search terms

Most of what the Search page knows is derived: species, forms, types and movesets come from the game master that
`pnpm vend:game-master` writes to `data/game-master.json`. What this skill audits is the rest, the facts transcribed by
hand because that file does not have them, each with the source it was read off named in its doc comment:

- **`LEGACY_MOVES`** in `src/search/terms.ts`: each species beside a move it can no longer learn, dated by the doc
  comment above it, which says p337 "listed them on" a given day.
- **The terms**: `CATEGORIES`, `RANGE_TABLE`, `SHORTCUTS` and `BUDDY_LEVELS` in the same file, including the `max` of
  `megalevel` and `buddylevel`.
- **The precedence rule** the whole of `src/search/clauses.ts` rests on: a `,` binds tighter than an `&`.
- **The negation caveats**: `MISHANDLED` in the same file, the IV, mega level and buddy level terms whose negation the
  game gets wrong, read off SearchPhrases and the Reddit thread it cites for the buddy level.
- **The regional forms a region term keeps out**: `excludedBy` in the same file, read off the `{region}` row of
  SearchPhrases and checked in the game (#3846).
- **The species that cannot be traded**: `NEVER_TRADED` and `TRADED_MYTHICALS` in `src/pokemon/trades.ts`, which the
  `tradeable` built-in filter and the Pokédex's Lucky tiles read: Zygarde, Eternatus and every Mythical but Meltan and
  Melmetal. Organise reads `NEVER_TRADED` too, in `isTradeable` in `src/organise/default-strategy.ts`, so a species
  added or taken out also changes what it offers for a Remote Trade.

The job ends on a report and a wait. Every source but the game master is a page written for people, and its claims need
judging before any of them reaches the code.

## The sources

Five, fixed, so one run compares with the next.

| Source                                                                                                                    | Authority for                                  | Read                                   |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------- |
| [Niantic FAQ 1486](https://niantic.helpshift.com/hc/en/6-pokemon-go/faq/1486-searching-filtering-your-pokemon-inventory/) | the official vocabulary and syntax, `buddy0–5` | the whole article                      |
| [Niantic FAQ 3331](https://niantic.helpshift.com/hc/en/6-pokemon-go/faq/3331-how-can-i-increase-a-pokemon-s-mega-level/)  | how many mega levels there are                 | the whole article                      |
| [SearchPhrases](https://leidwesen.github.io/SearchPhrases/js/code.js)                                                     | community-found terms and the precedence quote | the `phraseData` array only            |
| [p337 legacy moves](https://www.p337.info/pokemongo/pages/legacy-moves/)                                                  | which moves are legacy, per species            | the legacy table                       |
| [The raw game master](https://raw.githubusercontent.com/alexelgt/game_masters/master/GAME_MASTER.json)                    | which species can be traded                    | `isTradable` in each `pokemonSettings` |

SearchPhrases is three tables in one page, and only one is the storage search this site writes for: `phraseData`. The
other two, `friendData` and `dexData`, describe different search boxes with their own rules, so a claim read off them
says nothing about storage. Its tables live in `js/code.js` rather than the page's HTML, which is why that is the URL.

## Reading them

Download each source with `curl -sL` into its own file in the scratchpad and read the file. The finding is often a row
that is missing, so read the bytes the site served: a summarising fetch tool can drop a row or tidy a table into one the
page never had.

Each download proves itself before anything is compared against it. A non-200 status, a file without the article's
title, a `code.js` without `phraseData`, a p337 page without `Roar of Time` or a game master without `isTradable` means
the source moved or changed shape: stop and report it as unread rather than diffing against an empty table.

## The checks

Work through all six. Each ends when every row on both sides is accounted for — matched, proposed or reported.

1. **The precedence quote.** Find `always considering ,s nested inside &s` in `phraseData`'s source, beside the
   `meowth,alola&vulpix,galar` example. Gone or reworded is the most serious finding there is: every search string the
   site writes assumes it.
2. **The terms.** Compare every term in `phraseData` and FAQ 1486 with the terms, prefixes and shortcuts in `terms.ts`,
   both ways. A source term the site lacks is a candidate. A site term a source now says is gone, renamed or broken is a
   defect. Then read the notes beside every term the site already has, which is where a matched term hides a defect: a
   note can break a fact its group declares (Eternatus is no gender, so Gender is not `exhaustive`), a reading the
   writer or `parse.ts` assumes (a bare `distance{N}` is a ceiling) or a claim the page's help or `judge.ts` makes
   (`megaevolve` weighs the Pokémon's own Mega Energy).
3. **The levels.** Compare the mega levels FAQ 3331 names with `megalevel`'s `max`, and the buddy levels FAQ 1486 and
   `phraseData` give with `buddylevel`'s `max` and `BUDDY_LEVELS`. The doc comment above `RANGE_TABLE` says why each
   ceiling is what it is; a source that now settles what it left open is a proposal.
4. **The legacy moves.** Compare p337's table with `LEGACY_MOVES`, both ways. A test in `src/search/terms.test.ts`
   proves each row's spelling and prefixes against the game master, so what is left for each row to add is judgement:
   - **Resolve p337's spelling** to a move `name` in `data/game-master.json`'s `moves`, lower-cased as the existing rows
     are. p337 writes names for people.
   - **Choose a slot.** The game completes a move's name, so `@acid` also matches Acid Spray, which Muk learns now.
     Where the term starts another move its species learns, qualify it as `@1acid` is: `@1` is the fast slot. A charged
     move has two slots, `@2` the first and `@3` the second, and either qualifier misses the Pokémon holding the move in
     the other, so a charged row that needs qualifying is reported rather than proposed. So is a row whose term starts
     another move in the same slot, which no qualifier can tell apart.
   - **Read the doc comment above `LEGACY_MOVES`** before proposing a row for a species with forms or dropping one p337
     does not list: it covers the forms the search cannot name, the rows that come from another source and the event
     moves p337 lists that are left out.
5. **The caveats.** Compare what `phraseData` says the game does with a negated IV, mega level or buddy level term with
   `MISHANDLED`, both ways. A caveat the source no longer gives, or one it now gives that `MISHANDLED` lacks, is a
   defect: the page warns of a bug Niantic has fixed, or writes a negation the game misreads without a word. Compare the
   `{region}` row's notes with `excludedBy` the same way.
6. **The species that cannot be traded.** List the species with no `isTradable` in the game master, a species being a
   dex number none of whose templates has it, and compare them with what the `tradeable` built-in filter rules out, both
   ways. Two differences are already settled. The doc comment above the filter names seven forms the game has no search
   term for, and the one above `TRADED_MYTHICALS` leaves out Pecharunt until it is in the game, which
   `src/pokemon/availability.json` says.

**A site term no source mentions is unverified, not gone.** These pages document terms rather than list every one, so
report it for the user to try in the game. Only a source saying a term is gone, or the user's own check on the phone,
justifies proposing its removal.

## The report

Report in the chat, in this order, then wait for the user:

1. **Anything that makes strings the site already writes wrong**: the precedence quote changed, a term the site writes
   that a source says is gone, a `LEGACY_MOVES` row that neither p337 nor its doc comment accounts for, a negation
   caveat that no longer or not yet matches `phraseData`, a species the `tradeable` built-in filter gets wrong. These
   are live, so they lead.
2. **`LEGACY_MOVES` changes**: each with p337's row, the exact line to add or delete and, for an addition, the prefix
   matches found and the slot chosen.
3. **Terms and levels the site lacks**, each as a `feature-request` candidate. A new term is a new pill with its own
   label and group, which is a feature rather than a refresh.
4. **Unverified terms**: site terms no source mentions, for the user to try in the game.
5. **What each source showed unchanged**, one line apiece, plus any source reported unread. A report listing only
   differences reads the same as one whose sources were never opened.

## Landing the approved changes

1. Edit `src/search/terms.ts`, `src/search/clauses.ts` or `src/pokemon/trades.ts`, and set the date after "listed them
   on" in the doc comment above `LEGACY_MOVES` to the day p337 was read. A ceiling that changes takes its doc comment
   with it, since that comment says why the ceiling is what it is.
2. Run `pnpm lint` and `pnpm test src/search`. The `legacymoves` query is generated from `LEGACY_MOVES` by
   `legacySearch()`, and `src/search/query.test.ts` pins what comes of it: `meant.legacymoves` lists the names in the
   order it writes them, each move's species and then the move, and `sent.legacymoves` and `compact.legacymoves` hold
   the clauses it goes out as, plain and with Compact on. A species or move added or dropped changes all three, so
   update them to match.
3. Commit and open one pull request for the run, as the repository's `CLAUDE.md` and pull request rules say.
4. File each approved term or level candidate with the `feature-request` skill, naming the source and quoting the row,
   and link the issues from the pull request.
