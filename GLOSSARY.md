# Glossary

The words this repository uses, and what each one means here. It is for whoever reads and writes the code, people and
agents alike. Use these words in code, comments, commit messages and pull requests, and add a term here when a change
introduces one.

A word that means different things in different areas has an entry in each, qualified so the two cannot be mixed up:
_event feed_ and _nearby feed_ rather than _feed_.

## Shared

- **Demo phone:** A pretend phone that answers with a made-up export and a recorded battle.
- **Drive copy:** The one site backup kept in the reader's Google Drive, in a folder only this site can open. Each save
  replaces it.
- **Export:** PGSharp's whole-account dump, `PGSStats.json`, read off the phone or opened as a file. Everything local
  search and the Pokédex know about the reader's Pokémon comes from it. Not the site backup, though its code also calls
  that an export.
- **Fragment route:** The page and the query string a fragment names, as in `#/pokedex?q=pika`. The router's `Route`,
  `Arrival` and `route.query` are this, so its query string is the page's own state, not a Search query. Not a GPX
  route, which is on the Map.
- **Game master:** The game's data file of every species, form, move and costume.
- **Game master version:** Which game master the site has, in two halves: `batchId`, the number the game's servers give
  it, and `uploadTime`, when the copy that was vended went up on GitHub.
- **Lease:** A Claude session's turn on the shared phone, taken and refused by `bin/adb`. Development tooling only.
- **Phone:** The one Android phone the site or a CLI talks to over ADB. The page _holds_ it through `phoneStore`; a
  Worker borrows it by _lend_.
- **Phone log:** The entries saying what the site or a CLI sent to the phone, how long it took and how much came back,
  never what came back nor a phone's serial number. In the browser they go to the console always, at `debug`, and a
  failure at `warn`; a CLI writes them to stderr under `--debug`.
- **Phone turn:** Which of the site's browser tabs may hold the phone: one at a time, the rest waiting in line on a Web
  Lock and taking it in turn as the tab with it closes, as one comes into view while the tab with it is out of view and
  has no battle running, or at once on a press. Not a battle's turn, nor the lease.
- **Shot:** A screenshot `pnpm shot` takes of the site for a pull request: _before_ off `master` as deployed, _after_
  off the branch's build. Development tooling only.
- **Site backup:** Settings' file of what the site keeps in storage, with an export it had no room to keep, less what
  belongs to this one browser: the folder PGSharp's export is read from, what a battle changed on a phone, the parties
  remembered off one and when it last used the Drive copy.
- **Vend:** To fetch something on a schedule and commit it (`pnpm vend:*`), under `data/` for the site to serve or under
  `src/` to be built into it, rather than have the site fetch it from its source at runtime. What it writes is _vended_.

## Search

### The two searches

- **In-game search:** The search string run in Pokémon GO's own search box. It is the reference: what it finds is right
  by definition.
- **Local search:** The judge running the query against the reader's export in the browser. It tries to find what
  in-game search would, and can also ask what in-game search cannot (local-only atoms). Where the two disagree, local
  search is wrong.

### The query

- **Atom:** A pill written `name(value)`, such as `costume(go fest 2026)` or `tag(keep)`, that local search answers from
  the export.
- **Exact:** An atom whose value is in quotes, such as `form("A")`, which finds that whole name and not a name holding
  it. Always local-only.
- **Family:** A species with everything it evolves from and into, written with `+`. `family(…)` finds the lines of it
  that the name is in.
- **Group:** A node of the tree asking for **all** of its parts (`&`) or **any** of them (`,`).
- **Layout:** The tree as the Search box draws it, pills in nested boxes, tidied by `laidOut` in `tree.ts`.
- **Legacy move:** A move a Pokémon can no longer get, even with an Elite TM, from the hand-kept list in `terms.ts`. A
  move that events bring back, as Roar of Time and Spacial Rend, is not one.
- **Line:** The forms in a family that evolve from or into one another. A family is one line unless a regional form
  evolves into a species no other form does: Galarian Mr. Mime and Mr. Rime are one line, and Mime Jr. and Kanto's Mr.
  Mime another.
- **Local-only:** An atom in-game search cannot spell. A query holding one runs only in local search, and Copy is turned
  off.
- **Mark:** The prefixes `@`, `#`, `+`, `<` and `>`.
- **Move slot:** `@1` to `@4`, Fast, First charged, Second charged and the plus move.
- **Name:** A pill holding the reader's own text, which in-game search matches against species, nicknames and tags.
- **Native:** An atom whose value in-game search can spell, so Copy writes the game's term in its place: `tag(keep)` is
  copied as `#keep`.
- **Pill:** One leaf of the tree, required or ruled out (`!`). A pill is a term, a name, a range or an atom; a _name
  pill_ or _range pill_ says which.
- **Query:** What the reader builds on the Search page, held as a tree of pills in groups. Both searches start from it:
  it is written out as a search string for in-game search and judged for local search.
- **Range:** A catalogue entry for a numeric span with its own prefix or suffix, such as `cp` or `attack`.
- **Shortcut:** A word that is really a span: `mega`, `count`, `dynamax` or `gigantamax`. Read on the way in, never
  written.
- **Site word:** A word the site uses for what in-game search calls something else: `genderless` for `genderunknown` and
  `defence` for `defense`. The Search box reads both, and writes in-game search's.
- **Span:** The bounds a range pill is written with, such as `cp100-2000` or `4attack`. A range is the kind; a span is
  one value of it.
- **Spellings and aliases:** A term's spellings are other words in-game search reads as that term; its aliases are words
  a reader might type to find it in the catalogue, which a range and an atom can have too. In-game search reads only
  spellings.
- **Term:** A word the catalogue owns, such as `shiny` or `@fire`, with its label, aliases and spellings. A term in the
  catalogue places a pill when picked.
- **Tree:** The query's structure: groups that hold pills and other groups, each node found by its index path such as
  `[2,0]`.

### The search string

- **Clause:** One `&`-separated part of a search string, a list of alternatives joined with `,`. The search string is
  the clauses joined with `&`.
- **Compact:** The toggle that rewrites the tree shorter before it is written, as in `charma` for `charmander`.
- **Search string:** The full text Copy puts on the clipboard for in-game search.
- **Stand-in:** A search string worked out from the export that finds, over that export, the same Pokémon as a query
  in-game search cannot run. It holds only for the export it came from.

### Local search

- **Judge:** The code that asks a query of each Pokémon in the export.
- **Set aside:** Left out of the results and counted with the reason, rather than have the whole search refused. Done to
  a Pokémon the judge is unsure of for what it is: an unknown Pokémon, or one in doubt only for its Hidden Power's type.
- **Settle:** The export settles a pill when it can answer it yes or no for a Pokémon.
- **Verdict:** What the judge says about one Pokémon: **yes**, **no** or **unsure**. Unsure means the export or the game
  master cannot settle a pill; it stays unsure only where it could change the answer (a _no_ in an `all` settles it).

### The page

- **Catalogue:** Every term, range, atom, named level and move slot the box offers.
- **Category:** A heading of related terms in the catalogue, such as Status or Rarity, with its own hue.
- **Completion row:** One entry the box offers as the reader types, headed by its kind ("Status", "Type", "Ranges").
- **Detail dialog:** Everything the export holds for one Pokémon, opened from its result card, and the figures worked
  out from it.
- **Grip:** The dots at the start of a filter's card in the Filters panel, and of a sort key where the sort has another
  to move it past, or the whole tile of a costume in a Pokédex entry's edit mode. Dragged (held first, with a finger) or
  pressed with the arrow keys, it moves the filter, the key or the costume. The order the reader leaves the filters or
  the costumes in is kept; until they move one, the filters are in order by name, and the costumes in the one worked out
  from the export.
- **Guise:** One way the game has for a Pokémon to look, as the game master lists them: a species in one form, wearing
  one costume or none. With no export open, the box offers an atom's values from the guises the rest of the query
  allows.
- **IV spread:** One set of the three IVs, such as 0/15/15, attack first. A form has 4,096 of them.
- **League rank:** Where a Pokémon's IV spread comes among every one its form can have, by attack × defence × HP at the
  highest level that a league's CP cap allows. Rank 1 is the best. The detail dialog works it out.
- **Results group:** The results gathered by **Group by**, one card per group with a count.
- **Group leader:** The Pokémon that puts a results group in its place among the others, as the one with the highest CP
  does with CP highest first.
- **Sort figure:** The number the cards are sorted by, as each shows it: HP, IVs or Level under a Pokémon's CP. A
  results group's card shows its leader's, CP among them.
- **Results picture:** The PNG **Save picture** downloads, every card the results list on one image, or on several where
  each is held to so many.
- **Search filter:** A saved query with a name, either a built-in filter (All Pokémon, Apex, Legacy moves, Nundo,
  Special moves, Tradeable) or one of the reader's own. `filter(Name)` is an atom that refers to one. The **▾** on its
  pill _opens it up_ into the pills the filter holds, drawn on a tint, and the **▴** there _collapses_ them back into it
  while they are as the filter has them. Where the filter searches for nothing, the tint says so in place of pills.
- **Carried search:** The search of one of the reader's own search filters that a link has beside the filter's name. It
  is put in place of the name in a browser with no filter of that name, and offered in one with another. A link has none
  for a built-in filter, whose name alone means it, but the page offers its search in the same way.
- **Game favourite:** A search saved in the game, under Favorite in its storage search panel, of which it keeps 12.
  **Send to phone** saves the search filters the reader picks as game favourites. PGSharp's export lists the ones the
  game had as it was written, under `account.playerPreferences`. Not a PGSharp favourite.
- **Search view:** The sort and grouping of the results, carried in the link. Each part is as the view tail says it, or
  else as the first filter the search names that says it, or else as the chosen view has it.
- **Chosen view:** The sort and grouping the reader picked with the **Group** button and the sort's pills. It stays as
  one search takes the place of another, until **Clear**, and a search filter is saved with it only where the reader
  ticks the box for it.
- **Sort key:** One order of the search view's sort, such as CP, and which way it runs: the game's way, Highest first,
  or reversed, Lowest first. The sort is a list of them, each ordering only what the keys before it leave level.
- **View tail:** The `| group by …` and `| sort by …` the Search box's text can end with, which set the search view
  rather than ask anything of a Pokémon. A search filter is saved with it. Read off the text before the search is, so it
  is never in the search string. A key there sorts from low to high, or from high to low with a `!` in front of it, and
  `| group by nothing` says no groups.

## Inventory and phone

- **Auto-hold:** Holding a phone this site was allowed before as it is plugged in, without the chooser, in the tab with
  the phone turn alone. Disconnecting a real phone stops it in every tab until a phone is held again or Connect is
  pressed, and Connect automatically in the phone panel turns it off in every tab until it is turned on again, and keeps
  the phone turn from following the tab in view meanwhile. The tab it is turned on in holds a phone plugged in already,
  taking the phone turn to do so unless another tab has a phone, held or in a battle.
- **Background name:** Which background a Pokémon shows, such as `MLB 15 2024`, read off the card's name in the game's
  `LocationCard` enum, since the game's own text names none. Its _kind_ is Location or Event, its _picture_ is the one
  the game master's `imageUrl` names, and its _effect_ is the animation its `vfxAddress` names, which the game plays
  over the picture. Its _art_ is what the site draws behind the Pokémon on its card: a still of the effect where the
  site keeps one, and the picture otherwise. `background(…)` finds it by part of its name.
- **Battle team:** A team saved in the game for a league or for Max Battles, off the export's `battleParties`. The game
  calls it a battle party, and the site a team since `party` is the search term for Party Play. A Pokémon's details say
  which it is on.
- **Bread:** The game's internal name for Dynamax and Max. Say Max or Dynamax in prose.
- **Costume title:** The name Search shows for a costume, such as `GO Fest 2026 Cap Red`, in place of the game master's
  own, `Gofest 2026 Cap Red`, since the game's text names none. Where one Pokémon has two costumes the game master names
  alike, each title says what is worn, as `GO Fest 2022 Scarf`, and so does the title of one it names in a code, as
  `Day Scarf` for `Gofest 2024 Sscarf`. A name it gives to different costumes on different species has a title on each,
  as `Litwick Hat` on Sableye and `Halloween 2020` on Gengar for `Costume 2020`. `costume(…)` finds a costume by either.
- **Country caught:** The country a Pokémon was caught in, by the middle of the S2 cell the export gives for the place,
  its `capturedS2CellId`. For a hatched one it is where the Egg was picked up, which the details call `Egg from`, and a
  traded one keeps the place its first trainer caught it. `country(…)` finds it by the start of a word in the name.
- **Event key:** The game's own id for an event badge a Pokémon was caught under, such as
  `safari_city_2026_munich_title`, from the export's `originEvents`. Its **event title** is how Search offers it, such
  as `Safari City 2026 Munich`, made from the key's own letters so `event(…)` still finds it.
- **Form title:** The name Search shows for a form, such as `Hero of Many Battles` on Zacian, in place of the game
  master's own, `Hero`. It is the Pokédex page's name for the form, less a `Form`, `Forme` or `Style` at the end, and a
  regional form's starts with the adjective, as `Alolan` does. `form(…)` finds a form by either, and by its whole name
  on that page, such as `Plant Cloak` for Burmy's `Plant`.
- **Held shell:** One `adb shell` kept open for many commands.
- **Kept folder:** On Android, the folder the reader picked that PGSharp writes the export to, kept as a folder handle.
  The export in it is found by name and read again whenever it changes, since PGSharp writes each one as a new file.
- **Origin:** How a Pokémon was obtained, from the export's `ORIGINS` (wild, egg, raid, quest, …) or its mark on a stamp
  rally's reward. Search's origin terms name most of the same things in the game's words: `hatched`, `research`,
  `rocket`.
- **Read bar:** The line under the top bar, on every page, while the kept folder waits for a press, as each new visit on
  Android does: a button there reads the export at one tap, as Refresh in the phone panel does.
- **Settled screen:** A screenshot taken once the screen has stopped moving.
- **Snapshot:** The parsed export. Not the GO Snapshot catch origin, which Search also has a term for.
- **Your Pokémon:** The reader's own Pokémon in the export.

## Organise

- **Favourited Pokémon:** One with the game's star. Not a game favourite, which is a search, nor a PGSharp favourite. On
  Organise it is a **favourite of the reader's own** where no rule that makes favourites accounts for the star, by a tag
  it has or is to get.
- **Keep tag:** A strategy's tag that is a reason to hold on to a Pokémon, as `Hundo` is, so it is neither offered for
  trade nor listed for transfer. A tag of the reader's own is one too, and a favourite of their own is as good a reason.
  A **label** says only what a Pokémon is, as `Shadow` does, and is no such reason.
- **Organise plan:** The changes a strategy asks the reader to make by hand in the game: tags, favourites and nicknames,
  then what is theirs to decide and what could be transferred. It is always of the whole export, and **narrowed** to the
  species the reader picks for the page to show.
- **Plan group:** Pokémon that want the same one thing done, as those to put `Hundo` on, found by one search or a few
  and ticked off together. Not a results group.
- **Print:** The number an export is told by, which says whether what was ticked off still stands.
- **Remote Trade tag:** The tag the game makes itself for what the reader offers in a Remote Trade. The export marks it
  apart from the reader's own tags.
- **Reserved:** Promised to a trainer, whose name is its nickname. The reader puts the tag on by hand.
- **Spare hundo:** A perfect Pokémon outside the meta that is not the best of its form, where its Shadow, Dynamax and
  Gigantamax ones each have a best of their own.
- **Step:** One thing on the Organise page to do in the game and tick off: a plan group, or the tags to create.
- **Strategy:** The rules a plan is worked out by, with the reader's settings for them. **Default** is the only one. It
  owns the tags its settings name, putting them on and taking them off, and touches no other.
- **Trade variant:** What a trader tells a Pokémon by: its form, costume, background, whether it is shiny and whether it
  is Dynamax or Gigantamax. How many to keep for trade is counted for each.
- **Workings:** What Organise works out from an export to make the plan: which Pokémon are meta-relevant and what each
  is worth in trade, with the last plan made from them. They are kept while the export is open, and made again for other
  game data.

## Battle

- **Bait:** A cheap charged move thrown to draw a shield that the move worth the most per energy would otherwise be
  thrown into.
- **Battle mode:** **Training** (Team Leader training) or **GBL** (GO Battle League).
- **Battle silhouette:** A form icon's outline matched against a party card.
- **Button fill:** How full a charged move's unlit button is drawn, which is our energy as a share of the move's cost.
- **Charge-move priority (CMP):** Who throws first when both sides throw a charged move on the same turn: the higher
  attack stat.
- **Counted energy:** The opponent's energy, worked out from the steps its fast moves take off our HP bar.
- **Counter, refuge, resister and stripper:** The four kinds of benched Pokémon a switch goes to. A counter is safe from
  every move the opponent's newcomer may hold and hits it super effectively, a refuge is only safe from them, a resister
  resists the charged move the opponent is about to throw, and a stripper has energy banked and goes in to draw the
  shield the opponent would take against our finish.
- **Finish:** A charged move that would faint the opponent once its shields are gone, thrown at once.
- **Frame feed:** The stream of frames a battle reader takes.
- **Frame kind:** What a frame shows: `battle`, `charged`, `playing`, `shield`, `switch` or `other`.
- **Hold:** Not throwing a charged move yet: waiting for the button worth the most per energy to light rather than
  throwing a lit one worth less, keeping a move that lowers our defense until the opponent's charged move has landed
  (`Hold`), keeping a bait in a mirror until the move it stands in for has lit beside it (`Pick.held`), or keeping every
  move for the opponent's next Pokémon (`spare`).
- **HUD, banner and band:** The battle screen's names, CP, shields and HP bars; the "X used Y!" line; the strip read by
  OCR.
- **Lead and bench:** The Pokémon in play, and the two waiting to switch in.
- **Locked:** Of a party card's second charged move, that it has not been unlocked, so the Pokémon has one charged move.
  Not a move whose row on the card's panel went unread.
- **Meta:** PvPoke's rankings, used to narrow the moves an opponent is assumed to have. Not what makes a Pokémon
  _meta-relevant_.
- **Overlay:** PGSharp's star, toolbar and timer drawn over the game, which readers must ignore.
- **Party card:** One of the three Pokémon on the party screen.
- **Race:** One of ours and the opponent out, fought one on one to a faint by the damage model, to see whether a shield
  changes who wins.
- **Remembered party:** What a run read of each card of the GBL party it was given by name, kept for the next run on the
  same phone. To **recheck** it is to read every card again all the same.
- **Run:** One invocation of the battle bot, playing battle after battle until stopped.
- **Set:** A GBL set of battles.
- **Stat stages:** How far charged moves have moved a Pokémon's attack or defense, until it leaves the field.
- **Switch timer:** The wait before a side can switch again, spent by a switch but not by a faint.
- **Throw:** Firing a charged move.
- **Worth:** Power × STAB × effectiveness, used to choose a throw; **worth per energy** divides by its cost.

## Events

- **Adopt:** Copying an event-feed entry that the feed has dropped into `data/events.json`, marked `adopted`, while a
  GPX entry still names it. It is released, removed again, once the feed lists the event anew.
- **Calendar feed:** `events.ics`, the calendar subscription built from the event feed and the local events.
- **Dismiss:** Hiding one event.
- **Event feed:** Leek Duck's event list by way of ScrapedDuck, vended into `data/events-feed.json`.
- **Events view:** **Cards**, **Calendar** or **Tracks**.
- **Lane:** A sub-row within a track. Events that overlap in time go in separate lanes.
- **Local events:** `data/events.json`, hand-kept events and adopted ones, which override event-feed entries with the
  same `eventID`.
- **New and seen:** An event is new until the reader has seen it; the record is shared with Notifications.
- **Notifications:** New events and new PGSharp and Coin Bag releases.
- **Prune:** Dropping events that are over everywhere, and the `<pgr:event>` references to them, along with entries that
  existed only for the event.
- **Recurring types:** Spotlight Hour, Raid Hour, Max Mondays and seasons, which `events.ics` leaves out.
- **Rename:** An event-feed entry that a newly listed one replaces, as Leek Duck replaces a placeholder once it
  announces the featured Pokémon: an `eventID` the feed has dropped and one it has just listed, the only two with that
  type, `start` and `end`. The new entry takes the old one's stamp and lists the old ID in `renamedFrom`, so it is not
  new, a dismissal or a link follows it and the GPX references to the old ID are rewritten, as is a local event that
  overrides the old entry. Unlike an adopted entry, the old one is gone rather than kept alongside.
- **Reveals:** Ended, Undated and Dismissed, which show events that are hidden by default.
- **Status:** Happening now, Upcoming, Date unknown or Recently ended.
- **Track:** One row of the Tracks view, holding one event type. Not a GPX track, which is a route on the Map.
- **Type filter:** An event type turned on or off; its toggle is a **type chip**, which is also the colour key.

## Map and GPX

- **Entry:** A route or a waypoint. Its **entry name** is the full name PGSharp knows it by.
- **Hidden entry:** An entry left off the Map and out of the PGSharp backup, by the eye toggle on its row or by
  dismissing the event it was added for. The Map's **Show N hidden** toggle draws them again, faded.
- **`pgr` dialect:** The GPX extension fields `country`, `city`, `variant` and `event`. Here `variant` is short or long,
  not a regional variant.
- **Route:** A GPX track (`<trk>`) drawn on the Map. Not a fragment route.
- **Route mark:** The dot at the start of a route on the Map while the map is zoomed out too far to see the line. Not a
  Pokédex mark.
- **Waypoint:** A GPX `<wpt>`, a single place to teleport to.

## Pokédex and game data

- **Availability:** Whether a species or regional variant is released, and whether it has a shiny. Vended.
- **Dex number:** A species' National Pokédex number.
- **Edit mode:** What **Edit** turns on in a Pokédex entry: a press on an entry tile marks it, or takes its mark off,
  rather than picks it, the tiles that are left out are there as well, and the costumes can be moved. Not what the
  **Edit** under the grid turns on, which is marking.
- **Empty tile:** One on the Pokédex grid for a species that is not registered in the open Pokédex mode, drawn as a
  silhouette of its picture over its number. Not a battle silhouette.
- **Entry form:** One in the row under the name in a Pokédex entry: the species itself, a regional variant or a form it
  is declared as. One the species takes only in battle, such as Minior's Meteor Form, is in a row of its own.
- **Entry tile:** One thing a Pokédex entry says is registered or not, such as Shiny, Lucky or a costume. The **plain
  tile** is the first, for the species, form or costume with nothing special about it. Each takes a Pokédex mark but the
  plain tile, which is always registered, and a costume's two, which are there only while the export holds the costume.
  Not a tile on the Pokédex grid, which is a species.
- **Unknown costume:** One the export gives by a number the bundled game data does not have yet. A new costume that it
  gives as a form is an unknown form.
- **Unknown form:** One the bundled game data does not know yet, most often a new costume that the export gives as a
  form. A Pokémon's details name it as the export does.
- **Unknown move:** One the bundled game data does not know yet. A Pokémon's card and details say so in its move slot.
- **Unknown Pokémon:** One of a species the bundled game data does not know yet, in an unknown form, in an unknown
  costume or with an unknown move. Search sets it aside rather than judge it.
- **Hunt:** Shiny, XXL, XXS or 100%: what a species can be registered as that the nearby feed can look for. Each has a
  Pokédex mode and a built-in feed filter.
- **In the wild:** Spawns in the wild.
- **Left out:** Not on a species' Pokédex entry until it is registered, as the game has a Mythical's 100%, XXL and XXS,
  and Eternatus's. Zygarde is taken to be the same. What is left out is not missing, except Meltan's, which spawns.
- **Meta-relevant:** Worth keeping for GO Battle League or for raids: in PvPoke's top 50 for Great, Ultra or Master
  League, or a raid attacker. So is a Pokémon that can still evolve into one of those, or be fused or crowned into one.
  It says nothing of a Pokémon's IVs. Not the _meta_ of a battle, PvPoke's rankings read for the moves an opponent may
  have.
- **Missing:** A Pokédex slot with no Pokédex mark, unless it is left out and does not spawn. The built-in feed filters
  and the display filter watch for the ones that spawn.
- **Perfect:** 15/15/15 IVs. Nundo, the opposite, is a built-in Search filter.
- **`pogo_assets`:** The repository the game's pictures and English text come from: JabLuszko's fork, which PokeMiners'
  own copy is updated from. Why the fork, and how to change it, is in
  [the README](README.md#where-the-pictures-come-from).
- **Pokédex category:** Legendary, Mythical, Ultra Beast, Baby, Regional.
- **Pokédex entry:** A species' page in the Pokédex, opened from its tile on the grid. Not an entry on the Map.
- **Pokédex mark:** Says that a Pokédex slot, or an entry tile that is not one, such as Lucky, is registered, and is
  kept in the browser. **Marking** is making them by hand, as **Edit** under the grid has a press on a tile do. An
  **export mark** is one that reading the export makes for what is held, whether or not it was marked by hand first. The
  reader cannot take it off by hand, though forgetting the export can. All of them are one trainer's, whose name is kept
  with them, as another trainer's export is refused.
- **Pokédex mode:** A tab of the Pokédex page: Pokémon, Shiny, Lucky, XXL, XXS, G-Max, Mega, Shadow, Purified, 100%.
- **Pokédex slot:** One thing a hunt can register: a form for the shiny hunt, and the species whole for the others. Only
  what is in the game is one.
- **Raid attacker:** A Pokémon worth having several of for raids, by the list kept by hand in
  `src/organise/raid-attackers.ts`. A Shadow is listed as such, and a Mega not at all.
- **Region:** A generation's region (Kanto, Johto, …).
- **Regional variant:** A regional form such as Alolan.
- **Registered:** In the reader's Pokédex for a Pokédex mode or an entry tile, which the page goes by the Pokédex marks
  for.
- **Released:** In Pokémon GO at all.
- **Trade value:** What a Pokémon is worth in a Remote Trade: high, medium or low, from the searches in
  `src/organise/trade-values.ts`, or none where no search there finds it.

## Integrations

- **Coin Bag:** An app that stands in for the Nintendo Switch's side of Pokémon GO's Bluetooth link. The site tracks its
  releases.
- **Display filter:** Live PokeMap's allowlist of species, which the site copies for the missing shinies. The watcher
  calls one a query.
- **Feed filter:** What PGSharp's nearby feed looks out for: either built in (Shiny Hunting, 100%, XXL, XXS), watching
  for what is missing from the Pokédex, or one of the reader's own, a Pokédex search saved under a name. The Pokédex
  page's PGSharp filters sheet switches each on or off. The species it alerts on are the ones it **watches**.
- **Nearby feed:** PGSharp's list of nearby spawns.
- **PGSharp backup:** PGSharp's sealed file, such as `PGSBackup-20261226.dat`, which the Integrations page builds from
  the routes, the waypoints and the feed filters.
- **PGSharp favourite:** A route or waypoint saved in the PGSharp backup.
- **Release:** A new version of PGSharp or Coin Bag, vended and shown in Notifications.
- **Watcher:** The CLI that polls Live PokeMap and notifies through ntfy.

## Tooling

- **Assemble:** `build:assemble`, copying the built site into the deploy folder, limited to the `PUBLISHED` allowlist.
- **Build step:** One of the `build:*` scripts `pnpm build` runs in order, from `build:clean` to `build:assemble`.
- **Fixture:** A recorded capture or export a test reads from disk.
- **Namespace:** The `pogo-utils` every site backup says it is of, so an import can refuse another site's.
