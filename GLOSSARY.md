# Glossary

The words this repository uses, and what each one means here. It is for whoever reads and writes the code, people and
agents alike. Use these words in code, comments, commit messages and pull requests, and add a term here when a change
introduces one.

Each entry gives the meaning, then where it helps:

- _Not:_ words to avoid for the same thing, because they drift or mean something else here.
- **Code:** and **UI:** where the code and the site name it differently. The site's own text stays plain (see
  `CLAUDE.md`), so a word marked code-only does not belong on a page.

A word that means different things in different areas has an entry in each, qualified so the two cannot be mixed up:
_event feed_ and _nearby feed_ rather than _feed_.

## Shared

- **Export**: PGSharp's whole-account dump, `PGSStats.json`, read off the phone or opened as a file. Everything local
  search and the Pokédex know about the reader's Pokémon comes from it. _Not:_ the site backup, whose code also says
  export, or Live PokeMap's _Config export_. **UI:** "your export", "your PGSharp export".
- **Game master**: Niantic's data file of every species, form, move and costume. **Code:** three copies share the name:
  the upstream file, the trimmed `data/game-master.json` that `vend:game-master` keeps, and the frozen copy tests read.
- **Vend**: to fetch something on a schedule and commit it under `data/` (`pnpm vend:*`), so the site serves it rather
  than fetching it at runtime. What it writes is _vended_.
- **Site backup**: Settings' file of everything the site keeps in storage under the `pogo-utils:` namespace. _Not:_
  _backup_ alone, which is ambiguous with the PGSharp backup. **UI:** "Backup".
- **Phone**: the one Android phone the site or a CLI talks to over ADB. The page _holds_ it through `phoneStore`; a
  Worker borrows it by _lend_. **UI:** "phone".
- **Demo phone**: a pretend phone that answers with a made-up export and a recorded battle. **UI:** "the demo phone".
- **Lease**: a Claude session's turn on the shared phone, taken and refused by `bin/adb`. Development tooling only.

## Search

### The two searches

- **In-game search**: the search string run in Pokémon GO's own search box. It is the reference: what it finds is right
  by definition. _Not:_ _precise search_, _regular search_, _the game's own search_.
- **Local search**: the judge running the query against the reader's export in the browser. It tries to find what
  in-game search would, and can also ask what in-game search cannot (local-only atoms). Where the two disagree, local
  search is wrong. _Not:_ _imprecise search_, _export search_, _client-side search_. **UI:** "Local only", "Functions
  are local".

### The query

- **Query**: what the reader builds on the Search page, held as a tree of pills in groups. Both searches start from it:
  it is written out as a search string for in-game search and judged for local search. _Not:_ the watcher's query, which
  is a Live PokeMap display filter.
- **Tree**: the query's structure: groups that hold pills and other groups, each node found by its index path such as
  `[2,0]`. _Not:_ _arrangement_.
- **Group**: a node of the tree asking for **all** of its parts (`&`) or **any** of them (`,`). **UI:** "All of these",
  "Any of these". _Not:_ a category, nor a results group.
- **Pill**: one leaf of the tree, required or ruled out (`!`). A pill is a term, a name, a range or an atom; a _name
  pill_ or _range pill_ says which. **Code:** `Leaf`, the `.pill` class. **UI:** never named; the reader just sees it.
  _Not:_ _chip_.
- **Term**: a word the catalogue owns, such as `shiny` or `@fire`, with its label, aliases and spellings. A term in the
  catalogue places a pill when picked. **Code:** `Term`. _Not:_ _chip_, which in Search is an older word for this.
- **Spellings** and **aliases**: a term's spellings are other words in-game search reads as that term; its aliases are
  words a reader might type to find it in the catalogue. In-game search reads only spellings.
- **Name**: a pill holding the reader's own text, which in-game search matches against species, nicknames and tags.
- **Range**: a catalogue entry for a numeric span with its own prefix or suffix, such as `cp` or `attack`. **Code:**
  `Range`. **UI:** "Ranges".
- **Span**: the bounds a range pill is written with, such as `cp100-2000` or `4attack`. A range is the kind; a span is
  one value of it.
- **Atom**: a pill written `name(value)`, such as `costume(gofest 2026)` or `tag(keep)`, that local search answers from
  the export. **Code:** atom. **UI:** "Functions". _Not:_ _call_.
- **Native**: an atom whose value in-game search can spell, so Copy writes the game's term in its place: `tag(keep)` is
  copied as `#keep`. **Code:** `NATIVE`, `native`.
- **Local-only**: an atom in-game search cannot spell. A query holding one runs only in local search, and Copy is turned
  off. **Code:** `localOnly`. **UI:** "Local only".
- **Mark**: the prefixes `@`, `#`, `+`, `<` and `>`. **UI:** "Marks".
- **Move slot**: `@1` to `@4`, Fast, First charged, Second charged and the plus move.
- **Family**: a species with everything it evolves from and into, written with `+`.
- **Legacy move**: a move an Elite TM no longer teaches, from the hand-kept list in `terms.ts`.
- **Shortcut**: one of the few words (`mega`, `count`, `dynamax`, `gigantamax`) that is really a span. Read on the way
  in, never written.

### The search string

- **Search string**: the full text Copy puts on the clipboard for in-game search. _Not:_ _query_, which is the tree it
  comes from.
- **Clause**: one `&`-separated part of a search string, a list of alternatives joined with `,`. The search string is
  the clauses joined with `&`.
- **Compact**: the toggle that rewrites the tree shorter before it is written, as in `charma` for `charmander`.
  **Code:** `optimise.ts`. **UI:** "Compact".
- **Stand-in**: a search string worked out from the export that finds, over that export, the same Pokémon as a query
  in-game search cannot run. It holds only for the export it came from. **UI:** "Copy a search for these". _Not:_ a test
  double.

### Local search

- **Judge**: the code that asks a query of each Pokémon in the export. **Code:** `judge.ts`. Code-only.
- **Verdict**: what the judge says about one Pokémon: **yes**, **no** or **unsure**. Unsure means the export or the game
  master cannot settle a pill; it stays unsure only where it could change the answer (a _no_ in an `all` settles it).
  **UI:** "Can't check … against your export", and "Run this search in the game instead".
- **Settle**: the export settles a pill when it can answer it yes or no for a Pokémon. **Code:** `leftToGame` marks a
  term or range it never settles.

### The page

- **Catalogue**: every term, range, atom, named level and move slot the box offers. **UI:** "the list".
- **Completion row**: one entry the box offers as the reader types, headed by its kind ("Status", "Type", "Local only").
- **Category**: a heading of related terms in the catalogue, such as Status or Rarity, with its own hue. **Code:**
  `Category`. _Not:_ a group of the tree, nor a Pokédex category.
- **Search filter**: a saved query with a name, either a built-in filter (Apex, Legacy moves, Nundo, Safe to transfer,
  Special moves, Tradeable) or one of the reader's own. `filter(Name)` is an atom that refers to one. **Code:** storage
  keys still say `favourites`, an old name. _Not:_ _favourite_, _preset_. **UI:** "Filters".
- **Results group**: the results gathered by **Group by**, one card per group with a count. _Not:_ a group of the tree.
- **Search view**: the sort and grouping of the results, carried in the link. _Not:_ an Events view.
- **Detail dialog**: everything the export holds for one Pokémon, opened from its result card.

## Inventory and phone

- **Snapshot**: the parsed export. **Code:** `Snapshot`, each Pokémon a `Mon`, converted to a `Row` for search. _Not:_
  the GO Snapshot catch origin.
- **Your Pokémon**: the reader's own Pokémon in the export. **UI:** "Your Pokémon". **Code:** `inventoryStore`, `owned`,
  rows. _Not:_ _collection_, _storage_ in prose.
- **Origin**: how a Pokémon was obtained, from the export's `ORIGINS` (wild, egg, raid, quest, …). Search's origin terms
  name the same things in the game's words: `hatched`, `research`, `rocket`.
- **Bread**: the game's internal name for Dynamax and Max (`breadMoves`). Code-only; say Max or Dynamax in prose.
- **Kept export**: on Android, the export file the reader picked, kept as a file handle and read again each visit.
  **UI:** "Refresh", "Forget".
- **Held shell**: one `adb shell` kept open for many commands.
- **Pokédex walk**: `pnpm inventory dex`, which pages through the game's Pokédex by screenshot and OCR. Each **tile** is
  an icon if caught, a **silhouette** if not.
- **Settled screen**: a screenshot taken once the screen has stopped moving.

## Battle

- **Run**: one invocation of the battle bot, playing battle after battle until stopped. **UI:** "Running…", "Stop".
- **Mode**: **Training** (Team Leader training) or **GBL** (GO Battle League). _Not:_ a Pokédex mode.
- **Set**: a GBL set of battles.
- **Party card**: one of the three Pokémon on the party screen. _Not:_ _card_ alone.
- **Lead** and **bench**: the Pokémon in play, and the two waiting to switch in.
- **Frame kind**: what a frame shows: `battle`, `charged`, `playing`, `shield`, `switch` or `other`.
- **HUD**, **banner** and **band**: the battle screen's names, CP, shields and HP bars; the "X used Y!" line; the strip
  read by OCR.
- **Throw**: firing a charged move.
- **Worth**: power × STAB × effectiveness, used to choose a throw; **worth per energy** divides by its cost.
- **Counted energy**: the opponent's energy, worked out from the steps its fast moves take off our HP bar.
- **Meta**: PvPoke's rankings, used to narrow the moves an opponent is assumed to have.
- **Battle silhouette**: a form icon's outline matched against a party card. _Not:_ a Pokédex-walk silhouette.
- **Frame feed**: the stream of frames a battle reader takes. _Not:_ the event feed or the nearby feed.
- **Overlay**: PGSharp's star, toolbar and timer drawn over the game, which readers must ignore.

## Events

- **Event feed**: Leek Duck's event list by way of ScrapedDuck, vended into `data/events-feed.json`. _Not:_ _feed_
  alone.
- **Local events**: `data/events.json`, hand-kept events that override event-feed entries with the same `eventID`.
- **Prune**: dropping events that have ended, and the GPX entries that point at them.
- **Events view**: **Cards**, **Calendar** or **Tracks**. _Not:_ the Search view.
- **Lane**: one row of the Tracks view. _Not:_ _track_, which is a GPX route.
- **Status**: Happening now, Upcoming, Date unknown or Recently ended.
- **Type filter**: an event type turned on or off; its toggle is a **type chip**, which is also the colour key. _Not:_ a
  Search filter.
- **Reveals**: Ended, Undated and Hidden, which show events that are hidden by default.
- **Dismiss**: hiding one event. **UI:** "Dismiss this event", "Restore this event".
- **New** and **seen**: an event is new until the reader has seen it; the record is shared with Notifications.
- **Recurring types**: Spotlight Hour, Raid Hour, Max Mondays and seasons, which `events.ics` leaves out.
- **Notifications**: new events and new PGSharp and Coin Bag releases. **UI:** "Notifications".

## Map and GPX

- **Route**: a GPX track (`<trk>`) drawn on the Map. **Code:** track. **UI:** "route".
- **Waypoint**: a GPX `<wpt>`, a single place to teleport to.
- **Entry**: a route or a waypoint. Its **entry name** is the full name PGSharp knows it by.
- **`pgr` dialect**: the GPX extension fields `country`, `city`, `variant` and `event`. _Not:_ a regional variant, for
  `variant`, which here is short or long.
- **Hidden entry**: an entry left out of the PGSharp backup with the eye toggle on the Map.

## Pokédex and game data

- **Pokédex mode**: a tab of the Pokédex page: Pokémon, Shiny, XXL, XXS, 100%. _Not:_ a battle mode.
- **Hunt list**: the species a mode wants, the list behind a mode and its PGSharp feed filter. **Code:** `HUNTS`,
  `src/filters/`. **UI:** "Hunts", "On a hunt list". _Not:_ _checklist_, _filter_.
- **Perfect**: 15/15/15 IVs. **Code:** perfect. **UI:** "100%". _Not:_ _hundo_ in prose; Nundo, the opposite, is a
  filter's name.
- **Registered**: in the reader's Pokédex for a mode.
- **Released**: in Pokémon GO at all. _Not:_ an app release. **UI:** "In Pokémon GO", "Not released yet".
- **In the wild**: spawns in the wild.
- **Pokédex category**: Legendary, Mythical, Ultra Beast, Baby, Regional. _Not:_ a Search category.
- **Region**: a generation's region (Kanto, Johto, …). _Not:_ a regional variant.
- **Regional variant**: a regional form such as Alolan.
- **Dex number**: a species' National Pokédex number. _Not:_ _dex_ alone.

## Integrations

- **PGSharp backup**: PGSharp's sealed `PGSBackup.dat` the Map writes routes into. _Not:_ the site backup.
- **PGSharp favourite**: a route or waypoint saved in the PGSharp backup. _Not:_ the game's Favorite flag, nor a Search
  filter.
- **Nearby feed**: PGSharp's list of nearby spawns, and its **feed filters** (Shiny Hunting, 100%, XXL, XXS) built from
  hunt lists. _Not:_ the event feed.
- **Narrow**: cutting a hunt list down to what the wild can produce.
- **Display filter**: Live PokeMap's shiny allowlist the site copies. The watcher calls one a query. _Not:_ a Search
  filter.
- **Watcher**: the CLI that polls Live PokeMap and notifies through ntfy.
- **Release**: a new version of PGSharp or Coin Bag, vended and shown in Notifications. _Not:_ a released species.
- **Coin Bag**: an app that stands in for the Nintendo Switch's side of Pokémon GO's Bluetooth link. The site tracks its
  releases.

## Tooling

- **Build step**: one of the `build:*` scripts `pnpm build` runs in order, from `build:clean` to `build:assemble`.
- **Assemble**: `build:assemble`, copying the built site into the deploy folder, limited to the `PUBLISHED` allowlist.
- **Namespace**: the `pogo-utils:` prefix every storage key carries, so the site backup knows what is the site's.
- **Fixture**: a recorded capture or export a test reads from disk.
