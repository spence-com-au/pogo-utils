# Pokémon GO Utilities

A collection of small, self-contained browser tools for Pokémon GO, served as static files on GitHub Pages as one Preact
application and reached from a shared top tab bar:

- **Events** (`#/events`) — a calendar of current and upcoming in-game events, also published as a calendar
  subscription.
- **Map** (`#/map`) — an interactive map of GPX walking routes and teleport waypoints.
- **Search** (`#/search`) — a builder for the strings the game's own Pokémon search box takes, which shows the Pokémon
  of yours a search finds, read from PGSharp's export.
- **Pokédex** (`#/pokedex`) — every species and its forms: what is in the game, which have a shiny and which shinies,
  XXLs, XXSs and 100%s you have marked as registered.
- **Organise** (`#/organise`) — the tags, favourites and nicknames that would put your storage in order, worked out from
  PGSharp's export for you to change in the game.
- **Battle** (`#/battle`) — Team Leader training or GO Battle League battles played on a phone connected with 📱 in the
  top bar, as [`pnpm battle run`](#trainer-battles) plays them, with its panel and the phone's screen beside it.
- **Integrations** (`#/integrations`) — a PGSharp backup builder that loads those routes in as favourites, with feed
  filters for what the Pokédex is missing, a Live PokeMap display filter for the shinies it is missing, and links to the
  [Pokémon GO Coin Bag](https://github.com/na-ji/pokemon-go-coin-bag)'s builds.

**➡️ [Open the site](https://pogo-utils.com/)**

One document for the application, [`index.html`](index.html), and a page per tab under [`src/pages/`](src/pages). The
fragment carries both where the reader is and the state they left that page in — `#/pokedex?q=pika&n=25` is the Pokédex
with a filter typed and a species open — so a filtered view is still a link. The fragment rather than a path because
GitHub Pages has no rewrites: a path would need every deep link served by `404.html`, which answers HTTP 404 while
rendering the page. [`src/router.ts`](src/router.ts) splits the two halves apart, which is what lets each page keep the
state module it already had: [`src/pokedex/state.ts`](src/pokedex/state.ts) and
[`src/search/link.ts`](src/search/link.ts) parse a query string and have no opinion about which page they are on.

Each page is reached through `import()`, so the chunk holding Leaflet is fetched only by the tabs that need it rather
than by every reader of the events calendar. A battle on a phone fetches the rest as it starts, since a deploy can take
them away while it runs and the reload that would fetch the new ones would end it. An export opened where a deploy has
taken away what reads it is kept in the browser over that reload and read after it. Where a script the site starts with
does not load, none of its code runs, so `index.html` holds the message and the button that say so.

The one exception is the notifications control in the top bar, which every tab shows: it lists the events the Events
page would mark **New**, so it reads the two event files — `data/events-feed.json` and `data/events.json` — and the
saved event filters on whichever tab the reader opens, once per page load, and again where another tab may have seen an
event by an `added` time this one has not read. The list and the New mark share one record of what has been seen, so
clearing either clears both. [`src/event-store.ts`](src/event-store.ts) holds it, and
[`src/notices.tsx`](src/notices.tsx) is where another kind of notice would join the list.

The list's second kind is a new PGSharp release. The Vend workflow's scheduled run saves the current APK to
`data/pgsharp-release.json`, committing only when it changes, and every tab reads that file too. It is compared with the
last version this browser cleared, stored under `pgsharp:acknowledged`. A first visit stores the current version as the
baseline instead of reporting it, as `settleSeen` does for events.
[`src/pgsharp/release-store.ts`](src/pgsharp/release-store.ts) holds it.

A new [Coin Bag](https://github.com/na-ji/pokemon-go-coin-bag) release is the third, on the same terms: the same run
saves the tag GitHub's latest release redirects to into `data/coin-bag-release.json`, acknowledged under
`coin-bag:acknowledged`. Both stores are a [`src/release-store.ts`](src/release-store.ts) each.

A gear at the end of the top bar, after the notifications and 📱, opens [`src/settings.tsx`](src/settings.tsx) on every
tab. Its panel exports what the site keeps in this browser as one JSON file and imports one back: every `localStorage`
key, and the IndexedDB databases [`src/storage-names.ts`](src/storage-names.ts) lists. A new key is backed up with
nothing added for it, but a new database has to go on that list, since IndexedDB also holds what a file must not: the
private key a phone trusts this browser by. An import then names what came back, in the words
[`src/backup-names.ts`](src/backup-names.ts) keeps for it. [`src/backup.ts`](src/backup.ts) holds the format, which is
versioned: it writes version 4 and still reads 1 to 3, since a backup exists to be read back long after it was taken. A
new key leaves the version alone; a change to how a file is laid out bumps it and keeps a reader for the old one.
[`src/saved-elsewhere.ts`](src/saved-elsewhere.ts) tells a page already open when an import or another browser tab has
written a key it reads, or may have while the browser had the page put away. The backup is one of two files the site
reads, beside PGSharp's export, each at a button of its own. [`src/site-files.ts`](src/site-files.ts) tells them apart
by what is in them, so a button given the other says which button takes it. An export the browser had no room to keep
goes in the backup all the same.

The same panel saves that backup to the reader's Google Drive and restores it from there, which is how it gets from one
device to another. [`src/drive.ts`](src/drive.ts) keeps one copy, in the hidden folder Drive gives each app, and asks
for the `drive.appdata` scope, which reaches nothing else in their Drive. Nothing saves or restores by itself: a site
with no server gets an hour's access at a time from Google, and only a press may open the sign-in window that gives it.
Google's script for that window is the one script the site runs from elsewhere, loaded as the panel opens. Under the
buttons the panel says when this browser last saved or restored, which [`src/drive-used.ts`](src/drive-used.ts) keeps
out of the backup. Where the browser has no Pokémon, Pokédex marks, filters or settings and the copy has some, saving
takes a second press, since there is only the one copy.

Google asks a site like this for a privacy policy, at an address of its own on the site's domain. That is
[`privacy.html`](privacy.html), the one page that is not part of the application and runs no script. It says what the
site stores, sends and loads from other sites, so a change to any of those changes it too. The Events page, which is the
home page, links to it and says what the site is and what it wants Google Drive for, as Google also asks. Settings links
to it on every tab.

Google knows the site by a client ID, which is no secret: every sign-in shows it, and Google takes it only from a page
on an origin that the site's project in the [Google Cloud console](https://console.cloud.google.com/) lists, which are
`https://pogo-utils.com` and the `http://localhost:8000` of `pnpm serve`. That project needs the **Google Drive API**
enabled, and a consent screen that asks for that one scope and is published, as only the test users it lists can sign in
before. Its branding names `https://pogo-utils.com/` as the home page and `https://pogo-utils.com/privacy.html` as the
privacy policy, on a domain that [Search Console](https://search.google.com/search-console) has as verified. The client
secret that Google makes beside the ID is a secret, and nothing here uses it.

Routes (`<trk>`) and waypoints (`<wpt>`) are stored under [`data/`](data) as one `*.gpx` file per country,
[`data/Australia.gpx`](data/Australia.gpx) and so on — the files themselves are the source of truth. The map page reads
them directly, so to run it locally build the site and serve `dist/` over HTTP (the files are loaded via `fetch`). The
checkout is not servable: `index.html` names `src/main.css` and `src/main.js`, and both are written by the build rather
than kept here, so serving the repository root gets a page with no stylesheet and no module.

```sh
pnpm install
pnpm build
pnpm serve
# then open http://localhost:8000/#/map
```

`pnpm serve` serves what the last build left rather than building first, so an edit under `src/` wants `pnpm build`
again before it shows — and an absent `dist/` stops the server naming that command rather than answering every request
with a 404. The server is [`scripts/serve.mts`](scripts/serve.mts), a `node:http` handler, so nothing is installed for
it and nothing is served that the build does not publish: an extension with no entry in
[`src/served-types.mts`](src/served-types.mts) is a 404 rather than a guessed type.

That table is the point of serving it this way. Each entry was read off the deployment with `curl -sI` rather than
chosen here, so a header is the same locally as in production — which is what lets the address in the Events page's
**Subscribe** dialog be opened here at all, `text/calendar` being what a calendar client takes and `text/plain` being
what it ignores. It is also the list [`scripts/assemble.mts`](scripts/assemble.mts) holds `dist/` to, so a new kind of
file is one entry rather than two that can drift apart.

Nothing re-checks those values against the deployment, and the suite cannot: it reads the same table to assert the
server honours it. So a header Pages changes is found by asking it — `curl -sI` against the published file — rather than
by a run going red.

One caveat is local only and stays. The LAN address printed beside the local one is good for viewing the site on a phone
but not for installing it — a plain-HTTP origin is no secure context, and Chrome will read `manifest.json` for
installation only from one — so [Installing as an app](#installing-as-an-app) is a flow only `localhost` or Pages can
exercise. WebUSB is held to a secure context the same way, and so is the Web Crypto hash the Battle tab checks its OCR
model against before reading anything, so that tab neither reaches a phone nor reads what it plays on one from the LAN
address: `localhost` and Pages can do both, and the browser reaching this machine over the LAN can do neither.

Static hosting cannot list a directory, so the viewer is handed the paths in
[`data/gpx-paths.json`](data/gpx-paths.json). Nothing but the paths comes from it. Each listed file is read for what it
holds: a `<trk>` becomes a route and a `<wpt>` becomes a waypoint, each grouped under the country its own
`<pgr:country>` names. A file is named for that country and holds no other, which `pnpm lint:xml` checks: where a file
will not load, its name is all the Map has to say whose places are missing.

[`data/entries-by-event.json`](data/entries-by-event.json) is generated for the same kind of reason. The Events page
links through to an event's routes, and the only record of which event an entry belongs to is a `<pgr:event>` inside a
GPX file — finding those would cost the page a fetch of every one of them. It maps each `eventID` to how many routes and
waypoints it has and the countries they are in, which the page's search reads beside an event's name and type.

Neither is in version control. `pnpm build` writes both, out of the very pass that validates the files, so adding or
removing a `.gpx` is the whole of the change — there is no index to regenerate alongside it and no stale copy for a
check to catch.

## File format

Each entry keeps its place name in `<name>` and everything else in separate fields, so nothing has to be split back out
of a label:

```xml
<trk>
  <name>Westfalenpark</name>
  <extensions>
    <pgr:city>Dortmund, North Rhine-Westphalia</pgr:city>
    <pgr:country>Germany</pgr:country>
    <pgr:variant>long</pgr:variant>
  </extensions>
</trk>
```

A country's file holds every entry in it, waypoints first and then routes. That grouping is the format's rather than a
preference: `gpxType` in [the schema](resources/gpx.xsd) is an `xsd:sequence` of `metadata?`, `wpt*`, `rte*`, `trk*`,
`extensions?`, so a validator that has read a `<trk>` is already past the `wpt` particle and a waypoint below one
matches nothing left — `pnpm lint:xml` rejects the file. Within each kind entries are sorted by `<name>`, and
neighbouring entries are separated by a blank line, so a new entry has one place to go and a diff stays small.

GPX 1.1 has no element for a locality, a country, a short/long variant or an event, so those four live in the `pgr`
namespace declared on `<gpx>`. `<pgr:city>` is the locality the place sits in, including its region — it is absent when
the name is itself the place (`Melbourne`, `Boston, MA`). `<pgr:variant>` is `short`/`long`, and only for routes that
come as a pair. `<pgr:event>` names the event the entry was added for, by the `eventID` it has in
[`data/events.json`](data/events.json) or the Leek Duck feed, and is absent for a place that stands on its own.
`<pgr:event temporary="true">` says the entry is there only for the event, a stop on a tour or a venue for the day, so
the [Prune workflow](.github/workflows/prune.yaml) removes the entry when the event ends rather than only the reference.
`<name>` and `<pgr:country>` are required; the viewer names any file missing either instead of guessing from the file
name.

The Map page's Copy button hands over the one entry it sits beside, written back out as a GPX file of its own rather
than the country file it was read from.

Every file is real GPX 1.1 and is checked against the schema on each push, using the copy of it vendored at
[`resources/gpx.xsd`](resources/gpx.xsd). That check, and the HTML, CSS and JavaScript linters, run together:

```sh
pnpm install
pnpm lint
```

The schema pass reaches the GPX itself, not the `pgr` fields: GPX declares `<extensions>` as any element from another
namespace, processed leniently, so a misspelled `<pgr:contry>` sails through it. A second pass closes that gap by
reading each file the way the viewer does — every `<trk>` and `<wpt>` must carry a non-empty `<pgr:country>`, a
`<pgr:variant>` is only ever `short` or `long`, a `<pgr:event>` must name an `eventID` that
[`data/events.json`](data/events.json) or the event feed actually has, and a `pgr` element with no matching field (that
`<pgr:contry>`) is reported as the typo it is.

One caveat: an editor that does not model foreign extensions drops the whole `<extensions>` block when it exports.
gpx.studio is one, so a route re-exported from there comes back without its city, country and variant, and needs them
added again.

## Calendar subscription

The same events are published as an iCalendar feed, [`events.ics`](https://pogo-utils.com/events.ics), so they can be
subscribed to rather than read here. It holds every dated event other than Spotlight Hours, Raid Hours, Max Mondays and
seasons, the types [`src/recurring-types.ts`](src/recurring-types.ts) lists as coming round on a fixed cadence, so
subscribing does not put a Spotlight Hour and a Raid Hour into every week of your calendar.

**Subscribe in your calendar** at the foot of the Events page gives the address and says where to paste it. In Google
Calendar, that is **Other calendars → + → From URL**; iOS and Outlook take the same URL. Google re-fetches a subscribed
URL on its own schedule, typically somewhere between a few hours and a day, so a newly announced event does not appear
there as promptly as it does on the page.

Both the page and the subscription read Leek Duck's events from [`data/events-feed.json`](data/events-feed.json), a copy
of the [ScrapedDuck](https://github.com/bigfoott/ScrapedDuck) mirror kept here rather than fetched from it on every
visit. That is what holds the two in step — a browser reading the mirror live and a generator that had read it hours
earlier could disagree — and it gives the feed a history, ScrapedDuck's own being a single commit force-pushed on every
scrape, so `git log -p data/events-feed.json` says when an event appeared, was renamed, moved or lost its dates.
[`scripts/vend-feed.mts`](scripts/vend-feed.mts) takes the copy and the [Vend workflow](.github/workflows/vend.yaml)
runs it on a schedule:

```sh
pnpm vend:events
```

Each event is cut down to the eight fields the pages read and the list is sorted by `eventID`, so a reworded `extraData`
blurb, a rehosted image or a reordering upstream is not a diff here. That is what makes the commit conditional:
[`git-auto-commit-action`](https://github.com/stefanzweifel/git-auto-commit-action) pushes the copy only when it
differs, and the run passes without a commit when it does not. An empty list or an event with no `eventID` is refused
rather than written, an empty list being what a broken scrape looks like.

Each event also carries `added`, the instant this repository first vended it. It is carried forward from the previous
copy, so only an event the feed has just gained reads the clock and an unchanged feed is still an unchanged file. The
feed has no published date of its own, and this is what lets a browser record everything it has seen as one instant
rather than as one ID per event. The same run stamps any entry in [`data/events.json`](data/events.json) that lacks one,
which is why the workflow also runs on a push to that file: a stamp written by hand could predate one already deployed
by the time it landed, and a browser that had seen past that would never mark the event New.

[`data/events.json`](data/events.json), this repository's own list, is not replaced wholesale but pruned: the
[Prune workflow](.github/workflows/prune.yaml) runs [`scripts/prune-events.mts`](scripts/prune-events.mts) daily, which
removes every event that has ended everywhere — a naive end once it has passed at UTC−12 — along with any `<pgr:event>`
naming one, and the whole entry where that `<pgr:event>` is `temporary="true"`. A file left with no entry is deleted,
though its country stays in [`src/countries.ts`](src/countries.ts) for the next event there. An event with no announced
end is kept, and so is one the feed also carries: that entry overrides the feed's rather than being the only copy of it,
so removing it would uncover upstream's, which by then is usually the same event without its dates. A feed event a
`<pgr:event>` names is the vend's to hand over: when the feed drops one, the vend adds the copy it last held to
`data/events.json`, and the prune removes it from there once it is over, as it would any other. The run re-checks the
files with `pnpm lint:xml` before it commits, a reference left behind being one the build would refuse on every deploy
after it.

```sh
pnpm prune:events
```

GitHub's 60-day rule applies to both scheduled workflows: a schedule is disabled after 60 days with no commit to the
repository. The Vend workflow's commits are what keep them alive, which holds as long as the events keep moving; if
everything here goes stale at once, re-enable them from the Actions tab.

A calendar app fetches a URL and cannot run the page's JavaScript, so the merge the browser does has to happen ahead of
time. [`scripts/build-ics.mts`](scripts/build-ics.mts) does it, as a step of the build rather than after one:

```sh
pnpm build
```

The calendar feed is not in version control — it is derived from `data/events-feed.json` and
[`data/events.json`](data/events.json), both of which are, and from `data/entries-by-event.json`, which
`pnpm build:data` derives from the GPX files earlier in the same build, so there is no second copy to keep in step. The
generator reads no clock and makes no request, which is why it can sit inside `pnpm build` at all: `pnpm lint:types`
_is_ `pnpm build`, so a generator that fetched would put somebody else's server in front of every lint. A local run
therefore produces exactly the bytes a deploy does.

The deploy follows pushes, not a timer. The [Pages workflow](.github/workflows/pages.yaml) deploys on a push, and the
Vend and Prune workflows commit with a GitHub App's installation token rather than the default `GITHUB_TOKEN` — which
raises no workflow run at all, and so would leave the site at whatever a human push last built. So a quiet stretch
upstream deploys nothing rather than republishing identical bytes, and the page and the subscription are always siblings
of one deploy. Two things follow: data on the page is as old as the last Vend run where it had been live, and a deploy
lost to a failed run waits for the next change to the feed rather than for the next tick — **Run workflow** on any of
the three closes that by hand.

An event's times are carried the way Leek Duck gives them. Most are _local_ events — 6am wherever you are — which is
exactly an iCalendar floating time: a `DTSTART` carrying neither a `TZID` nor a trailing `Z`. The ones that are a single
worldwide instant (GO Battle League rotations, most regional events) are written as UTC and convert to your zone as you
would expect.

Floating time is where calendar apps differ, and it is worth knowing which one you are using. Apple Calendar and
Thunderbird implement it, and show a local event at the hour it says. Google Calendar does not: with no calendar-level
timezone in the file to anchor them to, it reads those times as UTC, so a 2pm Community Day arrives at 2pm UTC rather
than 2pm where you are. The steps for it on the page warn of that. Pinning them with `X-WR-TIMEZONE` would fix that for
one timezone and break it for every subscriber outside that zone, so the calendar feed leaves them floating — correct by
the spec, and correct in a reader that follows it.

## Search strings

The **Search** page ([`src/pages/search.tsx`](src/pages/search.tsx)) builds a string for the search box on the game's
Pokémon storage screen. One box holds the search: while you are not typing in it, it shows the search as pills, and
pressed, it turns into the search's own text with completions for the word you are typing. The pills _are_ the search.
The string is written live, with a link that carries the whole arrangement so one can be shared or bookmarked.

Every entry in the **Filters** panel is a filter. The site's own are built-in filters, which can be hidden but not
removed. Your own are searches you saved with the save button, each the same link, stored under `search:favourites` by
[`src/search/filters.ts`](src/search/filters.ts); the key keeps the name it had when filters were called favourites, so
those still load. A filter keeps a grouping or a sort only where its search says one, as [the view tail](#the-view-tail)
below does, and pressing one that says neither leaves the results grouped and sorted as you had them. They are in order
by name until you move one by its grip, with the mouse, a finger held on it first or the arrow keys; your order is kept
under `search:order`, a filter saved after it goes on the end, and **Sort by name** puts them back. The pencil on one of
yours changes its name and its description. One you rename keeps its place in your order, and each of your filters that
names it, and the search in the box, goes on finding it under the new name. A name another of yours has is asked about
before that one is replaced.

**Send to phone** in the Filters panel, while a phone is connected with 📱, opens a list of the filters the panel shows,
and saves each one you tick as one of the game's favourite searches, named as the panel names it, cut to the 12
characters the game keeps and without emoji, which it drops from a name. Where that changes a filter's name, its row
says what the game will call it, or that it will have no name there, as one that is all emoji does. It only adds: a
search the game already has is skipped, and nothing in the game is removed or renamed. Two filters with the same search
count as one, saved under the first one's name. A filter that cannot be sent is dimmed, cannot be ticked and says why:
one that searches for nothing, as All Pokémon does, since the game's empty search already finds every Pokémon; one that
uses a filter you don't have; any other Copy cannot copy; and one over the 1,024 characters the game's settings allow,
which Copy still copies. The game saves a search from its recent searches, so sending replaces those. It says how long
the ones you tick will take, up to two minutes a filter, and sends once you press **Send**. The game keeps at most 12
favourite searches, so with more than that ticked it says how many to untick instead.

PGSharp's export lists the searches saved in the game. Once the site has read it off the connected phone, the list says
how many the game has, and marks each filter whose search is already there and each whose name is on another search
there. The time then counts only the ones the game does not have. A search of the same name stays in the game beside the
one sent, so the page says to check for it there: it may be an older version of the filter or one the reader wants.
Where the new ones ticked do not fit in the places left, it says how many to untick or remove. That is only a warning,
as the game may have changed since PGSharp wrote the export: **Send** always reads the game first, and saves none where
they do not all fit. After a send the list goes by what that send found and added, until the site reads an export from a
later day, or a new one from the same day that lists the last search added. So where that one is then removed in the
game, it can still show as there until the next send or the next day's export. Where the phone's next export is another
trainer's, the list goes by that one, even where you keep the first trainer's Pokémon.

Once it sends, the list shows where each one stands: already in the game, being saved or added. **Hide** closes it while
the send carries on, and **Send to phone** opens it again; **Stop** ends the send once the search being saved is in.
Closing or reloading the page would end it partway, so the browser asks first. What you tick is kept under
`search:send`, so the next send starts from it. Leave the game on the map and keep the phone unlocked while it runs. Any
phone will do, held upright. An unfolded phone or a tablet, anything squatter than 16:9, is refused before the first
tap, since not every favourite would be in sight. It has been run on a Pixel 8 Pro and a Pixel 4 XL.
[`src/tools/search/saved.mts`](src/tools/search/saved.mts) walks the game, and
[`src/search/send.ts`](src/search/send.ts) picks what to send.

**`filter(Name)` uses one in a search**, so `filter(Apex) & filter(Nundo)` is Apex and Nundo together. It is a
reference, not a copy: the pill keeps the name, in the box and in the link, and the filter's search is put in its place
only when Copy writes the string and when the results are judged, multiplied into the rest as a bracketed group is. So
saving a filter again changes every search that names it, rather than leaving copies of the old search behind.
`!filter(Nundo)` rules a filter out. A filter may name another, but not itself. So `filter(Tradeable) & !legendary`
saved as Tradeable is saved with what Tradeable held in place of its name, which the box then holds as well, and a
search naming a filter you do not have cannot be saved under that name. Names are matched ignoring case, spaces and
punctuation, so saving one as mr mime asks before it replaces your Mr. Mime. Symbols and emoji count, so Nidoran♂ and
Nidoran♀ are two filters; `filter(Nidoran)` finds the one saved first where none has just that name. Where one of yours
shares a built-in's name, yours wins, which the dialog says as you name it, and a hidden filter still works. A reference
lays the results out as its filter does as well, where the view tail below does not say otherwise. A name this browser
holds no filter under, such as one you have removed, is a dashed pill that turns Copy off.

**A link has the search of each of your own filters it names**, at its end, as `f=transfer.A2_O2_Tstar0_Tstar1_T!shiny`,
with that of any other of yours inside it put in. A built-in goes by its name alone, since every browser has it. So the
link finds the same Pokémon in a browser with no filter of that name, where the pill opens up into the search. Where the
browser has another filter of that name, that one is used, since nothing in a link tells somebody else's filter from
your own before you last saved it. The page then says that the two differ, and **Use the link's** puts the link's search
in the box in place of the pill. It does so for a built-in's name too where one of yours shares it. Until the search is
changed, the address keeps what the link had. A filter you save has only the names in it.
[`src/search/carried.ts`](src/search/carried.ts) compares the two.

**Pressing a built-in in the panel puts in `filter(Name)` for it**, one pill in place of a search that can run to
dozens, as Legacy moves does. Where one of yours shares its name, the pill would find yours, so the built-in's search is
put in instead. All Pokémon goes in as `filter(All Pokémon)` too, though it searches for nothing. The **▾** on a
`filter(…)` pill opens it up into the search it names, to change, and the **▴** it then has collapses it again. A filter
that searches for nothing has no pills to put in its place, so it stays in the search and its tint says that it is
empty. Ruled out, as `!filter(All Pokémon)`, it finds no Pokémon, which the game has no search for, so Copy is off. The
card of the filter whose search the box holds is outlined, and a screen reader calls it current, until the search
changes.

The pills are drawn as the search was arranged: pills in groups, each asking for all of its parts or any of them, a
group inside another drawn inside it. So a typed query, a link or a built-in filter with brackets in it keeps them, and
Legacy moves, opened up, reads as the pairs of species and move it is made of. The game takes no brackets, so the string
is the same search multiplied out into clauses that all have to match, each holding terms of which any one will do. A
pill is required or ruled out, which is one press on its face, and a group has no third state: a negated group is the
other junction with its pills negated — `!(a&b)` is `!a,!b` — so that is what a typed `!(…)` becomes.

The terms live in one table, [`src/search/terms.ts`](src/search/terms.ts), and the completions are drawn from it, so
adding or correcting one is still a single line.

### What a phrase can be

A phrase out of the [community list](https://leidwesen.github.io/SearchPhrases/) reaches the page as one of three
things, and which one is the whole of what the table has to say about it. A shortcut is not a fourth: the list's four
are spans wearing a word, which is why they are read as the spans they stand for and why they turn up below under spans
rather than beside them.

A **term** is a word the table owns, which is most of them — `shiny`, `candyxl`, `party`, `kanto`, `@special`. Where the
game takes a second spelling of one, the term lists it under `spellings`: `favourite` and `ultra beasts` are read as the
`favorite` and `ultrabeast` terms, and the term still writes its own word. The Search box also reads two words that are
the site's rather than the game's, `genderless` for `genderunknown` and `defence` for `defense`, and writes the game's.
A **span** is a phrase and a range of values: `cp100-2000`, `countcandy248-`, `maxspirit1-`. A span's phrase sits
_behind_ the numbers for the three IVs, `hp{N}` being the stat where `{N}hp` is the IV, which is the one shape a prefix
alone could not write and the reason a range carries a `suffix` as well. Where the game names a range's values rather
than counting them, the range carries those names as `levels` and the pill picks from them instead of taking digits: a
buddy level is `0` for Not a Buddy through `5` for a Best Buddy, and `buddy2-` is Good Buddy or better. And anything
else is the reader's **own text** — a name, a nickname, `@hydro pump`, `#keepers` — which is what the game does with a
word it does not know, and so needs no kind of its own.

The eighteen types are read four ways, which is four groups rather than a mode over one: `fire` is the type, `<fire`
what hurts it, `>fire` what it can hurt and `@fire` a move it carries. The four share a hue, there being room on the
wheel for fifteen and no more, so the operator in each term's label tells the rows in the list apart, and a pill names
its group in words: `Weak to: Fire`.

Two shapes the catalogue cannot hold are typed as they are: a move behind `@` and its slot, `@3crunch`, for which the
completions offer the four slots, and a tag behind `#`, for which they offer the tags in the open export. The game's own
priority is what lets one mark serve the whole `@` family — a type is read before a move of the same name — and it is
also the catch, so the move Psychic answers to `@psychi`. The one tag the game names itself is the exception to the
second: the Remote Trade tag it makes for trading with Forever Friends is a term, which writes `#remote trade` and reads
the bare `remote trade` as well. A pill holding either shape, or a family behind `+`, says in words what its mark asks
for, as a type's pill does: `@3crunch` reads `Second charged move: crunch`, `#keepers` reads `Tag: keepers` and `+eevee`
reads `Family: eevee`.

**Four phrases are a span wearing a word**, which the list calls shortcuts: `mega` is `mega0-`, `count` is `count2-`,
and `dynamax` and `gigantamax` are those ranges open at the top. Those are read on the way in, so the game's own
spelling arrives as the pill it stands for, and never written on the way out — a shortcut is exactly the thing the list
says gets eaten by whatever is typed next to it, and the span spelled out is the spelling nothing can swallow. Which is
also a caveat the page raises: a move or tag beginning with one of the three unpatched phrases is named under the
string, beside the span the game reads instead of it and what that finds, and the results are what that span finds too.

### What the tree is written as

The game takes no brackets. What it does take is clauses separated by `&`, each a list of alternatives separated by `,`,
`:` or `;`, each alternative a term or a term behind a `!` — and that shape is conjunctive normal form, which every
boolean expression has one of. So [`src/search/clauses.ts`](src/search/clauses.ts) distributes whatever has been
arranged into that form, and [`src/search/query.ts`](src/search/query.ts) joins the result with `&` and a space either
side of it, which _Compact_ leaves out. A shiny Pikachu or an XXL Pumpkaboo — two `all` groups inside an `any`, which
the earlier fixed builder could not say at all — leaves as
`pikachu,pumpkaboo & pikachu,xxl & shiny,pumpkaboo & shiny,xxl`, and not one of those four clauses is a search anybody
would have thought to write.

One reduction happens before the distribution rather than after it, because it decides whether an arrangement can be
written at all. A pill every part of an `any` asks for is lifted out of it: `any(all(s, a), all(s, b))` is
`all(s, any(a, b))`, which is the same search said as a sum where it was said as a product. _A shiny Fire, or a shiny
Water, or a shiny Grass_ is a natural thing to place, and it spreads to two to the power of however many types are named
— 64 clauses at six, past the cap at ten — where the answer is `shiny & fire,water,…` and `shiny` is in every clause.
Dropping those clauses afterwards cannot help, the cap being reached while they are built.

Three costs are worth knowing. An `any` **multiplies** where an `all` adds, so a few groups with nothing in common buy a
great many characters; the converter refuses past a thousand clauses, or past fifty thousand pills between them, rather
than build a string no search box could hold. A clause that asks nothing is dropped — a pill with no bounds filled in
yet, or a group with nothing in it, asks nothing and is read that way rather than guessed at. A term typed without the
number it needs, as in `fire & attack`, is left out too, and a line under the box says so. It says as much where a
number past what a term goes to was read as the nearest one it does go to, as in `14attack`. And the conversion only
means what it says if a comma binds tighter than an ampersand, which is the one thing everything here rests on — and
which the [community phrase list](https://leidwesen.github.io/SearchPhrases/) states outright for this search box: "`&`
and `,` can be used multiple times in one search. Ambiguity is resolved by always considering `,`s nested inside `&`s",
with `meowth,alola&vulpix,galar` as the example. Niantic's own list never combines the two operators, so that is the
source that settles it. The page used to warn whenever a string mixed them and no longer does: there is nothing to warn
about, and the caveat would have been up for nearly every query worth building in any case.

The game's own settings allow a search 1,024 characters, as `maxQueryLength` under `GUI_SEARCH_SETTINGS` in the raw game
master. What it does with a longer one has not been tried on a phone, so **Copy** and **Copy a search for these** still
copy it, and the page says how long it is and that it may not work.

[`src/search/tree.ts`](src/search/tree.ts) owns the arrangement itself: what a pill writes, and the one edit every press
on a pill makes. A node is named by its **path** — `[2, 0]` is the first part of the third part of the root — which is
what a render already knows, so nothing has to mint an identity and keep it in step. The cost is that a path goes stale
the moment something before it is taken out.

### Typing one in

Pressed, the box turns into the search's own text, and [`src/search/parse.ts`](src/search/parse.ts) reads what is typed
there once the reader pauses or leaves the box: `(pikachu&shiny),(pumpkaboo&xxl)` becomes the tree the brackets
describe. That is the inverse of the composer and the easy direction of the two: a reader can say what they mean with
brackets, and the page writes out something the game will take.

The pills and the text are two views of one tree, and focus is the hinge: the box shows pills when nobody is typing in
it, and the reader's own text, brackets and all, while they are. Nothing about focus is in the link or in storage — a
link carries the arrangement, and the text seeds from it on the way in. Text the box cannot read, as with a bracket
still open, is in no link, so [`src/search/unread.ts`](src/search/unread.ts) keeps it for the browser tab: after a look
at another page, Back or a reload it is back in the box, with the line that says what is wrong with it.

While the reader types, [`src/search/complete.ts`](src/search/complete.ts) tints each word by what it reads as — a term
in its category's hue, a span in blue, a name in grey — and offers the word at the caret whatever it could become: the
terms whose label, word or alias it matches, each range by its phrase, each atom empty with the caret between its
brackets, each named level, the move slots, the open export's tags behind a `#`, the species (the first of them with its
family) and the filters, costumes and forms by name, as `filter(Tradeable)` for `tradeable`. That list is eight rows at
most, with each row's kind beside it, so a reader who has not found theirs types on rather than reads on. Once a row is
taken at the end of the search, the next term typed gets an `&` in front of it by itself, as it does after _Type to
add_, whether it starts with a letter, a `(` or a `!`. One taken behind a `)` gets a joiner in front of it. One taken in
front of a bracket or an atom goes in ahead of any `!` on it and gets a joiner behind it, and one taken in front of
`!lucky` takes its place. A word not yet started is offered the catalogue's kinds instead — Status, Type, Ranges and the
rest — each opening its own rows, which is how a reader who does not know what to type finds out what there is. Typing a
kind's name offers it as well.

Between an atom's brackets the box offers its value: the species for `species(…)`, every filter's name for `filter(…)`,
and for `costume(…)`, `form(…)`, `nickname(…)`, `tag(…)`, `country(…)`, `event(…)` and `ball(…)` the names in the open
export, the one on the most Pokémon first. With no export open, `costume(…)` and `form(…)` are offered the names in the
game master, fetched once the box opens, and `ball(…)` every ball; nicknames, tags, countries and events wait for an
export. The rest of the query narrows them where it asks for a species, a form, a costume, a family or a dex number, so
`pikachu & costume(` is offered Pikachu's costumes; a part the game master cannot answer, such as `shiny`, narrows
nothing. A costume is offered by its title from [`src/pokemon/costumes.ts`](src/pokemon/costumes.ts), as `Clone` for the
game master's `Copy 2019`, which is what the results show too, and `costume(…)` finds it by either name. A form is
offered by its title from [`src/pokemon/forms.ts`](src/pokemon/forms.ts) in the same way, as `Hero of Many Battles` for
Zacian's `Hero`, and `form(…)` also finds it by its name on the Pokédex page, as `plant cloak` finds Burmy's `Plant`. An
event is offered by the game's own key for it with its underscores as spaces, as in `community day snivy event name`,
since the game's English names cover only the older events. An atom with nothing to offer, such as `iv(…)`, says what
goes there instead. An empty atom is not refused while the caret is still between its brackets, so taking an atom's row
leaves time to type its value.

The `?` beside Copy and Save opens **How to write a search**, [`src/pages/search-help.tsx`](src/pages/search-help.tsx):
the operators, the spans, the `+ @ # < >` marks and what a bare word matches, then every atom in `ATOMS` with its
description and example. Beside an example the game can take, it shows what Copy writes, got from the composer itself,
so the dialog cannot promise a copy the page will not make. The terms stay in the list, where one whose name does not
explain it has a line under it, and the dialog points there rather than listing them twice.

It is an **import rather than a second composer**. Nothing in it writes a string — it writes a tree, the box draws it,
and the one composer takes it from there, so the pills it leaves can be pressed and edited like any others. A word the
catalogue knows arrives as its own pill, so `shiny` arrives as the Status term and `cp1500-3000` as a span pill with its
two ends set — boxes where the range counts, named dropdowns where it names, so `buddy2-5` arrives reading _Good Buddy_
to _Best Buddy_; `1-151` arrives as _Gen 1_, that being the term which already spells it. A term, a buddy level or a
filter typed by its name in the list arrives as that row, so `tagged` is `#` and `nundo` is `filter(Nundo)`. Anything
else is a name, which is what the game does with a word it does not know. A species typed without its signs, accents or
spaces arrives as the game spells it, `mrmime` as `mr. mime`. Either stays as it was typed where a nickname in the open
export starts with it or a tag there is it, as the game finds those by it. A line under the box says so where a name is
no Pokémon's and none of the reader's own, as `pikchu`, or is terms with the `&` between them missing, as
`shiny legendary`. It gives the game's word for one of a term's aliases, so `alolan vulpix` is told `alola & vulpix`.
Copy stays on for both.

Both of the game's spellings of each operator are read: `&` and `|` are _and_, `,` and `;` and `:` are _or_, and `!`
rules out what follows — a bracket included, which arrives as the other junction with its pills turned, De Morgan being
applied while reading because `tree.ts` keeps negation on the pills and has no negated group.

The test that matters is the round trip: **every string this page writes out of the pills a typed query returns, it
reads back into the same string.** The composer writes on the assumption a comma binds tighter, and the reader has to
make the same assumption to agree, so that one property holds the two halves to one language.

The qualification is a name holding punctuation this page gives a meaning the game does not have. The game has no
brackets at all, so `Mr. Mime (shiny)` is a perfectly good name to send it and a string this reader refuses; a name
holding a `|` comes back as the two pills that `|` asks for. A refusal the reader can act on is the better answer there
than a quoting syntax the game would not read either, and [`src/search/parse.test.ts`](src/search/parse.test.ts) pins
both sides of that line.

**The box reads a superset of the game's syntax.** Every query the game takes means the same here, with the one
exception above: a name holding brackets is read as grouping, or as an atom, and matches no species. An atom is a
function from [`src/search/atoms.ts`](src/search/atoms.ts) written `name(value)`, the name touching its bracket —
`costume(go fest 2026)`, `form(alola)` — and asks the export what in-game search cannot spell; a `(` anywhere else still
groups. An atom holds one value, so `, & | ! ; :` inside one is refused with the outside form suggested, as in
`costume(a),costume(b)`, and _and_, _or_ and _not_ stay outside the brackets. An empty atom is refused, but for
`nickname()`, which is any nickname, so `!nickname()` finds the Pokémon never given one. A span is no atom, so
`cp(1500-2500)` is refused with `cp1500-2500` suggested. Each atom reads its value as a kind from
[`src/search/kinds.ts`](src/search/kinds.ts) — part of a name, the start of one, a number range, a level range taking
halves such as `level(20.5-)` or a date range — so a malformed value is refused as the query is read rather than judged
unsure. Where the game has a term that finds exactly the same Pokémon, Copy writes that term instead — `iv(45)` is `4*`
and `attack(11-15)` is `3-4attack`, the whole list being `NATIVE` in `atoms.ts`, and `tag(keep)` is always `#keep`,
judged by the one function that judges a typed `#keep` — and the box keeps the atom as typed. `family(pikachu)` is
`+pikachu`, but `family(mr. rime)` has no such term: the game's `+mr. rime` finds every Mr. Mime, and only the Galarian
one becomes Mr. Rime. The families a regional form splits like that are in
[`src/pokemon/lines.json`](src/pokemon/lines.json), which `pnpm vend:game-master` writes with the game master. Any other
atom turns Copy off, the game having nowhere to put it. A looser term is never used in its place: `costume` for
`costume(gofest)` would find more Pokémon where the atom is asked for and fewer where it is ruled out, on a page whose
output ends up in a mass transfer.

### Shortening

**Compact**, beside _Clear_, says the same thing in fewer characters — worth having because the in-game search box is a
small one and a long string is pasted with half of it out of sight. The three reductions are the ones where the reader
has named a species at more length than the game needs, or a category has said what its own terms already settle: a name
can lose its tail, since `charmander` and `charma` reach the same one species and so does the dex number `4`, and a
family can be written as its species' numbers or a shorter fragment, `+charmander` as `4-6` and `+slowbro` as `+slo`;
dex spans collapse, into their overlap where they are AND'd and their union where they are OR'd; and `terms.ts`'s
`exclusive`, `exhaustive` and `covers` make `shadow&!purified` say `shadow`, every star rating at once say nothing at
all, and the two backdrops say `background`.

**Every one of them is local to one group.** That is the whole of what the canvas changed about
[`src/search/optimise.ts`](src/search/optimise.ts): the earlier page AND'd one clause per category, so "this category's
terms" and "the terms AND'd with everything else" were the same set and a reduction could be written once against it. An
arrangement can put a category's terms in two different groups, or inside an `any` the rest of the query is not AND'd
with, so each reduction asks only about one group's own parts. A pill one group over is a pill it knows nothing about,
which is the only reading that cannot make a search broader than it was.

It rewrites the _tree_ rather than the string, handing a second tree to the same composer, so the short string goes
through the same distribution and the same clause writer as the long one — and the canvas and the link never stop
carrying what was actually arranged, so switching the toggle back off restores the original rather than leaving a
rewrite to undo. The substitutions are listed under the string, folded behind a count of them. How they stray stays in
sight, because one of them is not an equivalence: a name matches nicknames as well as species, where a dex number
matches the species alone. Which species share a family comes from
[`src/pokemon/evolutions.json`](src/pokemon/evolutions.json), which `pnpm vend:game-master` writes with the game master;
a species that game master does not hold, as Basculegion, keeps the shortening a name gets.

### Grouping the results

Under the string, the Pokémon of yours the search finds are drawn as cards read from the PGSharp export
([`src/pages/search-results.tsx`](src/pages/search-results.tsx)). **Group**, in the card with the string, gathers them
into one card per group — every Pokémon that agrees on each field picked — with how many it holds in a badge in its
corner, so grouping by species, form and costume counts how many of each variant a search found. Pressing a card opens
its group as ordinary cards, and **← All groups** or the browser's Back returns to the groups.

The fields are the ones a Pokémon has exactly one value of — family, species, form, region, costume, shiny, gender,
size, shadow or purified, Dynamax or Gigantamax, lucky, stars, year caught, background and country — which is what keeps
a Pokémon out of two groups at once, and why tags and types are not among them. The list has them under three headings,
**Pokémon**, **Traits** and **Caught**, and a card reads its words in the same order. Stars and year caught go by the
game's search, so a group holds what `0*` or `year2020` finds. A regional form is in the region it is named for and any
other Pokémon in the one its species is from, so Hisuian Decidueye is in Hisui alone, though the game finds it under
`alola` too. Meltan and Melmetal, which no region's search finds, are in none.

[`src/search/groups.ts`](src/search/groups.ts) builds the groups and says what each card reads: an ordinary value says
nothing, so a plain Pikachu is `Pikachu` beside `Pikachu · Party Hat`, unless nothing else would be said; a family reads
`Pikachu family`, and nothing beside the species, which already says it; a costume the export gives by a number newer
than the game data's is grouped as every name it could be, apart from each of them, and reads `Unknown costume` where
those are more than four or fewer than two; a form the game data does not know, which is most often a new costume, reads
`Unknown form`, `Unknown costume` and `Unknown region`; and the picture is drawn from the grouped fields alone, so a
group not split by shiny is drawn in its ordinary colours, and one not split by form or region as its species, in the
picture the Pokédex draws it in. A card never shows a species its group does not hold: a family is drawn as the species
it is named after where it holds one, or else as the first in the Pokédex that it does, and any other group of more than
one species draws none. Where every Pokémon the search finds is shiny, lucky, shadow, purified, Dynamax or Gigantamax,
or has the same background, the groups are drawn so all the same.

The game gives some costumes and backgrounds one name, as GO Wild Area 2026. Where a group of each would read the same,
the background's reads `GO Wild Area 2026 background`.

**Sort** orders the cards by one key or several, each a pill beside **Group**: Pokédex, then Shiny, then CP puts each
species together, shiny ones first, and the highest CP first within each. Each key after the first orders only what the
keys before it leave level. A pill's arrow is the way its key runs, but Recent says `newest` or `oldest`, as its arrow
would point up with the newest first. Pressing a pill turns its key the other way, as CP lowest first, its ✕ takes it
off, and **+** adds a key after the rest, or in place of the default Recent. With two keys or more, each has a grip that
moves it ahead of another or after it, as [the filters' grips](#search-strings) do, and it goes on running the way it
did. Recent has none and stays last, since it leaves nothing level for a key after it to order. Beside the orders the
game has, there are Shiny, Count, Level and IVs, which goes by the three added up, so that the best of many duplicates
come first.

Sorted by HP, IVs or Level, each card shows that number under its CP: the first of them, where the sort has several. A
group's card shows the number of the Pokémon that puts the group in its place, its CP too, so with CP highest first it
is the highest in the group. **Save picture** draws only the CP or the count, whatever the sort.

The grouping and the sort go in the link, from [`src/search/view.ts`](src/search/view.ts), so a shared one opens laid
out as it was left; which group is open does not, and a reload lands on the groups unless a Pokémon's details are open.
What the search says of them is `g=species,form,costume&o=number,count`, a reversed key with a `-` before it, and what
you picked with the buttons is `vg` and `vo`, written the same. A group stands where its first Pokémon would under the
sort picked, except that **Name** goes by the species or, without it, the words on the card, never by a nickname.
**Count**, offered only while the cards are grouped, puts the biggest first in its place among the keys, so Pokédex then
Count puts each species' most common variant first. An open group shows only the keys that some of its Pokémon differ
by, so never **Count**, nor **Pokédex** where they are all one species, and Recent where that leaves none. The others
keep their places in the sort for when the reader goes back to the groups. A group of one Pokémon has no sort to show.
**Count** goes once no field is ticked, and is back if another is ticked before the Group list shuts. Groups the sort
leaves level, as **Pokédex** leaves Raichu and Alolan Raichu, go by form, costume, background, region, stars and country
in turn, none first and then A to Z. A built-in filter can name a grouping and a sort of its own. All Pokémon is only
that: every Pokémon grouped by species, form, costume, shiny, shadow or purified, Dynamax or Gigantamax and background,
in Pokédex order. The sort used to be kept in storage under `search:sort`, and the page clears that key.

**Save picture** downloads the cards as one PNG, to send to someone the list is for: `#remote trade` shows them every
Pokémon you have marked for a Remote Trade. It holds what the page lists, in the same order: the Pokémon, an open
group's Pokémon or the groups, with how many each holds. Each card has the CP, the picture with its marks and
background, the species and the costume, and leaves out the nickname, the favourite star and the moves. A picture holds
1,000 cards at most, as smaller ones could not be read, and more go on to as many pictures as they take, which come as
one ZIP. The button asks for a title to go over the cards and in the file's name, fetching their images meanwhile, and
puts how many there are in its place where it is left empty. Over groups, it can leave out how many each holds. It can
also hold each picture to fewer cards, from 18 in three columns to 112 in eight, each about the shape of a Google
Pixel's screen, and keeps that limit for the next visit. [`src/search/picture.ts`](src/search/picture.ts) lays it out
and [`src/pages/search-picture.tsx`](src/pages/search-picture.tsx) draws it.

### A Pokémon's details

Pressing a Pokémon's card opens everything the export holds of it, and a **Worked out** section with what follows from
its form, IVs and level: its CP at level 40 and 50, and 51 for a Best Buddy, the Stardust, Candy and Candy XL to power
it up that far, and where its IVs rank in the Great, Ultra and Master League among all 4,096 its form can have. The
section says that none of it is read from the game, and is left out for a form the vended game master lacks.

[`src/core/build.mts`](src/core/build.mts) does the sums. A rank goes by attack × defence × HP at the highest level that
fits the league's CP, up to 50, as [PvPoke](https://pvpoke.com) ranks them, and its tests hold it to PvPoke's own
figures. PvPoke leaves out the low IVs a legendary is hardly ever found with, so it can rank one higher among fewer. The
costs are the game master's, with a shadow, purified or lucky Pokémon's own prices, and Eternatus's.

### The view tail

The Search box can say the grouping and the sort too, as a view tail at the end of its text:
`shiny | group by species, form | sort by pokedex, !cp`. A `|` is the game's AND everywhere else, so only a part that is
`group by` naming fields the Group list holds or `sort by` naming sort keys counts, read from the end back (`tailOf`),
and `shiny | group by` still asks for a name. A key sorts from low to high, Recent counting the time since a Pokémon was
caught so that it puts the newest first, and a `!` in front of one sorts it from high to low, so `!cp` is CP highest
first. A key with any other sign, as `-cp` has, is refused, with the two ways to write it under the box (`signRefused`).
High to low is the game's way round for CP, HP, Favourite and the page's IVs, Level, Shiny and Count, so the tail writes
those with a `!` when the sort's pills run them that way. The box takes the tail off before it reads the search
(`readBox`), so Copy never writes it, and the parser, which also reads the searches the game holds, never sees one.
While you are not typing, each part of the tail is a pill after the search's own, and its ✕ takes it off.

The tail is part of the search, so a filter saved from it keeps it. What the **Group** button and the sort's pills pick
is yours instead: it stays from one search to the next until you press **Clear**, and a filter is saved without it. The
dialog that saves a filter has a box to tick to save it too, which puts it in the tail as though you had typed it. Each
part of the view is the first of these to say it (`viewIn`):

1. The tail.
2. The first filter the search names that says it, by its own tail or by a filter it names in turn. A ruled-out
   `!filter(…)` says nothing.
3. What you picked with the buttons, which starts as ungrouped, and Recent.

So `filter(All Pokémon)` is grouped by its seven fields, `filter(All Pokémon) | sort by cp` keeps that grouping and
`| group by nothing` takes it off, and the next search goes back to your own. The buttons change a part where it is said
(`relaid`): sorting `shiny | sort by cp` by HP makes it `shiny | sort by !hp`, and sorting `filter(All Pokémon)` gives
it a tail, since nothing else would override the filter. Opening a filter up with the **▾** keeps the view as it was,
with a tail where that takes one (`saidOpened`), and the **▴** takes that tail off again.

A link is to open as it was sent, whatever filters the browser it opens in has. So its `g` and `o` hold what the filters
the search names say as well as what its tail does, and a part that a filter of the same name says otherwise there goes
in the tail (`saidInLink`). A link from before `vg` and `vo` has all its view in `g` and `o`, and so does a filter saved
then, which still opens as it was saved: take the pills off and save it again to have it leave yours alone.

## Pokédex

The **Pokédex** page ([`src/pages/pokedex.tsx`](src/pages/pokedex.tsx)) is the whole national dex drawn as the game's
own Pokédex: a grid of glass tiles, each the species' picture over its number, under a card naming the region. A
**Regions** sheet picks a region — every generation's card carries its starters and how much of it is registered — and a
search sheet narrows the grid by name, type or number, by whether a species is in the game yet, and by toggles for a
shiny, a wild spawn, a category (Legendary, Mythical, Ultra Beast, Baby, Regional) or what is not yet marked as
registered. The whole name of a type finds the species whose entry shows it for any form, beside those with the word in
a name.

The tabs along the foot — Pokémon, Shiny, Lucky, XXL, XXS, G-Max, Mega, Shadow, Purified and 100%, in the game's order —
redraw the grid as that dex. The Pokémon tab fills a tile for every species in the game; each of the others fills a tile
once any form of the species is marked there, as the game does once any form is registered. The Mega and G-Max tabs draw
a species that has one as its Mega or its G-Max. The rest are empty tiles: the species' silhouette over its number, as
the game shows one seen but not yet registered, with its name under a mouse. The Shiny dex turns the page gold. The card
heading the grid counts what is registered in the open mode against what the filters leave, with the counts for the four
hunt modes — Shiny, XXL, XXS and 100% — beneath. In every mode but Pokémon only a species registered or missing there
counts, on the card and in the Regions sheet alike, so a region with nothing left to find says **Complete!**. While a
search or a filter is on, its words are under the region's name. A grid of the missing with nothing on it says that
nothing is missing, not that nothing matched.

Picking a tile opens the species' **Pokédex entry** ([`src/pages/pokedex-entry.tsx`](src/pages/pokedex-entry.tsx)),
which is laid out as the game's: the picture on the sky, the number and the name, a row of the species' forms, its
genders and types, a switch saying **Registered** or **Missing**, and how many of the tiles that take a Pokédex mark are
registered, over all its forms. Under **Caught** is a tile for each thing there is to register: the plain one, Shiny,
100%, Lucky, XXL, XXS, each Mega, G-Max, Shadow and Purified, then a tile for each costume the reader has. One not
registered is a silhouette, but for a Mythical's 100%, XXL and XXS, which are left out until they are registered, as in
the game. So are Eternatus's and Zygarde's. None of them is missing before then but Meltan's, which spawns. The game
leaves out a Mythical's shiny as well, where the page has its silhouette once it is out. Picking a tile draws it large
and has the switch be about it, and picking the shiny turns the entry gold. A form after the first has its plain and
shiny tiles alone, as in the game. So does a costume while it is picked, less the shiny where that is not out, and
pressing it again, picking the form or **Back**, beside **Edit**, takes it off. An entry opens on the tile of the mode
it was opened from. Under **Info** is what the game does not say: whether the species is in the game, has a shiny and
spawns in the wild, and the same for each of its forms. Both end in a link into the **Search** page, for the species or
its family.

**Edit**, over the tiles, has a press on one mark it as registered or missing in place of picking it, until **Done**,
and has the costumes moved. The tiles that are left out are there to mark meanwhile. It stays on from one species to the
next, and why a press changed nothing is said beside **Done**, which stays in view over a long list.

The costumes are in the order the account registered them, as in the game, with the ones the game has as forms after the
rest. The export does not give that order, so it is worked out from when the first Pokémon still held in each was
caught, or traded to the reader, and can be off where the first one caught has been transferred. One that has evolved
since counts as well. So each is dragged to its place while editing, with the mouse, a finger held on it first or the
arrow keys. Your order is kept for each form under `pokedex:costume-order` by
[`src/pokedex/costume-order.ts`](src/pokedex/costume-order.ts), a costume registered after it goes on the end of those
the game has with it, as forms or not, and **Reset order** goes back to the one worked out.

[`src/pokedex/entry-tiles.ts`](src/pokedex/entry-tiles.ts) works the tiles out from the dex, the bundled game data and
the Pokédex marks. The plain tile takes no mark, being registered for every species in the game, nor do a costume's,
which are there only while the export holds one. Its shiny fills in once the export holds that too.

The arrows step through the species the filters left, and the address carries the mode, the filters and the open
species. A tile on the grid is a link to that address, so it opens in a new tab as any link does, except while a press
on it marks it. The tile of a species not in the game yet is faded and opens nothing, and the arrows pass over it. A
species that the export holds is in the game, whether or not [`availability.json`](src/pokemon/availability.json) has it
yet. Until it does, its entry has no Shiny, 100%, XXL or XXS tile, and a dash under **Info** for whether it has a shiny
or spawns.

A **Pokédex mark** says the reader has a species registered, and is made with that switch, with **Edit** for several of
one entry's tiles or, for many species at once, with the round **Edit** button under the tabs, which has a press on a
tile mark it instead of opening it and another take the mark off. The Pokémon tab has nothing to mark, so there **Edit**
says to pick another. A tile marked on a grid of the missing ones keeps its place until **Done** or a change to what the
grid shows, so the next press lands on the tile it was meant for. A shiny is marked a form at a time, so in the Shiny
dex a species with several opens on its entry rather than guess at one, and its tile says how many of them are marked,
as `1/2`, while marking or with **Missing shiny** on. The other three are marked for the species whole, as the game
registers them: Alolan Meowth's entry has a SHINY tile and no other. So are Lucky, Mega, G-Max, Shadow and Purified, and
no feed filter watches for those. A species with several Megas, as Charizard is, opens on its entry in the Mega dex too.
What is not in the game, a shiny that is not out included, cannot be marked and is never missing.

PGSharp's export makes them by itself: each time one is read, off a phone, from a file or as the next visit starts,
[`src/pokedex/held.ts`](src/pokedex/held.ts) marks every shiny, XXL, XXS, 100%, Lucky, Mega, G-Max, Shadow and Purified
in it. It takes no mark off, since a Pokémon stays registered once it is transferred. Nor can the reader take one of
these off by hand, even where they had marked it before the export did: a press on it says that it came from the export.
The demo phone marks nothing, being nobody's account. A shiny marks nothing where the export does not settle its form,
as an Unown with its letter unset could be any of them.

The site holds one trainer's data at a time, since two collections mixed would be nobody's: an export of another
trainer's is refused, and 📱's panel says whose data is there. To start over with the other trainer, press **Forget** in
that panel and tick its box. Forget alone leaves the Pokédex its marks, which are still the first trainer's, so
another's export is refused until they are off too. The box takes off every mark the export made, one made by hand first
among them, and with no Pokémon left **Forget** does the same. A trainer who has changed their name in the game is known
by their Pokémon, most of which are the same as before. A site backup of another trainer is not refused, since an import
is asked for: its export takes the place of the one here, and the first trainer's export marks go even where the backup
is from before they had lists of their own. One with export marks and no Pokémon, as after **Forget** alone, takes the
first trainer's Pokémon out as **Forget** does, the folder they are read from included, and Settings says so.

The round **PGSharp** button opens the **PGSharp filters** sheet, which lists every feed filter with how many species it
watches and a switch for whether it goes in the [PGSharp backup](#import-into-pgsharp). Four are built in, one a hunt.
The reader makes others by narrowing the grid, to Kanto say, and saving it there under a name. What is kept is the
search rather than the species it found, so each download works it out again. The tab it was saved from says what it
looks for: from Shiny, XXL, XXS or 100% it takes that built-in filter's range, notification and priority and watches
only what is missing, and from any other it watches every match, whatever its size or IVs. **Open** puts its search back
on the grid, to change and save again, and a name already in use is asked about before it is replaced. **Delete** leaves
an **Undo** in the filter's place until something else in the sheet is changed. A filter with nothing to watch, every
match being marked or none of them wild, says so and is left out of the backup.
[`src/pgsharp/own-filters.ts`](src/pgsharp/own-filters.ts) keeps the switches and the reader's own filters in
`localStorage`, beside the marks.

[`src/pokedex/entries.ts`](src/pokedex/entries.ts) reads [`src/pokemon/pokedex.ts`](src/pokemon/pokedex.ts) for the
flags and for what there is to mark, and [`src/pokedex/marks.ts`](src/pokedex/marks.ts) keeps the Pokédex marks in
`localStorage`, two lists a hunt, one for those made by hand and one for those the export made, so the site backup
carries them and no link does. The built-in feed filters and the Live PokeMap display filter are built from both when
they are downloaded or copied, and watch for whatever is missing that the wild can turn up. A browser that has marked
nothing is missing everything. PGSharp stores a species as its dex number and nothing finer, so Shiny Hunting watches
for one until every form of it that spawns is marked. The page says when a species is missing but the nearby feed cannot
alert on it: only a raid will ever produce a 100% Mewtwo.

No species is listed by hand. [`src/pokemon/species.ts`](src/pokemon/species.ts) takes their names from the
[`pokemon`](https://github.com/sindresorhus/pokemon) package, whose list is the dex in order, so `pokedex.ts` holds only
what is more than a name and a number. A new generation arrives as an update to the package, and the tests fail on that
update until [`src/pokemon/generations.ts`](src/pokemon/generations.ts) has it too.

Most of the flags are vended. [`src/pokemon/availability.json`](src/pokemon/availability.json) lists the species and
regional variants not in the game yet, and which of the rest and of the costumes have no shiny, which
[`scripts/vend-availability.mts`](scripts/vend-availability.mts) works out from [PvPoke](https://pvpoke.com)'s game
master and [Leek Duck's shiny checklist](https://leekduck.com/shiny/):

```sh
pnpm vend:availability
```

The [Vend workflow](.github/workflows/vend.yaml) runs it on a schedule, so a debut or a new shiny reaches this page, the
Search box's suggestions and the feed filters with nothing edited by hand. A run that would take a Pokémon back out of
the game, or its shiny away, is refused rather than written, since the game does neither and a list that came back short
looks like exactly that. A species' class is in [`src/pokemon/classes.json`](src/pokemon/classes.json), which
`pnpm vend:game-master` writes with the game master. What `pokedex.ts` still says by hand is which species are Regional
or a Baby, which do not spawn in the wild, and which single forms are not in the game, or have no shiny, where the rest
of their species do.

The game master lists a Pokémon long before it comes out, so one with no picture there is often right. What is out and
has none is what `pnpm check:assets` ([`scripts/check-assets.mts`](scripts/check-assets.mts)) names: a shiny on Leek
Duck's checklist, a form the Pokédex has in the game or a background. The Vend workflow runs it as a job of its own
after every vend, so a missing picture fails that workflow and holds nothing back.

[`data/game-master-version.json`](data/game-master-version.json) says which game master is vended. It holds the same two
fields as the [`timestamp.json`](https://github.com/alexelgt/game_masters/blob/master/timestamp.json) beside the dump it
is made from, so the vended one is behind whenever the two differ.

### Where the pictures come from

The pictures are the game's own, from [`JabLuszko/pogo_assets`](https://github.com/JabLuszko/pogo_assets), a fork of
[`PokeMiners/pogo_assets`](https://github.com/PokeMiners/pogo_assets). The fork has new files first, and PokeMiners'
copy is updated from it, sometimes weeks later. On 2 January 2027 that copy had nothing newer than 28 October 2026, and
so no picture of Mega Clefable, which came out on 28 November. The fork had that and every file PokeMiners' copy has.

The site takes three things from it:

- **The icons of the Pokémon and the types,** which the pages load from GitHub as they draw them.
- **The backgrounds' pictures,** which `pnpm vend:game-master` copies into [`data/backgrounds/`](data/backgrounds).
- **The game's English text,** which the same command takes the names in the game master from. It lists the fork's icons
  there as well, which is how a page knows what there is a picture of.

`REPOSITORY` in [`src/pokemon/pogo-assets.ts`](src/pokemon/pogo-assets.ts) is the one place the code names the fork. To
use PokeMiners' copy again, or another fork with the same folders, change it there and in the Pokédex page's footer, and
run `pnpm vend:game-master`. The Vend workflow also runs it once the change is on `master`. A Mega the new source has no
picture of then loses its tile.

The fork has a Mega's picture two or three weeks before the Mega comes out. `COMING_MEGAS` in
[`src/pokedex/entry-tiles.ts`](src/pokedex/entry-tiles.ts) keeps one off the page until its day, and is kept by hand.

The Pokédex draws the same 256×256 renders [`src/core/game-master.mts`](src/core/game-master.mts) matches a screenshot
against, so the two cannot disagree about what a species looks like. Most of the dex is `pm{dex}.icon.png`, which the
number alone derives; `build:sprites` ([`scripts/build-sprites.mts`](scripts/build-sprites.mts)) writes the ones it does
not — and beside them, in `data/form-types.json`, each species' types off the same form and then its other forms', which
its entry shows and which a search for a type goes by — read out of the committed game master so the build reaches no
network, and prints how many species that leaves drawing a render. Scatterbug and Spewpa draw the species' render though
none of their patterns has one. The rest have no artwork in the game at all, being species it has not released, and fall
back to [PokeAPI](https://github.com/PokeAPI/sprites), which covers the dex by number. A species whose picture does not
load keeps its number, and the picture is asked for again once the browser is back online.

A species the game draws only as a form — Unown, Burmy, Mimikyu — has no picture of its own, so the table names one of
its forms. Which one comes from [`src/pokemon/pokedex.ts`](src/pokemon/pokedex.ts): `addForms` lists a species' forms in
the game's order, so the first is the one that stands for the species. Spinda and Minior alone reach no answer that way,
Spinda's patterns being numbered where that table names them and Minior's Core Form being seven colours, and take the
first the game master lists. The build names each species that does.

## Import into PGSharp

The **PGSharp** tab on the **Integrations** page (`#/integrations?tab=pgsharp`,
[`src/pages/integrations.tsx`](src/pages/integrations.tsx)) builds a _partial_ `PGSBackup-YYYYMMDD.dat` holding every
route and waypoint here plus the nearby-feed filters from [`src/pgsharp/filters.ts`](src/pgsharp/filters.ts):
`Shiny Hunting`, `100%`, `XXL` and `XXS`, each watching for what is not [marked on the Pokédex](#pokédex), and any the
reader has saved. The panel lists the ones that go in the file, each with how many species it watches, and links to the
Pokédex's PGSharp filters sheet, where they are switched off and added to. How many filters PGSharp takes and how long a
name it shows have not been tested. No existing backup is needed: click **Download**, then import the file into PGSharp
and type `pogo-utils` into its import prompt as the password. Importing replaces your routes, waypoints and nearby-feed
filters and resets the feed menu’s two quick slots, which the format carries alongside and PGSharp’s importer refuses a
backup without; the rest of your PGSharp profile is left as it was. Everything runs in the browser.

The file is PGSharp's `HLXBKUP` container, sealed with AES-256-GCM under the password: a 10-byte envelope, a 16-byte
salt and a 12-byte nonce, then the gzipped JSON payload with its 16-byte tag. PGSharp refuses the plain envelope on
import (as "Wrong File Format") and the empty-password one at its import prompt — the two flavours it writes itself are
a password-protected v2 and a device-keyed v3, and its v2 importer only takes a non-empty password — so the site picks
one and hands it back to the reader to re-type. The `personal` object carries `owner` and `feedOptions` fields alongside
the two `sections`, which the importer also refuses a backup without. [`src/core/hlxbkup.mts`](src/core/hlxbkup.mts)
says how each field is written, including the per-section SHA-256 the app recomputes on import.

Every favourite is named with its country's flag in front — `🇳🇱 Amsterdam, Netherlands`, `🇯🇵 Ueno Park, Tokyo, Japan` —
matching PGSharp's own hot places (`🇺🇸 Pier 39, California, USA`). The favourite format has no icon field, so the flag
is simply part of the name; it is derived from the `<pgr:country>`, and a country the viewer has no code for stops the
build rather than importing unflagged. Both lists still sort by the name itself, so a flag never moves an entry.

Each waypoint also carries the IANA timezone its coordinates fall in (`Europe/Madrid`), read from the boundary data in
[`tz-lookup`](https://github.com/darkskyapp/tz-lookup) — a zone name belongs to a polygon, so no offset calculation can
stand in for it. Routes have no timezone field, matching PGSharp. A waypoint outside ±90/±180, which `tz-lookup` will
not name, is written without a timezone and the page says how many were left out; PGSharp accepts entries either way.

`pnpm pgsdata` converts a backup to the JSON payload inside and back, for reading or editing one off the phone. With no
`--password` it reads and writes a backup sealed under the site's default password (`pogo-utils`), so a backup built
without typing a password opens with no `--password`; one sealed under anything else needs that password named.

```sh
pnpm pgsdata to-json PGSBackup.dat > backup.json                      # a backup built with the default password
pnpm pgsdata to-json PGSBackup.dat --password hunter2 > backup.json   # one sealed with a different password
pnpm pgsdata to-dat backup.json > PGSBackup.dat                       # pack JSON back into a backup
```

## Import into Live PokeMap

The **Live PokeMap** tab on the **Integrations** page writes a [Live PokeMap](https://livepokemap.com) _display filter_:
an allowlist of every wild species with a shiny not [marked on the Pokédex](#pokédex), as the dex numbers its filter
stores. Click **Copy to clipboard**, then press **Import** under Live PokeMap's own display filters. A copy rather than
a download because its importer takes neither a file nor a pasted field — it calls `navigator.clipboard.readText()` and
reads whatever is on the clipboard, so a downloaded file would only have to be opened and copied out by hand first. With
every wild shiny marked there is nothing to copy, and the page says so rather than write an allowlist of nothing, which
nobody has checked Live PokeMap reads as no species rather than every one.

It is the shinies alone. XXL, XXS and 100% are thresholds rather than lists — `filterXXL`, `filterXXS` and `minIV` say
them without naming a species, and Live PokeMap surfaces all three unprompted, its `alwaysShowSize` and
`alwaysShowPerfect` defaulting on. `alwaysShowZero` and `alwaysShowRare` default on too, which keeps 0% and the species
it counts as rare on show, as the page says. Which species are missing a shiny is the one thing it cannot work out for
itself, and it is the same list PGSharp's Shiny Hunting filter watches. Switching that filter off, or saving others, on
the Pokédex's PGSharp filters sheet changes nothing here.

**Importing replaces your display filters entirely.** Live PokeMap spreads an imported `config` over its own defaults
rather than over what you had, so every field the file leaves out — the IV and level bounds among them — goes back to
its default. The file therefore carries only the two fields this collection has an opinion about, and the panel says so
above the button.

Not to be confused with Live PokeMap's own **Config** export, the `{"_version": 1, "settings": {…}}` file. That one
honours a seven-key allowlist of interface preferences and silently drops anything else, so a species list cannot be
expressed in it at all; the two formats are not interchangeable in either direction.

## Installing as an app

[`manifest.json`](manifest.json) lets a phone add the site to its home screen and open it without the browser's toolbar,
starting on the Events page, with a long-press shortcut to each tab. Those two members are not in the checkout's copy:
[`scripts/build-manifest.mts`](scripts/build-manifest.mts) writes them into `dist/manifest.json` from the router's page
table in [`src/page-table.ts`](src/page-table.ts), so renaming or adding a page moves its shortcut with it rather than
leaving one that quietly opens the Events page. [`scripts/assemble.mts`](scripts/assemble.mts) resolves every path in it
inside the build the same way it resolves the markup's: an icon or a shortcut naming a file that moved fails the build
rather than drawing a letter tile on somebody's home screen.

The icons the manifest names are not in the checkout at all: [`scripts/build-icons.mts`](scripts/build-icons.mts)
renders each from [`favicon.svg`](favicon.svg) straight into `dist/icons/`, the way the calendar feed is written rather
than kept, reading the manifest for the sizes to draw and for the plate colour behind a maskable one. The ball is
therefore drawn in exactly one place. They are PNGs at the sizes the manifest declares because Chrome matches an
installable icon by its declared pixel size and wants both a 192 and a 512. A maskable icon is the same ball inset to
two thirds of its canvas — far enough in to keep the rim inside the central 40% radius a launcher promises to keep when
it crops the icon to its own shape — composited onto an opaque plate, because the corners of a cropped icon are never
transparent. At 768 that inset is exactly 128 pixels, so the ball is rendered at 512 rather than resampled from it.
Nothing in the chain honours `prefers-color-scheme`, which is what makes `favicon.svg`'s themed rim come out in the
light theme's dark colour every time, rather than whenever the person rendering it by hand remembered to.

## Pokémon inventory

The Search and [Organise](#organise) pages and the [Pokédex](#pokédex) know your Pokémon from PGSharp's export,
`PGSStats.json`. PGSharp writes the whole account, decoded, to that file on the phone once its inventory export is
switched on in its settings, and the site reads it off a connected phone or as a file you open.
[`snapshot.mts`](src/inventory/snapshot.mts) turns it into rows, one per Pokémon. The export states the exact IVs, the
form, the level from the CP multiplier (a best buddy's boost added in), shadow and purified, Dynamax and Gigantamax
outright, so every field is read rather than inferred. A `costume` the export names only by a number the game master has
no name for is kept as the costumes the dex could be wearing rather than guessed, or as `null` where those are fewer
than two. The country a Pokémon was caught in is worked out from the S2 cell the export gives for the place, by the
borders in [`@rapideditor/country-coder`](https://github.com/rapideditor/country-coder) (ISC), so one caught beside a
border can be put in the country across it. The country is all the site says of the place, which can be somebody's home.
Reading the game's data out of PGSharp breaks Niantic's terms of service; the risk to the account is yours to weigh.

The phone is reached over WebUSB with [Tango](https://tangoadb.dev/) (`@yume-chan/adb`, MIT), picked through the
browser's own device chooser, and has to be authorised on the phone the first time as it does for `adb`. It is a
Chromium API, so Chrome or Edge, and a phone an `adb` server on the same computer already holds cannot be claimed —
`adb kill-server` first. Where the connection will not come up, [WebADB](https://webadb.com/) is a shell over the same
WebUSB to find out why; it is a hosted app rather than a library, which is why the site imports Tango instead. On a
phone or a tablet the site offers no phone to connect, since nobody plugs one phone into another.

The phone is connected with 📱 in the top bar rather than from any one page, and the connection outlives the tab it was
made on: [`src/phone-store.ts`](src/phone-store.ts) holds it for the document until it is disconnected there or
unplugged, so `adb` cannot reach the phone until then or until the site is closed. The Battle tab plays through it,
[`src/inventory-store.ts`](src/inventory-store.ts) reads PGSharp's export off each phone it comes to hold, which the
Pokédex marks, the Search page judges a search against and the Organise page makes its plan from, and the Search page's
**Send to phone** walks the game's storage search to read its favourite searches and add to them. The export lists those
too, in the game's own encoding, which [`protobuf.mts`](src/core/protobuf.mts) reads, so the list to send from can say
what the game has before the walk, but only the walk knows what it has now. The walk taps the screen and reads it with
the OCR below, finding each favourite's full text in the input bar the game raises over the keyboard, which
`uiautomator dump` can see. It types a search into that bar with `input text`, or, for one with a character that cannot
type, such as the é in Flabébé, has [`Views.java`](src/tools/adb/views/Views.java) set the bar's text. The demo phone
starts with the favourites its made-up export lists and keeps what it is sent in memory instead.

With no phone to hand, **Try the demo phone** beside **Connect** in 📱's panel holds a demo phone instead, which answers
from recorded screens rather than an account, so each tab can be tried without one; **Disconnect** puts it away, and
brings back your own Pokémon where its made-up ones took their place. Its battle is a recorded video, which a browser
without WebCodecs, such as Firefox for Android, cannot play, and the Battle tab says so there. The demo phone is offered
only while no phone the site was allowed is plugged in, and the browser's chooser cannot list it, offering USB devices
alone.

**Send to phone** and the Battle tab read the phone's screen. [`png.mts`](src/core/png.mts) decodes a PNG with
[fflate](https://github.com/101arrowz/fflate) rather than `node:zlib`, keeping both the `Viewport` chunk a stitch
carries and the uncorrected colours a reader matching by colour needs, which `createImageBitmap` would lose. Text is
read with [tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0) in
[`ocr-wasm.mts`](src/core/ocr-wasm.mts), with the whitelist and page segmentation mode passed per read. Its model is
`eng.traineddata` from `tessdata_fast` 4.1.0, fetched once from that tag and kept in the browser.

Nothing read leaves the page. What it fetches carries nothing about the screen: the model, and the game master — the
vended [`data/game-master.json`](data/game-master.json), which the build publishes rather than the page fetching the 23
MB it is made from. The screenshots it reads stay in memory.

The suite reads the captures with tesseract.js too. It takes the model from an installed Tesseract, so it reaches no
network, and checks that it is the same file the page fetches: `brew install tesseract` and `apt install tesseract-ocr`
both install it.

## Organise

The Organise page compares PGSharp's export with a set of rules, the Default strategy, and lists what to change for your
storage to follow them. It changes nothing itself: you make each change by hand in the game and tick it off.

Each rule has a tag, and most can favourite the Pokémon too. These are the tags the settings start with. Change one to a
tag you already have, or clear it to turn its rule off.

| Tag               | Goes on                                              | Favourite | A reason to keep |
| ----------------- | ---------------------------------------------------- | --------- | ---------------- |
| Hundo             | Every Pokémon with perfect IVs                       | Yes       | Yes              |
| Living Shiny      | The best shiny of each form                          | Yes       | Yes              |
| Living Costume    | The best of each form in each costume                | Yes       | Yes              |
| Living Background | The best of each form with each background           | Yes       | Yes              |
| Max Level         | Every Pokémon at level 50 or above                   | Yes       | Yes              |
| Best Buddy        | Every Best Buddy                                     | Yes       | Yes              |
| Reserved          | What you promise to a trainer, which you tag by hand | No        | Yes              |
| Remote Trade      | What is worth trading, up to a number of each        | No        | Only for trade   |
| Shadow            | Every Shadow Pokémon                                 | No        | No               |
| Purified          | Every Purified Pokémon                               | No        | No               |
| Dynamax           | Every Dynamax Pokémon                                | No        | No               |
| Gigantamax        | Every Gigantamax Pokémon                             | No        | No               |

Every [meta-relevant](#meta-relevant-pokémon) Pokémon with perfect IVs is made a favourite. Of the rest, only the best
of each form is, with its Shadow, Dynamax and Gigantamax ones each having a best of their own. The others are listed as
spares for you to decide on, unless another rule or a tag of your own keeps them. One that is a favourite is listed too,
as this rule may have made it one before you had a better one.

A tag comes off a Pokémon that no longer fits its rule, but for Reserved, and every other tag is left alone. A tag of
your own keeps a Pokémon too, as does a favourite of your own, and so does having three stars or more where it is
[meta-relevant](#meta-relevant-pokémon). Whatever is left over is listed last as what could be transferred. That can
hold the only one you have of a form, Lucky Pokémon and ones with a legacy move. Rare Pokémon that cannot go in a Remote
Trade, such as Mythical ones or a shiny you got in a trade, are left out of the list and only counted under it. With the
Remote Trade rule off, so are all rare Pokémon and all that are worth trading.

[`default-strategy.ts`](src/organise/default-strategy.ts) works out the plan, and settles: an export written once every
change is made asks for no more. What a Pokémon is worth in trade comes from
[`trade-values.ts`](src/organise/trade-values.ts), kept by hand.

**Copy search** copies a search that finds a group in the game, which [`searches.ts`](src/organise/searches.ts) works
out. It goes by no tag or favourite that another group changes, so the groups can be done in any order. A group too much
for one search is split by region and then further, and a Pokémon that no search finds alone is listed to look for by
hand.

**Show only these species** narrows the page to the species you pick, so you can work through your storage a few at a
time. The plan is still worked out from every Pokémon you have, and a search finds the species picked and no others.

The settings, the species picked and the ticks are kept in the browser and go in the site backup. A tick is of the
Pokémon in its group, so one made for some species stays when you pick others, and a group only part done has a dash in
its box. The ticks are of one export: opening the same one again keeps them, and opening one written after a change
clears them. Those on the demo phone's plan are kept apart from yours, and only until the site is closed or reloaded.

### Meta-relevant Pokémon

[`src/organise/meta.ts`](src/organise/meta.ts) says whether a Pokémon in the export is worth keeping several of for GO
Battle League or for raids. It goes by two lists, and also counts a Pokémon that can still evolve into a listed one or
be fused or crowned into one. A costume counts as the Pokémon under it, except Armored Mewtwo, whose stats are its own.

[`src/organise/pvp-meta.json`](src/organise/pvp-meta.json) is the top 50 of Great, Ultra and Master League by
[PvPoke](https://pvpoke.com)'s rankings, which [`scripts/vend-meta.mts`](scripts/vend-meta.mts) writes in the game
master's names:

```sh
pnpm vend:meta
```

The [Vend workflow](.github/workflows/vend.yaml) runs it on a schedule, after the game master's own vend. Rankings that
come back short, or that name a Pokémon the game master does not have, are refused rather than written.

[`src/organise/raid-attackers.ts`](src/organise/raid-attackers.ts) is the raid attackers, kept by hand. PvPoke ranks
Trainer Battles alone, and what is worth having several of for raids is a matter of taste past the best few of a type.
The file says how to add one.

## Trainer battles

`pnpm battle` plays the game's Team Leader training battles one after another, driving the phone over `adb`, which has
to be on `PATH`. Automating input breaks Niantic's terms of service, so run it on an account whose loss you would
accept. It needs the phone plugged in: it keeps the screen awake only while USB powers the phone, and over wireless
debugging the screen comes too slowly to play by.

```sh
brew install android-platform-tools   # or: apt install adb
pnpm battle run --leader spark --league great --count 5
```

Start it from the map, or anywhere between the result of one battle and the start of the next: from the map it opens the
main menu's BATTLE and scrolls the Battle tab down to the Training card. It swipes across the field for fast moves.
While the opponent has shields left, read off the hexagons along the top, it throws its cheapest charged move to draw
them; once they are gone, the one worth the most for each point of energy it costs, and of two worth as much, the
cheaper, which fires sooner — a move's worth being power, times STAB, times its effectiveness against the opponent,
adjusted for the chance it raises or drops our own attack or their defense as though that touched one more hit of its
size, bar our attack's where their next hit would faint us with no shield to stop it — keeping the energy for it while a
weaker one is ready instead, unless such a hit can come first: a charged move that the energy counted off the hits on
our bar affords, or their next fast move. It reads the moves off the labels under their buttons and the two Pokémon off
the names along the top, every few seconds. A nicknamed Pokémon of yours is named by the party screen instead, whose
pictures it matches against the game's icons, as the lead and then whichever it sent in after a faint, passing over any
that cannot hold the moves read; one it still cannot name, or an opponent it cannot read, counts as neutral. Before it
uses a party it reads each card's moves off the game, once for each card it has not tried: it taps the card for the
selection screen, searches for it by species and CP, holds it to show its moves, then clears the search and cancels,
leaving the party as it was. The moves name a nicknamed Pokémon its picture did not, and judge each benched one by the
charged moves it has rather than all its species can learn. After a faint it sends in one the opponent cannot hit super
effectively, or failing that one it cannot with the moves it has thrown, then the one that hits it hardest. In the
minigame it finds the bubbles by the thrown move's type colour, read off the game's icon for the type, and swipes along
each chain of them, sweeping rows only where none are found. The shield prompt never says which move is coming, so it
judges by the hardest the opponent could have — of those its players run, or both of its own once the banners after
earlier prompts have named them, and of those the energy it is counted as having off the hits on our bar affords — with
each side built as the strongest spread for the CP its HUD shows, and takes a shield where that hit would take nine
tenths of the HP left, where any move it could have would take 1/1.4 of it, or where the hit, or any move it could have,
would leave no more than the opponent's fast moves take before it can throw its next charged move, once for each shield
we hold, as PvPoke's battle AI would judge it; or where it does not know enough to tell. A charged move that always
raises or drops attack or defense, such as Close Combat or Icy Wind, moves the hit too, shielded or not: ours as it
throws them, the opponent's off those banners, each side's undone when its Pokémon leaves the field. With none of our
shields left, a move that drops our own defense waits while the opponent's counted energy affords a charged move we
would survive, and none it could have would take 1/1.4 of the HP left, until that lands or our energy could have filled.
Training has no rematch, so between battles it taps its way back round — the result's ✓, the leader, BATTLE, the league,
then USE THIS PARTY on the game's recommended party. It keeps the screen awake while it runs and puts the setting back
after. Where nothing on screen has been recognised for 20 seconds it stops rather than tap at a screen it does not know,
and `--keep-frames DIR` saves the last few frames it saw.

A GO Battle League party named with `--party` is remembered from one run to the next, so its cards are used without
being read again, bar one seen to have another species or CP. A changed move shows on neither, so after changing the
party pass `--recheck`, which reads every card again:

```sh
pnpm battle run --mode gbl --league master --party GBL --recheck
```

`--keep-video FILE` keeps the whole of the screen the run watched, battles and the menus between them, as MPEG-TS video
that `mpv` or `ffplay` plays, so any moment the log names can be looked at afterwards, not only those around a faint or
a shield prompt. A moment's time in the video is its time in the log, seconds since the run began, across the restarts
`screenrecord`'s three-minute limit makes. It is the H.264 the run already decodes, kept rather than recorded a second
time, so it costs the phone nothing more; the run does a little more work, cutting it into pictures and writing about 30
of them a second to disk, at most about 15 MB a minute and less for a still screen. A browser does not play MPEG-TS;
`ffmpeg -i run.ts -c copy run.mp4` makes one it does, its times the same. Like any capture of the phone it shows the
account's trainer names, so it is not to be committed as it is.

The Battle tab plays the same battles from the browser, over WebUSB, with the options `run` takes but for the frames and
the video kept, and the same panel, less its lines for debugging, drawn beside the phone's screen. How it is put
together, and the strategy it plays by in full, is in [`src/tools/battle/README.md`](src/tools/battle/README.md).

A screenshot takes 0.8–1.9 seconds over `adb` against a turn of half a second, so a battle is watched as video instead:
`screenrecord` on the phone sends H.264 at 30 frames a second and `ffmpeg` decodes it, which needs `ffmpeg` on `PATH`
beside `adb`. Text is read with tesseract.js, as in the browser: two workers kept for the run read a battle's band for
about a third of the CPU a `tesseract` started afresh spends loading its model. The first run also downloads that model,
4 MB, and the game's form icons for the party screen, some 40 MB, each kept for a week like the game master.
[`src/tools/battle/recognise.mts`](src/tools/battle/recognise.mts) reads which part of a battle a frame shows from
colour samples alone, cheap enough for every frame; [`src/tools/battle/menus.mts`](src/tools/battle/menus.mts) reads the
screens between battles off full screenshots. No phone's shape is the reference: a position down the screen is written
as where the game pins the piece — the top edge, the foot, or a fraction of the height between — and how many of the
screen's widths it sits from there, a number every phone agrees on, as [`src/core/layout.mts`](src/core/layout.mts)
explains. The top of a battle is drawn lower on some phones than others, so what is up there is measured from the names,
wherever they are. A position added needs its anchor too, measured on both the Pixel 8 Pro's fixtures and the Pixel 4
XL's, which the tests read alike. `pnpm battle record` saves what the recognisers are tuned against, at the phone's own
shape:

```sh
pnpm battle record --seconds 60 battle.h264
```

## Phone

`pnpm phone screen-off` turns the phone's panel off, to spare an OLED the still HUD of a long run of battles, and
`pnpm phone screen-on` turns it back on; `--serial` picks a phone where more than one is plugged in.

```sh
pnpm phone screen-off
pnpm battle run --mode gbl --league master
pnpm phone screen-on
```

The panel goes dark beneath Android rather than the phone going to sleep, as scrcpy's `--turn-screen-off` darkens it, so
the game goes on drawing, `screenrecord` on recording and touches on landing: a Master League set on a Pixel 4 XL went
4–1 with its panel dark. Android is not told, so the panel stays dark until `screen-on`, or until the phone sleeps and
is woken, which Pokémon GO's own wake lock puts off for as long as the game is in front.
[`src/tools/adb/screen-power.mts`](src/tools/adb/screen-power.mts) explains how, and why the dex it runs is committed.

`pnpm phone about` prints what the phone says of itself — maker, model, Android version, screen size and battery charge
— one field a line, which is how to tell at a glance which phone `--serial` picked.

`pnpm phone find NAME` prints the absolute path on the phone of the newest file called NAME under shared storage, and
exits 1 where there is none. MediaStore is asked first and the storage walked with `find` where it cannot be, as
[`Device.locate`](src/core/adb.mts) explains; `--serial` picks a phone where more than one is plugged in.

```sh
pnpm phone find PGSStats.json
```

`pnpm phone pull NAME [LOCAL]` runs that same search — one `adb` on its own cannot — and pulls the newest match to
`LOCAL`, or to the current directory under its own name where `LOCAL` is left out, matching `adb pull`'s own default.
`LOCAL` may name a directory, in which case the file is written inside it. The printed line is the path the file landed
at. `find` and `pull` run with the phone connected over wireless debugging too; the other commands need it plugged in.

```sh
pnpm phone pull PGSStats.json
```

## Live PokeMap watcher

`pnpm watch:livepokemap` keeps a [Live PokeMap](https://livepokemap.com) session open the way a browser tab would and
pushes a notification to a phone through [ntfy](https://ntfy.sh) for each spawn one of its queries wants. A query is a
Live PokeMap display filter, one file each: whatever its own **Export** writes, or the shiny hunt the
[Integrations page](#import-into-live-pokemap) copies, pasted into a file.

```sh
LPM_USERNAME=… LPM_PASSWORD=… NTFY_TOPIC=… pnpm watch:livepokemap shiny-hunt.json perfect-dratini.json
```

It runs in the foreground until stopped. Leave `NTFY_TOPIC` unset to run it console only: each match is printed in full
instead, with a Google Maps link, once per spawn as a notification would be. `NTFY_SERVER` points it at an ntfy server
other than `ntfy.sh`, and `NTFY_TOKEN` gives it an access token for one that needs it. Subscribe to the same topic in
the ntfy app on the phone. The topic is as good as a password on the public server, since anyone who knows it can read
what is sent there, so pick one nobody would guess. It gives each connect two seconds per address family rather than
Node's 250 ms, which `ntfy.sh` overruns from a slow link, so no `NODE_OPTIONS` is needed for that. None of these values,
nor the token the login answers, is ever printed; `--verbose` adds each request as it is sent and a line per poll.

Any of these can go in a `.env` at the repository root instead of the command line, one `NAME=value` per line, which git
ignores. One set on the command line still wins over the file.

Each notification names the species and form, why it matched (shiny, 100%, XXL, XXS), IV, CP and level, where the spawn
is and when it despawns, and opens that spot in Google Maps when tapped. A spawn notifies once however many queries want
it and however many polls carry it.

**What the world view can see.** The watcher watches the whole world, as the map does zoomed all the way out. From there
the server answers two lists: every 100% IV spawn, whatever species the filter names, and the account's own shinies of
the species it does name. A spawn in the first list is wanted where the filter would draw it on the map, so a shiny hunt
still notifies every 100% spawn while its `alwaysShowPerfect` is on — the default — as its map would show them. A shiny
is wanted where the filter's species list admits it. Nothing else reaches the world view: a 98% spawn, an XXL below
100%, a 0%, a PvP rank, a rare species. A query asking for any of those is told so when the command starts, rather than
left to wait for something that cannot come.

**What the account can see.** Live PokeMap shows Pokémon with IVs from its Explorer plan up, and your own shinies only
on Premium. The first poll says whether the account has shiny access; without it, no shiny is ever notified.

**How it behaves.** It asks once per `viewport_refresh_seconds` from `/api/config` (15 today, and never under 5, as the
page holds it), with one request however many queries, carrying a filter wide enough for all of them. Before the first
it makes the reads the page makes on load, and it never writes: the page saves your interface preferences on load, and
doing the same would overwrite your display filters with the watcher's. The login's token lasts a day with no way to
refresh it, so a refused token is answered by logging in again. A refused or failed request is waited out, doubling from
30 seconds to 15 minutes, rather than asked again at the poll rate; a login refused outright stops the command.

Automated access is against Live PokeMap's terms, and the account is at risk however closely the watcher keeps to what
one tab does — Node's requests do not look like Chrome's to Cloudflare, whatever headers they carry. The risk is yours
to weigh.

## Prior art

The Events page began as a look at three sites covering the same ground, each worth visiting in its own right:

| Site                                                           | What it is                                                                        |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [PGO Calendar](https://vivific.github.io/pgocalendar/)         | A calendar of current and upcoming events.                                        |
| [Event Board](https://hydrorx1.github.io/POGO-Event-Timezone/) | The same events read against a world clock, and it publishes iCalendar feeds too. |
| [SWFLJOHN](https://swfljohn.com)                               | Events and GPX routes on one site — the pair of things this repository holds.     |

The last two are built on the same [ScrapedDuck](https://github.com/bigfoott/ScrapedDuck) mirror of Leek Duck as the
Events page here, so an event missing from one is usually missing from all three.

The trade values in [`src/organise/trade-values.ts`](src/organise/trade-values.ts) were drafted from the
[r/PokemonGoTrade value reference](https://pogotrades.github.io/), which rates each category of rare Pokémon in moons
and is worth reading for why.

## License

The code, the documentation and everything else made for this repository are under the [MIT License](LICENSE.md). What
came from somebody else is not, and stays under its owner's terms:

- **Niantic and The Pokémon Company** — the game's names, artwork and data:
  [`data/game-master.json`](data/game-master.json), [`data/silhouettes.json`](data/silhouettes.json), the pictures in
  [`data/backgrounds/`](data/backgrounds), by way of [`pogo_assets`](#where-the-pictures-come-from), the lists made from
  the game master in [`src/pokemon/`](src/pokemon) and the screenshots, recordings and icons in the test fixtures.
- **[Dittobase](https://dittobase.com/pokemon-go/backgrounds), [Bulbagarden Archives](https://archives.bulbagarden.net)
  and [Serebii](https://www.serebii.net/pokemongo/backgrounds.shtml)** — the backgrounds' art in
  [`backgrounds/`](backgrounds).
- **[Leek Duck](https://leekduck.com)** — the events in [`data/events-feed.json`](data/events-feed.json), by way of
  [ScrapedDuck](https://github.com/bigfoott/ScrapedDuck), and the shinies in
  [`src/pokemon/availability.json`](src/pokemon/availability.json).
- **[PvPoke](https://github.com/pvpoke/pvpoke)** — which species are in the game, in `availability.json` as well, and
  the Pokémon it ranks highest, in [`src/organise/pvp-meta.json`](src/organise/pvp-meta.json), under PvPoke's own MIT
  license.
- **[Topografix](https://www.topografix.com/gpx.asp)** — the GPX schema, [`resources/gpx.xsd`](resources/gpx.xsd).
- **[king-owl](https://github.com/king-owl/pogo-gpx-archive)** — 14 routes and 21 waypoints in [`data/`](data).
  - Routes: Botanic Garden (Wellington), Central Park, Golden Gate Bridge, Hibiya Park, Honolulu Downtown, Memorial
    Park, Nagai Park, Navy Pier, Parque San Pablo, Pier 39, River Park, the short route at the Royal Botanic Gardens
    (Sydney), The Walk and Ueno Park.
  - Waypoints: Berlin, Boston, Chicago, Dubai, London, Los Angeles, Melbourne, Mexico City, Moscow, Munich, New York
    City, Osaka, Paris, Pier 39, San Francisco, Santa Monica Pier, Seoul, Sydney, Taipei City, Tokyo and Zaragoza.
- **arspoofing** — four routes in [`data/`](data): City Centre (Dortmund), Fort Canning Park, the long route at the
  Royal Botanic Gardens (Sydney) and Westfalenpark.
