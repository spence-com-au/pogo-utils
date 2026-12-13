# Glossary

The words this repository uses, and what each one means here. It is for whoever reads and writes the code, people and
agents alike. Use these words in code, comments, commit messages and pull requests, and add a term here when a change
introduces one.

Each table gives a term and its meaning, and under **Code** what the code calls it where that differs. The site's own
text stays plain (see `CLAUDE.md`), so a code word does not belong on a page.

A word that means different things in different areas has an entry in each, qualified so the two cannot be mixed up:
_event feed_ and _nearby feed_ rather than _feed_.

## Shared

| Term            | Meaning                                                                                                                                                                                                                                       | Code                                                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Export**      | PGSharp's whole-account dump, `PGSStats.json`, read off the phone or opened as a file. Everything local search and the Pokédex know about the reader's Pokémon comes from it. Not the site backup, though its code also calls that an export. |                                                                                                                                                    |
| **Game master** | Niantic's data file of every species, form, move and costume.                                                                                                                                                                                 | Three copies share the name: the upstream file, the trimmed `data/game-master.json` that `vend:game-master` keeps, and the frozen copy tests read. |
| **Vend**        | To fetch something on a schedule and commit it under `data/` (`pnpm vend:*`), so the site serves it rather than fetching it at runtime. What it writes is _vended_.                                                                           |                                                                                                                                                    |
| **Site backup** | Settings' file of everything the site keeps in storage under the `pogo-utils:` namespace.                                                                                                                                                     |                                                                                                                                                    |
| **Phone**       | The one Android phone the site or a CLI talks to over ADB. The page _holds_ it through `phoneStore`; a Worker borrows it by _lend_.                                                                                                           |                                                                                                                                                    |
| **Demo phone**  | A pretend phone that answers with a made-up export and a recorded battle.                                                                                                                                                                     |                                                                                                                                                    |
| **Lease**       | A Claude session's turn on the shared phone, taken and refused by `bin/adb`. Development tooling only.                                                                                                                                        |                                                                                                                                                    |

## Search

### The two searches

| Term               | Meaning                                                                                                                                                                                                                            | Code |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| **In-game search** | The search string run in Pokémon GO's own search box. It is the reference: what it finds is right by definition.                                                                                                                   |      |
| **Local search**   | The judge running the query against the reader's export in the browser. It tries to find what in-game search would, and can also ask what in-game search cannot (local-only atoms). Where the two disagree, local search is wrong. |      |

### The query

| Term                          | Meaning                                                                                                                                                                                         | Code                       |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| **Query**                     | What the reader builds on the Search page, held as a tree of pills in groups. Both searches start from it: it is written out as a search string for in-game search and judged for local search. |                            |
| **Tree**                      | The query's structure: groups that hold pills and other groups, each node found by its index path such as `[2,0]`.                                                                              |                            |
| **Group**                     | A node of the tree asking for **all** of its parts (`&`) or **any** of them (`,`).                                                                                                              |                            |
| **Pill**                      | One leaf of the tree, required or ruled out (`!`). A pill is a term, a name, a range or an atom; a _name pill_ or _range pill_ says which.                                                      | `Leaf`, the `.pill` class. |
| **Term**                      | A word the catalogue owns, such as `shiny` or `@fire`, with its label, aliases and spellings. A term in the catalogue places a pill when picked. Older Search comments call it a chip.          |                            |
| **Spellings** and **aliases** | A term's spellings are other words in-game search reads as that term; its aliases are words a reader might type to find it in the catalogue. In-game search reads only spellings.               |                            |
| **Name**                      | A pill holding the reader's own text, which in-game search matches against species, nicknames and tags.                                                                                         |                            |
| **Range**                     | A catalogue entry for a numeric span with its own prefix or suffix, such as `cp` or `attack`.                                                                                                   |                            |
| **Span**                      | The bounds a range pill is written with, such as `cp100-2000` or `4attack`. A range is the kind; a span is one value of it.                                                                     |                            |
| **Atom**                      | A pill written `name(value)`, such as `costume(gofest 2026)` or `tag(keep)`, that local search answers from the export.                                                                         |                            |
| **Native**                    | An atom whose value in-game search can spell, so Copy writes the game's term in its place: `tag(keep)` is copied as `#keep`.                                                                    | `NATIVE`, `native`.        |
| **Local-only**                | An atom in-game search cannot spell. A query holding one runs only in local search, and Copy is turned off.                                                                                     | `localOnly`.               |
| **Mark**                      | The prefixes `@`, `#`, `+`, `<` and `>`.                                                                                                                                                        |                            |
| **Move slot**                 | `@1` to `@4`, Fast, First charged, Second charged and the plus move.                                                                                                                            |                            |
| **Family**                    | A species with everything it evolves from and into, written with `+`.                                                                                                                           |                            |
| **Legacy move**               | A move an Elite TM no longer teaches, from the hand-kept list in `terms.ts`.                                                                                                                    |                            |
| **Shortcut**                  | One of the few words (`mega`, `count`, `dynamax`, `gigantamax`) that is really a span. Read on the way in, never written.                                                                       |                            |

### The search string

| Term              | Meaning                                                                                                                                                                    | Code           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| **Search string** | The full text Copy puts on the clipboard for in-game search.                                                                                                               |                |
| **Clause**        | One `&`-separated part of a search string, a list of alternatives joined with `,`. The search string is the clauses joined with `&`.                                       |                |
| **Compact**       | The toggle that rewrites the tree shorter before it is written, as in `charma` for `charmander`.                                                                           | `optimise.ts`. |
| **Stand-in**      | A search string worked out from the export that finds, over that export, the same Pokémon as a query in-game search cannot run. It holds only for the export it came from. |                |

### Local search

| Term        | Meaning                                                                                                                                                                                                                       | Code                                                 |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **Judge**   | The code that asks a query of each Pokémon in the export.                                                                                                                                                                     | `judge.ts`. Code-only.                               |
| **Verdict** | What the judge says about one Pokémon: **yes**, **no** or **unsure**. Unsure means the export or the game master cannot settle a pill; it stays unsure only where it could change the answer (a _no_ in an `all` settles it). |                                                      |
| **Settle**  | The export settles a pill when it can answer it yes or no for a Pokémon.                                                                                                                                                      | `leftToGame` marks a term or range it never settles. |

### The page

| Term               | Meaning                                                                                                                                                                                               | Code                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **Catalogue**      | Every term, range, atom, named level and move slot the box offers.                                                                                                                                    |                                                   |
| **Completion row** | One entry the box offers as the reader types, headed by its kind ("Status", "Type", "Local only").                                                                                                    |                                                   |
| **Category**       | A heading of related terms in the catalogue, such as Status or Rarity, with its own hue.                                                                                                              |                                                   |
| **Search filter**  | A saved query with a name, either a built-in filter (Apex, Legacy moves, Nundo, Safe to transfer, Special moves, Tradeable) or one of the reader's own. `filter(Name)` is an atom that refers to one. | Storage keys still say `favourites`, an old name. |
| **Results group**  | The results gathered by **Group by**, one card per group with a count.                                                                                                                                |                                                   |
| **Search view**    | The sort and grouping of the results, carried in the link.                                                                                                                                            |                                                   |
| **Detail dialog**  | Everything the export holds for one Pokémon, opened from its result card.                                                                                                                             |                                                   |

## Inventory and phone

| Term               | Meaning                                                                                                                                                                               | Code                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| **Snapshot**       | The parsed export. Not the GO Snapshot catch origin, which Search also has a term for.                                                                                                | `Snapshot`, each Pokémon a `Mon`, converted to a `Row` for search. |
| **Your Pokémon**   | The reader's own Pokémon in the export.                                                                                                                                               | `inventoryStore`, `owned`, rows.                                   |
| **Origin**         | How a Pokémon was obtained, from the export's `ORIGINS` (wild, egg, raid, quest, …). Search's origin terms name the same things in the game's words: `hatched`, `research`, `rocket`. |                                                                    |
| **Bread**          | The game's internal name for Dynamax and Max (`breadMoves`). Code-only; say Max or Dynamax in prose.                                                                                  |                                                                    |
| **Kept export**    | On Android, the export file the reader picked, kept as a file handle and read again each visit.                                                                                       |                                                                    |
| **Held shell**     | One `adb shell` kept open for many commands.                                                                                                                                          |                                                                    |
| **Pokédex walk**   | `pnpm inventory dex`, which pages through the game's Pokédex by screenshot and OCR. Each **tile** is an icon if caught, a **silhouette** if not.                                      |                                                                    |
| **Settled screen** | A screenshot taken once the screen has stopped moving.                                                                                                                                |                                                                    |

## Battle

| Term                             | Meaning                                                                                          | Code |
| -------------------------------- | ------------------------------------------------------------------------------------------------ | ---- |
| **Run**                          | One invocation of the battle bot, playing battle after battle until stopped.                     |      |
| **Mode**                         | **Training** (Team Leader training) or **GBL** (GO Battle League).                               |      |
| **Set**                          | A GBL set of battles.                                                                            |      |
| **Party card**                   | One of the three Pokémon on the party screen.                                                    |      |
| **Lead** and **bench**           | The Pokémon in play, and the two waiting to switch in.                                           |      |
| **Frame kind**                   | What a frame shows: `battle`, `charged`, `playing`, `shield`, `switch` or `other`.               |      |
| **HUD**, **banner** and **band** | The battle screen's names, CP, shields and HP bars; the "X used Y!" line; the strip read by OCR. |      |
| **Throw**                        | Firing a charged move.                                                                           |      |
| **Worth**                        | Power × STAB × effectiveness, used to choose a throw; **worth per energy** divides by its cost.  |      |
| **Counted energy**               | The opponent's energy, worked out from the steps its fast moves take off our HP bar.             |      |
| **Meta**                         | PvPoke's rankings, used to narrow the moves an opponent is assumed to have.                      |      |
| **Battle silhouette**            | A form icon's outline matched against a party card.                                              |      |
| **Frame feed**                   | The stream of frames a battle reader takes.                                                      |      |
| **Overlay**                      | PGSharp's star, toolbar and timer drawn over the game, which readers must ignore.                |      |

## Events

| Term                 | Meaning                                                                                          | Code |
| -------------------- | ------------------------------------------------------------------------------------------------ | ---- |
| **Event feed**       | Leek Duck's event list by way of ScrapedDuck, vended into `data/events-feed.json`.               |      |
| **Local events**     | `data/events.json`, hand-kept events that override event-feed entries with the same `eventID`.   |      |
| **Prune**            | Dropping events that have ended, and the GPX entries that point at them.                         |      |
| **Events view**      | **Cards**, **Calendar** or **Tracks**.                                                           |      |
| **Lane**             | One row of the Tracks view. Not a track, which is a GPX route, though the view is called Tracks. |      |
| **Status**           | Happening now, Upcoming, Date unknown or Recently ended.                                         |      |
| **Type filter**      | An event type turned on or off; its toggle is a **type chip**, which is also the colour key.     |      |
| **Reveals**          | Ended, Undated and Hidden, which show events that are hidden by default.                         |      |
| **Dismiss**          | Hiding one event.                                                                                |      |
| **New** and **seen** | An event is new until the reader has seen it; the record is shared with Notifications.           |      |
| **Recurring types**  | Spotlight Hour, Raid Hour, Max Mondays and seasons, which `events.ics` leaves out.               |      |
| **Notifications**    | New events and new PGSharp and Coin Bag releases.                                                |      |

## Map and GPX

| Term              | Meaning                                                                                                                     | Code   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ------ |
| **Route**         | A GPX track (`<trk>`) drawn on the Map.                                                                                     | Track. |
| **Waypoint**      | A GPX `<wpt>`, a single place to teleport to.                                                                               |        |
| **Entry**         | A route or a waypoint. Its **entry name** is the full name PGSharp knows it by.                                             |        |
| **`pgr` dialect** | The GPX extension fields `country`, `city`, `variant` and `event`. Here `variant` is short or long, not a regional variant. |        |
| **Hidden entry**  | An entry left out of the PGSharp backup with the eye toggle on the Map.                                                     |        |

## Pokédex and game data

| Term                 | Meaning                                                                       | Code                     |
| -------------------- | ----------------------------------------------------------------------------- | ------------------------ |
| **Pokédex mode**     | A tab of the Pokédex page: Pokémon, Shiny, XXL, XXS, 100%.                    |                          |
| **Hunt list**        | The species a mode wants, the list behind a mode and its PGSharp feed filter. | `HUNTS`, `src/filters/`. |
| **Perfect**          | 15/15/15 IVs. Nundo, the opposite, is a built-in Search filter.               |                          |
| **Registered**       | In the reader's Pokédex for a mode.                                           |                          |
| **Released**         | In Pokémon GO at all.                                                         |                          |
| **In the wild**      | Spawns in the wild.                                                           |                          |
| **Pokédex category** | Legendary, Mythical, Ultra Beast, Baby, Regional.                             |                          |
| **Region**           | A generation's region (Kanto, Johto, …).                                      |                          |
| **Regional variant** | A regional form such as Alolan.                                               |                          |
| **Dex number**       | A species' National Pokédex number.                                           |                          |

## Integrations

| Term                  | Meaning                                                                                                            | Code |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ | ---- |
| **PGSharp backup**    | PGSharp's sealed `PGSBackup.dat` the Map writes routes into.                                                       |      |
| **PGSharp favourite** | A route or waypoint saved in the PGSharp backup.                                                                   |      |
| **Nearby feed**       | PGSharp's list of nearby spawns, and its **feed filters** (Shiny Hunting, 100%, XXL, XXS) built from hunt lists.   |      |
| **Narrow**            | Cutting a hunt list down to what the wild can produce.                                                             |      |
| **Display filter**    | Live PokeMap's shiny allowlist the site copies. The watcher calls one a query.                                     |      |
| **Watcher**           | The CLI that polls Live PokeMap and notifies through ntfy.                                                         |      |
| **Release**           | A new version of PGSharp or Coin Bag, vended and shown in Notifications.                                           |      |
| **Coin Bag**          | An app that stands in for the Nintendo Switch's side of Pokémon GO's Bluetooth link. The site tracks its releases. |      |

## Tooling

| Term           | Meaning                                                                                                | Code |
| -------------- | ------------------------------------------------------------------------------------------------------ | ---- |
| **Build step** | One of the `build:*` scripts `pnpm build` runs in order, from `build:clean` to `build:assemble`.       |      |
| **Assemble**   | `build:assemble`, copying the built site into the deploy folder, limited to the `PUBLISHED` allowlist. |      |
| **Namespace**  | The `pogo-utils:` prefix every storage key carries, so the site backup knows what is the site's.       |      |
| **Fixture**    | A recorded capture or export a test reads from disk.                                                   |      |
