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
 * old ID is rewritten to name the new one.
 *
 * It stamps `data/events.json` too, whose entries are written by hand and land without one. That is the vend's job
 * rather than the author's for the reason `stamp` gives, and why the Vend workflow runs on a push to that file.
 *
 * And it adopts into `data/events.json` any feed event a GPX entry still names when the feed drops it, for the reason
 * `adopted` gives.
 */

import {
  datesOf,
  LOCAL_EVENTS,
  renames,
  stamp,
  stampsOf,
  UPSTREAM_URL,
  vendable,
  VENDED_EVENTS,
  withRenames,
  type StampedEvent,
} from '../src/event-feed.ts';
import { httpStatus } from '../src/core/fetch-ok.mts';
import { eventRefs, gpxSources, parseGpx, renameRefs } from '../src/gpx-source.mts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import prettier from 'prettier';

const readEvents = (path: string): StampedEvent[] => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : []);

/**
 * `list` written through Prettier, because `prettier --check .` reads both files like any other, `data/` being no
 * part of `.prettierignore`. Formatted here rather than left to a formatter run so that the workflow commits what it
 * generated, and from the indented form so each entry keeps a line per field, as Prettier keeps an object it finds
 * already broken: what it changes is a short `renamedFrom`, which it puts on one line.
 */
async function writeEvents(path: string, list: readonly StampedEvent[]) {
  const options = await prettier.resolveConfig(path);

  writeFileSync(path, await prettier.format(JSON.stringify(list, null, 2), { ...options, filepath: path }));
}

const previous = readEvents(VENDED_EVENTS);
const local = readEvents(LOCAL_EVENTS);

// Read before anything is written, since a GPX file that will not parse throws. Thrown after the event feed copy was
// rewritten, it would lose the only list adoption can take a dropped event from, and no later run could adopt it.
const sources = gpxSources().map((source) => ({ ...source, refs: eventRefs(parseGpx(source.contents)) }));
const referenced = new Set(sources.flatMap(({ refs }) => refs.map((ref) => ref.eventID)));

const now = new Date();

const res = await fetch(UPSTREAM_URL);

if (!res.ok) {
  throw new Error(`${UPSTREAM_URL}: ${httpStatus(res)}`);
}

// The previous copy's stamp wins, with a local entry's standing in for an ID that upstream has only now picked up: the
// event was on the page already, so arriving in the feed does not make it new. A later entry in the `Map` wins, hence
// the previous copy is spread last. Its `start` and `end` are carried into `vendable` for the same reason: upstream
// blanks both once the event is over, where the previous copy held the dates it ran. An adopted entry's are carried
// too, since the previous copy lacks it by definition: a feed that lists it again already blanked would otherwise
// release it dateless, which `ended` never reads as over, so the prune would never take it or the references to it.
// A rename's stamp is spread first, so one its new ID already carries wins.
const feed = vendable(await res.json(), new Map([...datesOf(local.filter((ev) => ev.adopted)), ...datesOf(previous)]));
const renamed = renames(previous, feed);
const events = stamp(
  withRenames(feed, previous, renamed),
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

await writeEvents(VENDED_EVENTS, events);
console.log(`${VENDED_EVENTS}: ${events.length} events`);

for (const [to, old] of renamed) {
  console.log(`${VENDED_EVENTS}: ${old.eventID} renamed ${to}`);
}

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
 * Marked `adopted` so that it is released, removed again, once the feed lists it anew: left in place it would override
 * the feed's entry for the rest of the event's life, hiding any reschedule or rename upstream makes.
 */
const vendedNow = new Map(events.map((event) => [event.eventID, event]));
const released = local.filter((ev) => ev.adopted && vendedNow.has(ev.eventID)).map((ev) => ev.eventID);
const kept = local.filter((ev) => !released.includes(ev.eventID));
const localIds = new Set(kept.map(({ eventID }) => eventID));
const adopted = previous
  .filter(
    ({ eventID }) =>
      referenced.has(eventID) && !renamedTo.has(eventID) && !localIds.has(eventID) && !vendedNow.has(eventID),
  )
  .map((ev): StampedEvent => ({ ...ev, adopted: true }));

// An override takes the stamp of the feed entry it replaces, for the same reason. Written only when something was
// unstamped, adopted or released, so a run that does none of them leaves a hand-kept file exactly as it was.
const unstamped = kept.filter((ev) => !ev.added).map((ev) => ev.eventID);

if (unstamped.length > 0 || adopted.length > 0 || released.length > 0) {
  await writeEvents(LOCAL_EVENTS, [...stamp(kept, stampsOf(events), now), ...adopted]);
}

if (unstamped.length > 0) {
  console.log(`${LOCAL_EVENTS}: stamped ${unstamped.join(', ')}`);
}

if (adopted.length > 0) {
  console.log(`${LOCAL_EVENTS}: adopted ${adopted.map(({ eventID }) => eventID).join(', ')} from the previous feed`);
}

if (released.length > 0) {
  console.log(`${LOCAL_EVENTS}: released ${released.join(', ')} back to the feed`);
}
