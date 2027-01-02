/**
 * Copies Leek Duck's event list into `data/events-feed.json`, from ScrapedDuck's JSON mirror of it. The Events page
 * and `scripts/build-ics.mts` both read that committed copy, so the page and the calendar are always the same fetch —
 * and it is the feed's only history, ScrapedDuck's `data` branch being force-pushed on every scrape.
 *
 * The one script that touches the network, which is why it is no step of `pnpm build`: `pnpm lint:types` *is*
 * `pnpm build`, so folding it in would put somebody else's server in front of every lint.
 *
 * The clock is read only for an event this repository has never vended, so an unchanged file after a run still means
 * the feed has not moved. `vendable` is what makes that true of a list re-scraped every ten minutes, and `stamp`
 * carrying each `added` forward is what keeps it true of the stamps.
 *
 * A rename, as `renames` reads one, takes the old entry's stamp and `renamedFrom`, and every `<pgr:event>` naming the
 * old ID is rewritten to name the new one. An entry in `data/events.json` that overrides the old one moves to the new
 * ID, as `moveOverride` has it, since under the old one it would be listed beside the event instead of over it.
 *
 * It stamps `data/events.json` too, whose entries are written by hand and land without one. That is the vend's job
 * rather than the author's for the reason `stamp` gives, and why the Vend workflow runs on a push to that file.
 *
 * And it adopts into `data/events.json` any feed event a GPX entry still names when the feed drops it, for the reason
 * `adopted` gives.
 *
 * Usage, from the repository root:
 *
 *   pnpm vend:events
 *     Download the event feed and write it to `data/events-feed.json`, with what follows from it in `data/events.json`
 *     and the GPX files.
 *
 * `--help` or `-h` prints this.
 */

import {
  datesOf,
  LOCAL_EVENTS,
  moveOverride,
  renames,
  stamp,
  stampsOf,
  UPSTREAM_URL,
  vendable,
  VENDED_EVENTS,
  withRenames,
  type StampedEvent,
} from '../src/event-feed.ts';
import { adoptable, eventProblems } from '../src/event-checks.mts';
import { fetchJson } from '../src/core/fetch-ok.mts';
import { flagsOf, reportFailure } from '../src/core/node/flags.mts';
import { changesOf, vendText } from '../src/core/node/vended-file.mts';
import { eventRefs, gpxSources, parseGpx, renameRefs } from '../src/gpx-source.mts';
import { eventsFor, readEvents, writeEvents } from '../src/event-files.mts';
import { writeFileSync } from 'node:fs';

flagsOf(import.meta.url);
reportFailure();

const previous = readEvents(VENDED_EVENTS);
const local = readEvents(LOCAL_EVENTS);

// Read before anything is written, since a GPX file that will not parse throws. Thrown after the event feed copy was
// rewritten, it would lose the only list adoption can take a dropped event from, and no later run could adopt it.
const sources = gpxSources().map((source) => ({ ...source, refs: eventRefs(parseGpx(source.contents)) }));
const referenced = new Set(sources.flatMap(({ refs }) => refs.map((ref) => ref.eventID)));

const now = new Date();

const upstream = await fetchJson(UPSTREAM_URL);

// The previous copy's stamp wins, with a local entry's standing in for an ID that upstream has only now picked up: the
// event was on the page already, so arriving in the feed does not make it new. A later entry in the `Map` wins, hence
// the previous copy is spread last. Its `start` and `end` are carried into `vendable` for the same reason: upstream
// blanks both once the event is over, where the previous copy held the dates it ran. An adopted entry's are carried
// too, since the previous copy lacks it by definition: a feed that lists it again already blanked would otherwise
// release it dateless, which `ended` never reads as over, so the prune would never take it or the references to it.
// A rename's stamp is spread first, so one its new ID already carries wins. An adopted entry's earlier IDs are carried
// over as well, being all that ties what a browser saved under one of them to the event.
const feed = vendable(upstream, new Map([...datesOf(local.filter((ev) => ev.adopted)), ...datesOf(previous)]));
const renamed = renames(previous, feed);
const events = stamp(
  withRenames(feed, [...local, ...previous], renamed),
  new Map([
    ...stampsOf([...renamed].map(([eventID, old]) => ({ ...old, eventID }))),
    ...stampsOf(local),
    ...stampsOf(previous),
  ]),
  now,
);

// Every rewrite worked out before anything is written, so a reference `renameRefs` refuses leaves the tree as it was.
const renamedTo = new Map([...renamed].map(([to, old]) => [old.eventID, to]));
const rewrites = sources.flatMap(({ fileName, contents, refs }) => {
  const renamings = refs.flatMap(({ element, eventID }) => {
    const to = renamedTo.get(eventID);

    return to ? [{ element, to }] : [];
  });

  return renamings.length > 0 ? [{ fileName, contents: renameRefs(contents, renamings), count: renamings.length }] : [];
});

// A renamed event is looked for under its new ID, so that it reads as one that changed.
vendText<StampedEvent[]>(VENDED_EVENTS, await eventsFor(VENDED_EVENTS, events), `${events.length} events`, (was, is) =>
  changesOf(
    'event',
    new Map(was.map((ev) => [renamedTo.get(ev.eventID) ?? ev.eventID, ev])),
    new Map(is.map((ev) => [ev.eventID, ev])),
    (eventID, { name }) => `${name} (${eventID})`,
  ),
);

for (const { fileName, contents, count } of rewrites) {
  writeFileSync(fileName, contents);
  console.log(`${fileName}: pointed ${count} reference(s) at a renamed event`);
}

/**
 * The feed events a GPX entry names that the feed has just dropped, as the previous copy had them, other than a rename,
 * whose references now name the new ID. The feed drops an event once it is over, and sometimes before, and
 * `validate-gpx.mts` refuses a reference to an event neither list has, so leaving one behind would fail every deploy
 * until the file was edited by hand. Adopted into `data/events.json` instead, the event is the prune's like any other:
 * gone once it is over, and its references with it, a temporary entry whole. The previous copy's dates are what
 * `vendable` carries forward when upstream blanks them, so the adopted entry is taken with the dates it ran — or none,
 * for an event the feed never dated, which `prunable` reads as over already.
 *
 * Nothing holds the feed to the rules `data/events.json` has, and one entry that breaks them would hold back this vend
 * and every later one, which would adopt it again. So `adoptable` changes the dates that do, and an ID the previous
 * copy lists twice is adopted once, as the later of the two, which is the one the page and the calendar show.
 *
 * Marked `adopted` so that it is released, removed again, once the feed lists it anew: left in place it would override
 * the feed's entry for the rest of the event's life, hiding any reschedule or rename upstream makes.
 */
const vendedNow = new Map(events.map((event) => [event.eventID, event]));
const released = local.filter((ev) => ev.adopted && vendedNow.has(ev.eventID)).map((ev) => ev.eventID);
const kept = local.filter((ev) => !released.includes(ev.eventID));
const localIds = new Set(kept.map(({ eventID }) => eventID));
const dropped = [...new Map(previous.map((ev) => [ev.eventID, ev])).values()].filter(
  ({ eventID }) =>
    referenced.has(eventID) && !renamedTo.has(eventID) && !localIds.has(eventID) && !vendedNow.has(eventID),
);
const adopted = dropped.map((ev): StampedEvent => ({ ...adoptable(ev), adopted: true }));

// Looked for under every earlier ID rather than the one just renamed, since an override can merge after the run that
// found the rename. The old entry is at hand in that run alone. An ID the feed lists again is an event of its own, and
// an override of it stays with that one.
const overrides = events.flatMap((ev) => {
  const from = ev.renamedFrom?.findLast((eventID) => localIds.has(eventID) && !vendedNow.has(eventID));
  const ours = kept.find(({ eventID }) => eventID === from);
  const replaced = renamed.get(ev.eventID);
  const old = replaced?.eventID === from ? replaced : undefined;

  return ours ? [{ ours, moved: moveOverride(ours, old, ev), late: !old }] : [];
});

// An override is left under its old ID where we have an entry for the new one, since `validate-gpx.mts` refuses two
// entries of one ID, and that would hold back this vend and every later one.
const moves = new Map(
  overrides.filter(({ moved }) => !localIds.has(moved.eventID)).map(({ ours, moved }) => [ours, moved]),
);
const current = kept.map((ev) => moves.get(ev) ?? ev);

// An override takes the stamp of the feed entry it replaces, for the same reason. Written only when something was
// unstamped, adopted, released or moved, so a run that does none of them leaves a hand-kept file exactly as it was.
const unstamped = current.filter((ev) => !ev.added).map((ev) => ev.eventID);

if (unstamped.length > 0 || adopted.length > 0 || released.length > 0 || moves.size > 0) {
  await writeEvents(LOCAL_EVENTS, [...stamp(current, stampsOf(events), now), ...adopted]);
}

for (const { ours, moved, late } of overrides) {
  console.log(
    `${LOCAL_EVENTS}: ` +
      (moves.has(ours)
        ? `moved the override of ${ours.eventID} to ${moved.eventID}` +
          (late ? ' as it was written, so check its name and link' : '')
        : `${ours.eventID} overrides nothing now, ${moved.eventID} having its own entry`),
  );
}

if (unstamped.length > 0) {
  console.log(`${LOCAL_EVENTS}: stamped ${unstamped.join(', ')}`);
}

if (adopted.length > 0) {
  console.log(`${LOCAL_EVENTS}: adopted ${adopted.map(({ eventID }) => eventID).join(', ')} from the previous feed`);
}

for (const ev of dropped) {
  const problems = eventProblems([ev]);

  if (problems.length > 0) {
    const { start, end } = adoptable(ev);
    const dates = `start ${JSON.stringify(start)} and end ${JSON.stringify(end)}`;

    console.log(`${LOCAL_EVENTS}: ${problems.join('; ')}, so it was adopted with ${dates}`);
  }
}

if (released.length > 0) {
  console.log(`${LOCAL_EVENTS}: released ${released.join(', ')} back to the feed`);
}
