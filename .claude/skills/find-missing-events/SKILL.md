---
name: find-missing-events
description: >-
  Cross-checks the official news list at pokemongo.com/en/news against data/events.json and the ScrapedDuck feed, finds
  announced regional or in-person events that neither source carries, and proposes entries for data/events.json. Use
  this whenever the user asks whether any events are missing, wants the event list checked, audited, refreshed or
  brought up to date, mentions comparing against pokemongo.com or the official news, asks why an announced event is not
  showing on the Events page, or wants a regional event added — even if they never name the news page or the feed.
---

# Finding events the Events page does not carry

The Events page merges two sources, and this skill audits the gap between them and Niantic's own announcements.

- **The ScrapedDuck feed** mirrors Leek Duck and covers the game's scheduled content thoroughly. It is the bulk of the
  page and needs no help. The page reads it from `data/events-feed.json`, a copy the Vend workflow refreshes on a
  schedule, where `compare-sources.mts` below reads the live mirror — which is the right source for an audit, the copy
  lagging it by hours.
- **`data/events.json`** is the repository's own list, for events the feed does not carry. Every entry written in it by
  hand is a `regional-event` — a type ScrapedDuck never emits, registered locally in `src/pages/events-tracks.tsx` —
  because what Leek Duck systematically omits is the region-locked, in-person kind: City Safari, a campus festival, a
  mall tour, a national partnership. The exception is an entry marked `"adopted": true`, a feed event a waypoint still
  names that the Vend workflow copied in, feed `eventType` and all, when the feed dropped it, and that it removes again
  once the feed lists it anew.
- **`pokemongo.com`** is the source of truth for what has been announced, and is what this skill reads: the news
  archive, and the in-person events index beside it.

So the job is narrow: find the **regional or in-person events** that Niantic has announced and neither source names, and
offer to add them. That narrowness is the point — the news archive is mostly content the feed already has, and widening
the net past regional events fills the report with noise the maintainer has to re-reject every run.

## Read the sources before deciding anything

```sh
node .claude/skills/find-missing-events/scripts/compare-sources.mts
```

Run it from the checkout root; it takes about half a minute. It walks the **whole** news archive — 223 articles back to
mid-2025 when this was written, not just the front page — reads the in-person index and the feed, and reports what no
source accounts for as three lists: events that look missing, articles that look like they change an event we already
carry, and in-person listings no source names. A fourth lists the still-running articles `data/events.json` links to.
Each row of the first two carries the closest names the sources hold, scored.

Two things about that walk are worth knowing, because both have already cost a run its answer.

- **The archive paginates on `?nr=<offset>`, and the plausible-looking `?no=<offset>` is silently ignored**, answering
  with the newest thirty however large you make it. A walk using `no` looks like it paginated and in fact reads page one
  over and over.
- **Reaching past the front page is the whole game for this skill.** The events this repository exists to hold are the
  long ones — an airline partnership, a national-trust season, a nine-stop tour, a six-month mall tour — and those are
  announced months ahead, so they are off the front page while still running. Four such events were live and invisible
  to a front-page audit. If you find yourself reading only the latest thirty articles, you are auditing the wrong set.

Trust the matched half and spend your attention on what is left, apart from the articles the fourth list puts back. Slug
equality is reliable because Leek Duck derives its slugs from these same announcements, but it matches an article rather
than an event, so an article `data/events.json` links to counts as matched from its first entry on, however many events
it announces.

## Triage what the script leaves you

The report has four lists. The first two are there for opposite reasons, the third is a cross-check, and the fourth puts
back what matching by article hides.

**"Announced, unaccounted for, and not yet over"** is the discovery list. Everything an article's own prose dates into
the future and no source names. That date filter is what makes a 223-article archive readable — a long-running event
usually states how long it runs, while a Community Day can only name its one weekend. The article's words decide, not
`datePublished`, which dates the press release and is routinely months out in either direction.

An event with no end names only its start, so once it has begun its dates read as those of one that is over. An article
that says there is none, as `no set end date` or `during park hours`, is therefore listed whatever dates it names, below
the dated ones. Read it for whether the event is still on, since nothing takes it off this list but an entry. One that
says nothing of its end is still filtered out.

**"Undated, but naming something we hold"** is the correction list, and it exists because the date filter has one blind
spot it cannot close: an article that _changes_ an event gives no new date. "The event will be rescheduled to a later
date" names nothing, so a postponement is invisible to a filter built on future dates — which is exactly backwards,
because an update is worse than a gap. A gap omits an event; an update makes one we already publish wrong, and the
`events.ics` feed has already told subscribers when to turn up. So an undated article naming an event a source holds is
surfaced on a second, orthogonal signal: not _is this ahead of us_ but _does this touch something of ours_. Read these
for whether the dates we carry still hold. This list is ordered newest first and its tail is weak matches — a "GO Pass:
March" note scoring 0.50 against "GO Pass: September" — so it thins out as you go down rather than needing to be read
entire.

**"In-person index, not yet over, unaccounted for"** is the cross-check, and empty is its expected state. The index
lists only in-person events, so a row in it is regional by construction and needs no sorting into kinds; what it needs
is a check that the feed or `data/events.json` does not already carry it under another ID, since the match is on slug
alone and this list prints no candidates. One that is truly absent is a gap the archive walk should also have surfaced,
so find its article — in the discovery list, or failing that with `read-article.mts` — and propose it from there. The
listing's dates are whole days, so take the times from the article.

**"Held locally, not yet over"** is the one list of matched articles. A tour announced in one article, such as a mall
tour, has an entry per stop, all linking that article, so it counts as accounted for from its first entry on and a stop
it gains afterwards reaches none of the other lists. Each row prints the entries behind its article, so check the events
the article names against them. `! runs past ours` marks an article whose prose names a date after the last entry's end,
which is how an extension or a stop added at the end shows, so read those first — though that is the same crude date the
discovery list is filtered on, so the prose decides. A stop added between two we hold moves no date, so an article
announcing several events needs reading even unmarked. An entry whose `end` is `null` keeps its article here for as long
as we hold it, whatever dates the article names, so read that one for whether the event is still on as well.

What reaches you in the discovery list divides two ways, and only the second is worth adding.

**It is not a regional event.** A ticketing update, a "Know Before You GO" venue guide, a "Save the Date", patch notes,
a GO Battle League rotation note, a season, a global event the feed simply names differently — none of these belong in
`data/events.json`. Check the candidate list first: a score near 1.00 usually means the feed or the local file already
has the event under other wording, which is a match the script declined to assert rather than a gap.

**It is an announced regional or in-person event that nothing here names.** Report these. A campus event, a mall tour, a
partnership with a venue or an airline, a city-specific celebration. The one exception is the Pokémon 30th Anniversary
Mall Exploration (`apac-mall-exploration-2026`): its ten venue windows were carried once and then removed by the
maintainer as not interesting enough to list. Nothing links the article now, so it stays in the discovery list. Reject
it on sight rather than proposing it again.

A date the parser failed to read would be filtered out silently, and so is an event still running whose article does not
say it has no end, so the counts at the end of the report are printed for a reason: before concluding that a specific
event you suspected is genuinely absent, check it is not sitting in them.

No article list is one-article-one-event, so resolve each by reading rather than by counting:

- **One article, several events.** A City Safari announcement covers three European cities; a "Save the Date" covers
  three GO Tour stops; a mall tour lists eleven venue windows across three countries. Some of those may already be
  present and some not, and once `data/events.json` links the article it moves to the fourth list.
- **Several articles, one event.** An announcement, a venue guide and a ticketing update are three articles about the
  same event.

## Read the articles you are unsure about

```sh
node .claude/skills/find-missing-events/scripts/read-article.mts <slug>
```

This prints the article's `headline`, `link` and `image` — the last taken from its structured data, which is where
existing entries' image URLs come from character for character, so never retype one — then the date the script read, and
then the prose. It exits with an error on a slug that does not exist, which is worth trusting: `/en/news/<slug>` returns
a real 404, unlike the rest of the site, where an unknown path serves the app shell with status 200.

**Read the prose for the dates rather than taking the `runs until:` line.** That line is the crude furthest-date-named
signal the triage filter runs on — good enough to decide whether an article is worth your time, and not good enough to
put in a commit, since it cannot tell a start from an end or an event date from a mention of next season. What you are
looking for reads like `Monday, September 28, at 10:00 a.m. to Thursday, October 1, 2026, at 8:00 p.m. local time`. Note
the trap in that example: the start often omits the year, which you take from the end.

## Report before writing

Say what you found and what you are proposing, then wait. Date extraction from prose is the step most likely to be
wrong, and a misread date is much cheaper to catch in a proposal than in a commit. Give, for each proposed event, the
article it came from, the exact JSON entry you would insert and the waypoint beside it, and say plainly which unmatched
articles you rejected and why — that is how the maintainer checks your triage rather than just your parsing.

**Lead with anything already published that is now wrong.** A missing event is an omission the maintainer can add
whenever they read your report; an entry whose dates an article has since changed is actively telling calendar
subscribers to turn up at the wrong time, and the `events.ics` this repository publishes has already gone out. Put that
first and say so, rather than letting it sit in a list of proposals ordered by date.

An entry takes this shape, and only `name`, `start` and `end` are yours to judge:

```json
{
  "eventID": "citysafari-brisbane-2026",
  "name": "Pokémon GO City Safari: Brisbane",
  "eventType": "regional-event",
  "heading": "Regional Event",
  "link": "https://pokemongo.com/en/featured-in-person-events/citysafari/brisbane",
  "image": "https://lh3.googleusercontent.com/pfmQwowEancYRhhAC8W9PnYllGycWzZxU3tvtZOAhe2prk4cu0bKVTbY4NWBgFCnyByzJINEPG7lvPJHsEeGF83m2QJotvZe-pyGZWxl95fO=s0-e365",
  "start": "2026-09-26T00:00:00.000Z",
  "end": "2026-09-27T08:00:00.000Z"
}
```

- **Leave `added` out.** It is the instant the event first reached the site, and the Vend workflow stamps it on the push
  that lands the entry. One written now would predate whatever the workflow vends before this lands, and a browser that
  had already seen past that would never mark the event New.
- **`eventType` and `heading` are always `regional-event` and `Regional Event`.** They are what gives the event its
  colour and its filter chip on the page, and nothing else is written into this file by hand.
- **`eventID` is yours to choose and is not the article slug.** It is a short, stable name ending in the event's year:
  `citysafari-brisbane-2026` for an article slugged `brisbane`, `30th-anniversary-kuala-lumpur-2026` for one slugged
  `event-kuala-lumpur-30th-anniversary-2026`. Group siblings under a shared prefix so a family of events sorts and reads
  together, and keep it unique — GPX files reference these IDs in `<pgr:event>`, and `pnpm lint` rejects an ID this file
  repeats, as it does a `<pgr:event>` naming one this file does not have.
- **`end` is `null` for an event whose article says it has no end, or gives none.** A made-up date would take it off the
  page while it is still running.
- **`name` is the event's name, not the headline.** Niantic writes headlines as marketing
  (`PokéXciting! Comes to KLCC Park — Get Ready, Kuala Lumpur!`); the entry gets the name the event goes by
  (`PokéXciting! — Kuala Lumpur`). The article body usually states it plainly as a heading above the dates.
- **Where one article announces several events, each gets its own entry**, with a `link` that may be shared.

### Giving each event a waypoint

Propose a waypoint beside each entry: a `<wpt>` whose `<pgr:event>` names the new `eventID`, which is what the Events
page links through to and what a trainer teleports to. Mark the `<pgr:event>` `temporary="true"`, so the daily prune
removes the waypoint when the event ends, and its file too if that leaves the file empty.

```xml
<wpt lat="12.345678" lon="98.765432">
  <name>Harbourside Plaza</name>
  <extensions>
    <pgr:city>Port Ellery</pgr:city>
    <pgr:country>Exampleland</pgr:country>
    <pgr:event temporary="true">harbour-festival-port-ellery-2027</pgr:event>
  </extensions>
</wpt>
```

- **Put it at the venue the article names**, such as `Harbourside Plaza` or
  `the outdoor plaza in front of Port Ellery Central`. Look the venue up with OpenStreetMap's Nominatim
  (`https://nominatim.openstreetmap.org/search?format=jsonv2&q=<venue>`) rather than estimating it, and give the
  coordinates to six decimal places along with the result they came from, so the maintainer can check the spot.
- **An event that runs across a whole city or country has no venue**, so its waypoint is the city the article names, or
  failing that the capital.
- **A venue still "to be announced" gets no waypoint.** Say so in the report rather than guessing one.
- **Leave `temporary` off only for a place worth keeping after the event**, such as a landmark the map has a reason to
  hold anyway, and say in the report which waypoints those are and why. Without the marker the prune removes only the
  `<pgr:event>`, and the waypoint stays on the map for good.
- **It goes in the country's file**, `data/<Country>.gpx`, in the format the README's
  [File format](../../../README.md#file-format) section sets out: among that file's waypoints sorted by `<name>`, and
  with a `<pgr:city>` unless the name is the city itself. A country with no file yet needs a row in `src/countries.ts`
  unless it already has one, left there when the prune deleted its last file, and `pnpm lint` only reads a new file once
  it is staged.

### Choosing between a floating time and a UTC instant

This distinction is load-bearing: it decides what a subscriber's calendar shows, and the wrong one shifts an event by
hours. **What settles it is how many time zones the event spans and whether the announcement gives clock times** — not
the phrase "local time", which appears in single-city announcements too and so distinguishes nothing.

- **An event in one place with stated hours is one worldwide instant**, so convert its local wall clock to UTC and write
  a trailing `Z`. Brisbane, Marseille, Munich, Lisbon, Rio and Boston City Safari all started at `10:00` local on the
  same day and were stored as six different instants — `T00:00`, `T08:00`, `T08:00`, `T09:00`, `T13:00`, `T14:00`.
- **An event running in several zones at once is a floating time**, so write the wall clock with no zone and no `Z`:
  `2026-10-02T10:00:00.000`. 10am wherever the reader is, which is what such an announcement means and what an iCalendar
  floating time expresses. A partnership running across Europe or a stamp rally across several countries is like this.
- **An event given only as whole days is a floating time too, even in one place**, starting at `T00:00:00.000` on its
  first day. With no clock to convert, writing the venue's midnight as UTC would make a calendar west of it draw the
  event starting a day early, inventing precision the announcement never gave. A mall tour's venues, a run's city
  weekends and a UK-only season are like this.

So a mall tour across three countries takes floating times even though it names exact hours, a one-city festival takes
instants even though it says "local time", and one mall's window given as dates takes floating times although it is in
one place.

**For an event given as whole days, end at the last moment of the final day rather than midnight of the next**, or a
calendar draws an extra day: `2027-04-30T23:59:59.000`.

## Writing and landing the change

Once the proposal is approved:

1. **Insert each entry in `start` order.** The hand-written entries are sorted by `start` ascending and nothing enforces
   it, so keep them that way by hand — including after correcting an existing entry's dates, which can move it. Any
   `adopted` entries trail them where the vend appended them; leave those be, since the vend removes them.
2. **Add each waypoint to its country's file**, and add a new file and the `src/countries.ts` row it needs.
3. **Run `pnpm exec prettier --write data/events.json`.** `pnpm lint` checks this file's formatting and will fail on it
   otherwise.
4. **Stage the GPX files and run `pnpm lint`** to confirm nothing else broke. It reads the `eventID`s and dates in
   `data/events.json` too, so an `end` that is a date with no time, which would fail the daily prune for every entry, is
   refused here rather than after the merge.
5. **Commit the entries and their waypoints together and land them through a pull request.** A `<pgr:event>` naming an
   ID `data/events.json` lacks fails the lint, so the two cannot land apart. Stage those paths rather than the tree.
   `master` rejects a direct push, so branch and open the pull request the way the repository's `CLAUDE.md` says every
   change lands, rather than from a copy of its rules here that would drift.

**Do not run `pnpm vend:events`.** It rewrites `data/events-feed.json` from the live mirror, which the Vend workflow
refreshes on its own anyway — so running it now sweeps unrelated feed drift into a commit that should carry one entry.
`pnpm lint` is safe: it builds the calendar feed and the two indexes, and all three are generated rather than tracked.
