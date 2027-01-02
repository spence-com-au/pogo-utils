# What is in the game and what has a shiny

`src/pokemon/availability.json` lists what is missing: the species and regional variants not in the game yet
(`unreleased`), and those and the costumes with no shiny out (`shinyless`, `shinylessCostumes`).
`pnpm vend:availability` works it out from two lists:

- **PvPoke's game master** marks a Pokémon `released`.
- **Leek Duck's [shiny checklist](https://leekduck.com/shiny/)** dates each shiny, those to come included. A Pokémon
  with a shiny that is out is in the game, whatever PvPoke says.

Both are kept by people, who can be a day or more behind a debut. The workflow picks a debut up by itself once either
has it.

## Something the site has wrong

1. Look for the Pokémon in `availability.json`, by its constant: `PHIONE`, or `Hisuian ZORUA` for a regional variant.
2. Look it up in the two lists, whose addresses are `PVPOKE_GAME_MASTER` in `src/core/pvpoke.mts` and `CHECKLIST` in
   `scripts/vend-availability.mts`. PvPoke is matched by `dex` and a region in `tags`, Leek Duck by `aa_fn`, the
   picture's name.
3. Settle what is true from Niantic's own words: the [news](https://pokemongo.com/en/news), which
   `node .claude/skills/find-missing-events/scripts/read-article.mts <slug>` prints an article of.

Then, by what was found:

- **The lists are right and the site is behind.** Run the vend, or leave it to the workflow.
- **It is in the game and both lists miss it.** Add its constant to `IN_GAME` in `src/pokemon/availability.mts` and run
  the vend. It then counts as in the game with no shiny, until Leek Duck dates one.
- **Its shiny is out and Leek Duck misses it.** Wait for Leek Duck. There is nothing to override a shiny with.
- **A single form is wrong**, not the whole species. That is kept by hand, [as below](#flags-kept-by-hand).

**Editing `availability.json` to be ahead of the lists stops the vend.** Take a name out by hand and every run after it
reads the lists as taking the Pokémon back, and refuses, until they catch up.

## A refusal

`… no longer have <names> in the game, or with a shiny, so nothing is written` means the new list has a name that the
committed one does not. Find which of these it is:

- **The names are new to the site**, after a new version of the `pokemon` package or a region added in `pokedex.ts`. Add
  each to `unreleased` or `shinyless`, whichever the lists say, in the same pull request.
- **The file was edited ahead of the lists.** Put the name back, and use `IN_GAME` where it applies.
- **One of the lists is wrong or changed shape.** Many names at once is this. Wait, or correct the reader in
  `availability.mts`.
- **The site was wrong, and the lists have been put right.** Add the name to the file by hand, once Niantic's news bears
  it out.

Putting a name in the file by hand is safe where the lists agree: the next run writes the same.

## Flags kept by hand

`BY_HAND` in [`src/pokemon/pokedex.ts`](../../../src/pokemon/pokedex.ts) holds what neither list says: which species are
Regional or a Baby, which do not spawn in the wild, the forms each comes in, and any one form that is not in the game or
has no shiny where the rest of its species do.

**A species with no entry counts as spawning in the wild, everywhere.** So each debut needs a look, since many come from
Eggs, raids or research alone, and a wrong flag sends the feed filters after a Pokémon that never spawns. This prints
what has come into the game since a date, which can be no earlier than 25 December 2026, as the file is no older:

```sh
comm -23 \
  <(git show "$(git rev-list -1 --before=<date> HEAD):src/pokemon/availability.json" | jq -r '.unreleased[]' | sort) \
  <(jq -r '.unreleased[]' src/pokemon/availability.json | sort)
```

For each, read the news for how it is caught:

- **Not in the wild:** `doesNotSpawn()`. An event that puts it in the wild counts as spawning.
- **In one part of the world:** `isRegional()`.
- **New forms:** `addForms(…)`, the one the game shows first going first, since it stands for the species. A flag that
  follows a call covers the forms in that call alone.

`src/testing/availability.json` is the tests' frozen copy. Copy the vended file over it only where a test needs a newer
one.
