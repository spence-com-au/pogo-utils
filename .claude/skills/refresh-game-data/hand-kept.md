# Facts kept by hand

The game's text has no name for any costume or background, so the site has only the constant in the game's files, and a
few facts no file states. Each list below says in its own doc comment what it is and where its entries came from. Read
that first, and keep it true.

Take a name from Niantic's [news](https://pokemongo.com/en/news) or from Leek Duck, and from a picture only where
neither has it: the European Space Agency event's `spaceCenterGermany` is the Deutsches Museum. Where you do not know
which event a background came with, its page on [Dittobase](https://dittobase.com/pokemon-go/backgrounds) says. Where
nothing settles one, leave the code and say so, since a wrong name is worse than a code.

## Costumes

`TITLES` in [`src/pokemon/costumes.ts`](../../../src/pokemon/costumes.ts) names a costume by the code the game master
gives it, and `TITLES_BY_SPECIES` one that differs by species. `WORDS` spells out a word cut short or run together.

Look at the costume's icon to see what is worn. One with no icon yet is not out, so leave it until it is.

These are read as the page draws, so there is nothing to vend. `src/pokemon/costumes.test.ts` pins the titles.

## Backgrounds

In [`src/core/node/protocol.mts`](../../../src/core/node/protocol.mts):

- **`CARD_WORDS`** spells out one word of a card's name, for every card with it.
- **`CARD_NAMES`** names one card whole, where its words say too little.
- **`SEASON_TITLES`** gives a season its title by number, once it has a background with a picture. Check that the
  picture is the season's own: the one with `s24_sep_2026` in its name is Pokémon Horizons'.

These are written into the game master, so a change goes through four places:

1. Change the name, and the test in `src/core/node/protocol.test.mts` that pins it.
2. Run `pnpm vend:game-master`.
3. Copy `backgroundNames` into [the tests' copy](SKILL.md#the-tests-copy). A test holds both files to the code.
4. Say in the pull request that a saved search on the old name stops matching, as `background(emea museum 5)` did.

### A background with no number

The export gives a background by number, and only the `LocationCard` enum in `@na-ji/pogo-protos` says which number is
which card. A card the package does not have yet is left out of `data/game-master.json`. To find one, compare each
`locationCardSettings.locationCard` in the raw game master with the enum in
`node_modules/@na-ji/pogo-protos/compiled.d.ts`.

Look for a newer version of the package first, with `pnpm view @na-ji/pogo-protos version`. Failing that,
`UNNUMBERED_CARDS` takes a number by hand, which needs an export holding a Pokémon with that background: match it by the
species and the event, as the comment there does. Write the number and the card, and nothing else of the export.

## Forms

- **`FILED`** in `src/pokemon/forms.ts` is for a form the game master and `pokedex.ts` have different words for.
- **`FORM_SPELLINGS`** in `src/pokemon/names.ts` is for one whose constant lost a hyphen, an accent or a percent sign.
- **`MADE_FORMS`** in `src/organise/made-forms.ts` lists the forms made by fusing a Pokémon or giving it a crown.

## After a rebalance

Each season moves the numbers two hand-kept lists were drawn up from, and nothing fails when they fall behind:

- **`RAID_ATTACKERS`** in `src/organise/raid-attackers.ts`, whose comment gives the method the first draft was ranked
  by.
- **`TRADE_VALUES`** in `src/organise/trade-values.ts`, for the costumes, backgrounds and shinies since its reference
  was last updated.

Both are a matter of judgement, so propose the changes and wait. The same rebalance can make a move legacy, which is
`refresh-search-terms`'s.

## The two packages

Dependabot opens a pull request for each.

- **`@na-ji/pogo-protos`** numbers the backgrounds and the costumes. One that adds a card fails
  `src/core/node/protocol.test.mts`, since the vended names no longer match: run `pnpm vend:game-master` on its branch,
  and copy `backgrounds`, `backgroundNames`, `backgroundImages`, `backgroundEffects` and `profileBackgrounds` into
  [the tests' copy](SKILL.md#the-tests-copy). One that numbers a card in `UNNUMBERED_CARDS` fails
  `src/core/node/download.test.mts` until the entry goes.
- **`pokemon`** is the list of species. A new generation fails the tests until `src/pokemon/generations.ts` has its
  region, its bounds and its three starters, and stops `pnpm vend:availability` until the new species are in
  [`availability.json`](availability.md#a-refusal).
