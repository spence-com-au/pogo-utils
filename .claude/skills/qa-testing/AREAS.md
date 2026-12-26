# Areas

What each tester covers, by the name it is sent under. The lists are where to start rather than where to stop: they hold
what has gone wrong before or what a reader of one page would not think to try.

## `judge`

Whether local search finds the right Pokémon. Write an oracle of your own from the export's raw JSON, importing none of
the site's code, for every term, range, atom, move slot, type and weakness, region, generation, legacy move and built-in
filter you can define independently. Compare it with `judged` over the real export and `every-form`, and settle each
difference by the references in the brief. Type every example SearchPhrases gives for the storage screen as well, as it
is written there. Then hold the judge to what needs no oracle:

- `X` and `!X` split the Pokémon it is sure of, `&` is the intersection and `,` the union.
- An atom the game has a word for finds what that word finds.
- The values of one exclusive category do not overlap, an exhaustive one covers everybody and a grouping's counts add up
  to the matches.
- Each sort key, both ways and in combination, orders by the value the card shows.
- What a Pokémon's details say agrees with the raw JSON and with the searches that find it.

Mind time: ages, years and dates from `Pacific/Kiritimati` to `America/Los_Angeles`, at midnight and at new year. Then
what the export has and `data/game-master.json` or a hand-kept list lacks: forms, costumes, moves, balls, backgrounds,
events.

## `language`

The search language: the parser, the composer, Compact, the stand-in search, links and completions. Fuzz it under Node
from a seed, shrink what fails and show it in the page.

- A search written out and read back finds the same Pokémon, and Compact finds the same ones except where the page says
  it strays.
- A link read back is the state it was written from. One cut short, encoded twice or edited by hand is read as far as it
  can be.
- The search **Copy** writes means to the game what the pills mean here, a comma binding tighter than an ampersand.
- The stand-in finds exactly the Pokémon it stands for, over sets of every size and make.
- `filter(Name)`, nested, circular, unknown or named as a built-in is, agrees with the search written out.
- Each completion offered can be taken at any caret position, and then reads as what it said it was.
- Deep nesting, thousands of terms, products of wide groups and long single words, typed or in a link, take under a
  second and throw nothing.

## `search`

The Search page in use, mostly with the real export, by mouse, touch and keyboard, at both sizes.

- The box: typing, pausing, picking, undoing, pasting, an input method's composition and every way of leaving it.
- Pills pressed, removed, opened up and edited, and number boxes emptied, reversed and overrun.
- Back and Forward through edits, filters, groups and details, and a reload at each.
- Groups and details: stepping to both ends, and closing one after the search or the export changed under it.
- The grid scrolled fast, jumped to its end, resized and turned, with no blank or repeated card.
- Filters saved, replaced, removed, undone, hidden, sorted and reordered by mouse, touch and keys, under awkward names
  and from two tabs at once.
- **Copy** with the clipboard refused, and each example in the help dialog doing what it says.
- `hostile`, `boundary`, `every-form` and `crowd-50k` drawn as cards, groups and details.

## `pokedex`

The Pokédex page and the marks it keeps. Work out what the real export should mark from its raw JSON, for shiny by form,
XXL, XXS and 100%, through costumes, regional forms, genders and the species whose forms are many (Unown, Spinda,
Vivillon, Furfrou), and compare both ways.

- Each mode's counts against the marks, in every region and under every filter, alone and together.
- A mark taken off by hand, and what a later export does to it. **Mark what you have**.
- A `pokedex.jsonl` that is good, partial, contradictory, huge or malformed, with **Match the game** and **Only add**.
- The PGSharp filters sheet, and each link into Search finding what its entry says.
- The entry dialog by keyboard, its keys pressed and held down, with Back and Forward. Every state of the link, valid
  and not. Two tabs marking at once.

## `events`

The Events page's three views, its calendar feed and the notifications. Set the clock with `page.clock`.

- Before, at and after each kind of start and end, for local and absolute times, in half-hour zones and across a
  daylight saving change.
- The page left open across a start, an end, midnight, new year and a laptop's sleep.
- Cards, Calendar and Tracks agreeing on what is on, with events of a minute, of months, without an end and with bad
  dates, from an event feed you answer with `page.route`.
- Filters, dismissing, undoing, **New** and the notifications, across reloads and tabs.
- The event feed refused, empty, slow, cut short or carrying markup and `javascript:` links.
- `events.ics` against RFC 5545 and against the page.

## `map`

The Map and Integrations pages.

- Every entry counted against the GPX files with code of your own. A copied one is valid by `resources/gpx.xsd` and
  holds the same points.
- The filter, popups, hiding and every state of the link. A GPX file or the tiles refused, slow or malformed.
- Leaving and coming back many times, for maps and listeners left behind.
- The PGSharp backup, with and without an export read, with feed filters switched off, entries hidden and awkward
  passwords, opened with `pnpm pgsdata` and with a decryption of your own, against what the page says is in it.
- The Live PokeMap display filter against the Pokédex's marks, each time a mark changes in another tab.

## `import`

Reading, keeping and forgetting the export.

- Every made-up file, what the panel says of it and what is held afterwards, a refused file over a good one included.
- A second file while the first is being read. The prompt over a different trainer answered each way, by Escape, by
  another read arriving and across two tabs.
- Every button the panel offers, pressed twice and pressed while a read, a picker or the prompt is still up.
- **Forget** during a read, under the prompt and in another tab. A reload part-way through a read or a write.
- The game data refused, cut short or slow at the first read and on the way back in. A kept export that is damaged.
- Storage refused or full, through a stub or a quota set by CDP.
- The demo phone before, during and after a real export.
- Every field of every row the converter makes against the raw JSON, with code of your own.
- The kept folder, reached with an Android user agent and `showDirectoryPicker` answered from
  `navigator.storage.getDirectory()`.

## `backup`

The site backup and everything the site keeps.

- Exported with every key set and an export kept, cleared, imported and compared byte for byte. Then into a browser that
  already holds something else, with other tabs open.
- Every version of the file there has been. A file cut short, from another site, with unknown keys, with the wrong type
  for each key or with huge values. Storage filling part-way, and everything put back as it was.
- Each stored key given each kind of wrong value in turn and every page opened, looking for a page that will not draw or
  good data written over because of one bad item.
- `localStorage` and IndexedDB throwing on every call. Two tabs writing one key in turn.

## `phone`

The phone panel, Send to phone and the Battle page. Use the demo phone, and a stub of `navigator.usb` where a real one
is needed. The stub answers ADB itself, as `src/core/browser/webusb.ts` asks for it, both in the page and in the
battle's Worker, which nothing given to `launch` as `before` reaches. `webusb.test.ts` beside that file stands in for
Tango, a layer above it.

- The demo battle with every option, stopped at each stage, left and come back to, reloaded, run twice, hidden and with
  each file it loads failing, slow or never arriving. What it leaves running afterwards.
- A stubbed phone unplugged at each stage, refusing, stalling, answering nonsense or claimed elsewhere, and two tabs
  taking turns with it, one of which closes holding it.
- Send to phone with awkward names, too many, none that can go and filters changed meanwhile.
- No WebUSB, and an iPhone. Every message the panel can show, read for whether it is true and says what to do.

## `security`

What a stranger controls: a link, a file the reader is talked into opening, another trainer's name inside a real export,
the vended files, a page that frames or opens the site, another page on its origin and the hosts it fetches from. What
is worth having: the account kept in IndexedDB, the saved state, the clipboard, the PGSharp backup and the phone. This
is the owner's own site, tested on a local copy at the owner's request, so prove a hole and stop there.

- Markup, styles, `url()` and `javascript:` through every one of those into every page, title and link.
- Prototype pollution from any JSON or query string, and what it reaches.
- A link that freezes a page, leaves a state behind that breaks the next visit or changes saved state unasked.
- A site backup writing outside its own namespace.
- Each value that reaches a shell on the phone, its exact string handed to a local `sh -c` over every ASCII character.
- Every request each page makes with a real export open, and what it tells its host.
- `pnpm audit`, the deployed page's headers and what `dist/` publishes.

## `layout`

Layout and accessibility on every page with real data in it. Run `npm install --prefix . axe-core` in your folder, the
`--prefix` keeping it out of the checkout, and run axe on each page and each state worth the name, light and dark, at
both sizes, then judge each hit by what a reader would meet. Then what axe cannot see:

- Overflow, clipping and overlap from 320 to 1920 wide, at 200% and 400% zoom, with text alone enlarged, on a phone held
  sideways and with the longest names there are.
- Forced colours, reduced motion, dark and print.
- Everything reached and used by keyboard, Escape closing one thing and the focus always visible and never lost.
- What a screen reader is told: names, states and live regions that speak once.

## `journeys`

Whole visits that cross pages, since every other area stops at its own edge. Make readers up and follow each one through
all they would do, changing their mind on the way:

- One who opens an export, looks for Pokémon to transfer, saves the search as a filter, sends it to the demo phone and
  comes back with a newer export.
- One who has marked the Pokédex by hand for months and opens an export for the first time, then forgets it.
- One who moves to a new browser by site backup, with the site open in two tabs of the old one.
- One on a phone with a poor connection, who follows a link a friend sent, wanders and presses Back all the way out.
- One who comes back to a tab left open, after a deploy has renamed the site's files or on a connection that is dead
  while `navigator.onLine` says otherwise.

After every step the pages agree about the same fact, be it a count, a mark, a filter, the search in the address or the
phone held, and Back, a reload and a second tab each show what the reader left.

## `browsers`

The same visit in Firefox and WebKit, set beside Chromium, and in WebKit at phone size too: read an export, reload,
search, press and edit pills, open a group and a card, copy, save a filter, mark a species, take a site backup and put
it back, open every dialog and close it by Escape, by a press outside and by Back. [`BROWSERS.md`](BROWSERS.md) says how
to run each. Look hardest at what engines do differently: where the focus goes, what editing a text box fires, how many
pictures a page asks for before anybody scrolls, the clipboard, storage in a private window and with cookies blocked,
printing and the look of form controls.

## `performance`

The time and memory each page takes, with the real export and the crowds. You run alone, so timings are yours to trust:
take each three times and give the spread. Say what hardware a cost is felt on, by the rates `throttle` names, and leave
out one no reader would notice. Open pages with `others: 'real'`, as the browser has no cache otherwise. A made-up
Pokémon takes 0.9 KB of an export where a real one takes about 2.2.

- Loading each page, for the first time, again at once and with an export kept: what is fetched, how big, what blocks
  and what the page never uses.
- Opening an export: its time, and the peak memory of every process.
- Each keystroke, press, filter, grouping, sort, group and step through details, by what `timed` gives as `press`.
- Scrolling the grid with the pictures really loading: requests, bytes and pictures larger than they are drawn.
- The same over 20,000 and 50,000 Pokémon, for what grows faster than the data.
- An export opened twenty times and the page changed two hundred, for what is left behind.
- Three tabs while one reads an export. The demo battle running, and after it stops.

Name the function behind a cost: profile an unminified build of the bundle made in your own folder.
