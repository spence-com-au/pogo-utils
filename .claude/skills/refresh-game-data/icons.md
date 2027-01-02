# Icons and silhouettes

## Pokémon icons

The site keeps no icon of its own. A page loads each from `pogo_assets` on GitHub as it draws it, from `ICON_BASE` in
[`src/pokemon/pogo-assets.ts`](../../../src/pokemon/pogo-assets.ts). What is vended is which icons there are:
`pnpm vend:game-master` reads the directory's listing and gives each form, costume and Mega in `data/game-master.json`
the name of its file, or null.

A name is built from parts, in this order: `pm<dex>`, `.f<FORM>`, `.c<COSTUME>`, `.g2` for a female, `.s` for a shiny
and `.icon.png`. A Mega is a form, as in `pm36.fMEGA.icon.png`. A costume can be either part, as in
`pm1.cJAN_2020_NOEVOLVE.icon.png` and `pm465.fWINTER_2026_01.g2.s.icon.png`, a shiny female Tangrowth's.

### Finding a missing one

1. List what the site's own copy has for the species, with `REPOSITORY`'s owner:

   ```sh
   gh api 'repos/<owner>/pogo_assets/git/trees/master:Images%2FPokemon%20-%20256x256%2FAddressable%20Assets' \
     --jq '.tree[].path | select(startswith("pm36."))'
   ```

2. **The file is there, and the vended name is null or another's.** Upstream spells it in a way the reader does not try.
   Correct `iconName` in `src/core/node/templates.mts`, or the reader beside it for a costume, a female or a Gigantamax,
   and vend.
3. **The file is not there.** Ask the other copies the same,
   [as for a background's picture](backgrounds.md#finding-a-picture-pogo_assets-lacks), and offer the same choice. An
   icon found anywhere else has no place to go: the silhouettes and the battle tool read this directory too.
4. **No copy has it.** The game has not shipped it yet, which is usual for a costume or a Mega that is still to come. A
   species with none at all draws PokeAPI's pixel sprite until then.

### A Mega that is still to come

`pogo_assets` gets a Mega's icon two or three weeks before the Mega is out, and the Pokédex gives it a tile as soon as
it has one. No vend or test notices. So look up each Mega that a vend has just given an icon, which this lists by file
name:

```sh
git log -p --since=<date> --format= -- data/silhouettes.json | grep -E '^\+.*\.fMEGA'
```

One that is still to come goes in `COMING_MEGAS` in `src/pokedex/entry-tiles.ts` by its name in the `megas` of
`data/game-master.json`, with its day and the page that says so. Its tile then appears on the day by itself. Take out
any whose day has passed.

## Battle silhouettes

`data/silhouettes.json` holds every form icon's outline, which the battle tool reads a party card against. They are
generated from the icons, so there is nothing to look for:

```sh
pnpm vend:silhouettes
```

The first run downloads some 1,400 icons, in under a minute, and a later one only those that are new or have changed.
`pnpm vend:game-master` runs it by itself, but only where the icons' names have changed. Run it by hand where they have
not:

- **An icon was redrawn under the same name.** No vend notices. A run with no diff means no outline has moved.
- **The way an icon is outlined changed**: `GRID`, `CARD_HALF`, `ICON` or `silhouetteOfIcon` in
  `src/core/silhouettes.mts`.

`src/core/silhouettes.test.mts` outlines the icons kept in `src/tools/battle/fixtures/icons/` and holds the vended ones
to them. Where a redrawn icon is one of those, replace its copy there with upstream's in the same commit.

The silhouettes on an empty Pokédex tile are another thing: `src/pokedex.css` paints the icon in one colour as the page
draws it, so a wrong one there is a wrong icon.
