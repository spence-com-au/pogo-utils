---
name: refresh-game-data
description: >-
  Keeps the game data and pictures the site vends up to date: the game master, the backgrounds' pictures and stills, the
  Pokémon icons, the battle silhouettes, which Pokémon are in the game or have a shiny, the PvP meta and the names and
  flags kept by hand beside them. Use this whenever the user asks to update, vend, find or regenerate any of those, says
  a background, icon, silhouette, shiny, costume name or new Pokémon is missing or wrong on the site, wants a routine
  maintenance pass over the data or asks why the Vend workflow failed or refused. Events are `find-missing-events`'s,
  and search terms and legacy moves are `refresh-search-terms`'s.
---

# Refreshing the game data

The [Vend workflow](../../../.github/workflows/vend.yaml) already fetches nearly all of this and pushes what moved to
`master`, several times a day. So a request to update something often ends with finding that it is up to date, and what
is left for a person is one of three things:

- **A refusal:** a vend that stopped because what it downloaded looks wrong.
- **A gap:** something upstream does not have. No vend mentions one, and the workflow's `Assets` job only a missing
  picture of something that is out.
- **A fact kept by hand:** a name or a flag no upstream states.

| To update                                         | Where it comes from                                                                                                                                                   | Run                                                | Where that is not enough                         |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------ |
| The game master, and the lists made from it       | [`alexelgt/game_masters`](https://github.com/alexelgt/game_masters), with the English text in `pogo_assets` and the numbering in `@na-ji/pogo-protos`                 | `pnpm vend:game-master`                            | [The game master](#the-game-master)              |
| The backgrounds' pictures                         | `pogo_assets`. Stills are found by hand, [on Dittobase first](backgrounds.md#finding-a-still)                                                                         | `pnpm vend:game-master`                            | [`backgrounds.md`](backgrounds.md)               |
| The Pokémon icons, and a Mega's debut             | `pogo_assets`. The day is set by hand, from Leek Duck or Niantic's news                                                                                               | `pnpm vend:game-master`, which vends their names   | [`icons.md`](icons.md)                           |
| The battle silhouettes                            | Made from the icons in `pogo_assets`                                                                                                                                  | `pnpm vend:silhouettes`                            | [`icons.md`](icons.md#battle-silhouettes)        |
| What is in the game, and what has a shiny         | [PvPoke](https://github.com/pvpoke/pvpoke)'s game master and Leek Duck's [shiny checklist](https://leekduck.com/shiny/)                                               | `pnpm vend:availability`                           | [`availability.md`](availability.md)             |
| The PvP meta                                      | PvPoke's game master and its rankings                                                                                                                                 | `pnpm vend:meta`                                   | [`hand-kept.md`](hand-kept.md#after-a-rebalance) |
| The PGSharp and Coin Bag releases                 | Where [PGSharp](https://www.pgsharp.com)'s download link leads, and the latest release of [`na-ji/pokemon-go-coin-bag`](https://github.com/na-ji/pokemon-go-coin-bag) | `pnpm vend:pgsharp`, `pnpm vend:coin-bag`          | The script's own header                          |
| Costume, background and form names                | Niantic's [news](https://pokemongo.com/en/news), Leek Duck or the picture itself                                                                                      | Nothing: they are kept by hand                     | [`hand-kept.md`](hand-kept.md)                   |
| A `pokemon` or `@na-ji/pogo-protos` Dependabot PR | npm                                                                                                                                                                   | `pnpm vend:game-master` on its branch, if it fails | [`hand-kept.md`](hand-kept.md#the-two-packages)  |

`pogo_assets` is a fork of PokeMiners' repository, [`JabLuszko/pogo_assets`](https://github.com/JabLuszko/pogo_assets)
for now. `REPOSITORY` in [`src/pokemon/pogo-assets.ts`](../../../src/pokemon/pogo-assets.ts) says which, and the README
[says why](../../../README.md#where-the-pictures-come-from).

The header of each `scripts/vend-*.mts` says what it reads, writes and refuses, and why. Read it before changing one.

For a routine pass, work through all three steps below. For one thing that is missing or wrong, start at the first step
all the same: it is what tells a stale site from a gap.

## 1. See what the workflow has done

```sh
gh run list --workflow vend.yaml --limit 5
```

Where the last run passed, the site has what upstream has, and a thing still missing is a gap. Where one failed, read
`gh run view <run id> --log-failed` and sort each failed job into one of these:

- **A push race:** `! [rejected] master -> master (non-fast-forward)`. A pull request merged while the leg ran. The next
  run does the same work again, so there is nothing to fix.
- **An outage:** a URL with a status or a timeout after it, as `…/gamemaster.json: 503 Backend.max_conn reached`. The
  next run asks again.
- **A refusal:** a sentence saying what is wrong with the data. It fails on every run until somebody acts, so look it up
  under [Refusals](#refusals).
- **A missing picture:** `There is no picture of:` from the `Assets` job, which runs `pnpm check:assets` after the
  vends. What it names is out and has no picture here, so look for each as in [step 3](#3-look-for-gaps).

Done when every failed job has its kind, and a race or an outage has a later run where that job passed.

## 2. Vend by hand

Skip this where every leg has just passed and nothing of yours needs it. Otherwise vend in a worktree of its own, with
`git lfs checkout` run, as `CLAUDE.md` says. `pnpm vend:game-master` goes first where several are wanted, since
`vend:availability` and `vend:meta` read the file it writes. Then look at `git status --short`:

- **Nothing changed** means upstream has nothing newer, which is the answer to give. `pnpm check:game-master` says when
  the game master was last dumped.
- **Something changed** is what the workflow will push by itself on its next run. Put back each file the vend wrote with
  `git checkout -- <file>`, and delete any new picture in `data/backgrounds/`, unless it belongs with a change of yours:
  a name in `protocol.mts`, a new source or a package bump, which the tests hold the vended files to.

Leave `pnpm vend:events` to the workflow. It stamps, renames and adopts events as it goes, which `find-missing-events`
explains.

## 3. Look for gaps

```sh
node .claude/skills/refresh-game-data/scripts/find-gaps.mts
```

It reads the checkout alone and prints each list with its count. What to do about one is in:

- **Backgrounds whose picture `pogo_assets` lacks:**
  [`backgrounds.md`](backgrounds.md#finding-a-picture-pogo_assets-lacks).
- **Backgrounds too dark to draw, or drawn without their effect:** [`backgrounds.md`](backgrounds.md#finding-a-still).
- **Backgrounds named by a number:** [`hand-kept.md`](hand-kept.md#backgrounds).
- **Species, Megas and costumes with no picture:** [`icons.md`](icons.md#finding-a-missing-one). `pnpm check:assets`
  says which are out.
- **Costumes named by a code:** [`hand-kept.md`](hand-kept.md#costumes).

Two things it cannot see, so look on every pass, going back a month unless you know when somebody last did:

- [A Mega with a picture before it is out](icons.md#a-mega-that-is-still-to-come)
- [The flags of each new arrival](availability.md#flags-kept-by-hand)

Many of the backgrounds have been looked for before.
[spence-com-au/pogo-utils#1705](https://github.com/spence-com-au/pogo-utils/issues/1705) lists the ones Bulbagarden
Archives has art for, which the user has to save by hand, and the ones no source had any for in December 2026. Match its
rows by effect, since some names have changed. On a routine pass a row it covers needs only a look at Dittobase's list.

Done when each row is filled, filed in an issue or reported with where it was looked for.

## The game master

It is `alexelgt/game_masters`'s dump of the game's own file, made by a bot about once a day. `GAME_MASTER` in
[`src/core/node/download.mts`](../../../src/core/node/download.mts) is the one place its address is.
`data/game-master-version.json` says which dump the site has, in the same two fields as the `timestamp.json` beside the
dump, so the site is behind only where the two differ.

`pnpm check:game-master` fails once the last dump is over ten days old, since a bot that has stopped looks just like a
game that has not changed. Look at the repository's commits and issues for why. A replacement has to be the same array
of `{ templateId, data }`, be newer than the one vended and have a version to read in `gameMasterVersion`. PokeMiners'
copy had missed a season's rebalance when `f25be6eb` compared the two.

### The tests' copy

The tests read `src/testing/game-master.json`, a frozen copy, so that a vend cannot break them. Leave it alone unless a
test needs something newer or you changed a name it holds. Then copy across only the table that moved, which leaves the
figures the other tests pin where they are:

```sh
node -e '
const { readFileSync, writeFileSync } = require("node:fs");
const [site, frozen] = ["data/game-master.json", "src/testing/game-master.json"];
const data = JSON.parse(readFileSync(frozen, "utf8"));
for (const table of process.argv.slice(1)) data[table] = JSON.parse(readFileSync(site, "utf8"))[table];
writeFileSync(frozen, JSON.stringify(data));
' backgroundNames && pnpm exec prettier --write src/testing/game-master.json
```

## Refusals

| It says                                                                                    | What happened                                              | What to do                                                                                                                                            |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `… no longer have <names> in the game, or with a shiny`                                    | A list came back short, or the site was marked ahead of it | [`availability.md`](availability.md#a-refusal)                                                                                                        |
| `PvPoke ranks <names>, which no form in the game master matches`                           | PvPoke has a Pokémon first, or spells it its own way       | Run `pnpm vend:game-master` and try again. Still refused, match the spelling in `src/organise/pvp-meta.mts`                                           |
| `PvPoke ranks <n> Pokémon in <league> League, short of …`                                  | The rankings came back short                               | Wait for PvPoke                                                                                                                                       |
| `the icon index could not be read`, `the listing of … could not be read`                   | GitHub's API refused, or upstream moved the directory      | The API allows 60 requests an hour without a `GITHUB_TOKEN` in the environment. If the directory has moved, change it in `src/pokemon/pogo-assets.ts` |
| `the game master gives no …`, `no background the game master names is in the listing of …` | A field was renamed or respelt                             | Find the template in the raw dump, then correct its reader in `src/core/node/templates.mts` or `protocol.mts`                                         |
| `only <n> of <m> form icons could be had`, `<n> of <m> pictures could not be had`          | Downloads failed twice over                                | Run it again. For pictures, a second run asks only for the ones it lacks                                                                              |
| `The game master was last dumped at …`                                                     | The bot has stopped                                        | [The game master](#the-game-master). The leg's own commit has already landed                                                                          |

A refusal protects the site, which keeps the last good file. So correct the reader or wait for the source, and keep the
check.

## Landing it

1. Stage the paths you touched. For a game master vend they are the leg's `files` in `vend.yaml`.
2. Run `pnpm lint`, then `pnpm test --changed origin/master`, then the tests that read the vended files off the disk,
   which `--changed` cannot see:

   ```sh
   pnpm test $(git grep -l siteGameMaster -- '*.test.*')
   ```

3. Where the change is something a page draws, take its before and after with `pnpm shot`.
4. Credit a new source of pictures or data in the README's [License](../../../README.md#license) section.
