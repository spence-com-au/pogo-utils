/**
 * The rules `scripts/validate-gpx.mts` holds the repository's GPX files to, as functions of the files and the tables
 * they are checked against. Here rather than in the script so the suite can import them — the script's own top level
 * lists the repository and exits the process as soon as it is loaded — and beside `gpx-checks.test.mts`, which holds
 * each rule to a document it turns down.
 */

import { byCodeUnit } from './code-unit.ts';
import { said } from './errors.ts';
import { countryOf, MIN_TRKPTS, PGR_FIELDS, PGR_NS } from './gpx-dialect.ts';
import { elementChildren, entryElements, eventRefs, parseGpx } from './gpx-source.mts';
import type { EventEntries } from './types.js';
import type { Document, Element } from '@xmldom/xmldom';
import { validateXML } from 'xmllint-wasm';

/** One GPX file, as `gpxSources` reads it. */
export type GpxSource = { fileName: string; contents: string };

/** What the files are checked against: the events a `<pgr:event>` may name, and the countries a file may. */
export type Tables = { eventIds: ReadonlySet<string>; countries: Readonly<Record<string, unknown>> };

/** What the pass over the entries found, beside the problems it reports. */
export type EntryPass = {
  problems: string[];
  entryCount: number;

  /**
   * How many routes and waypoints each event has and the countries they are in, by `eventID`. Filled as the entries
   * are walked rather than by a second pass, so what gets written to data/entries-by-event.json cannot describe a file
   * differently from the checks that just validated it.
   */
  eventIndex: Map<string, EventEntries>;
};

/**
 * Every way `sources` falls short of GPX 1.1 against `schema`, which is `resources/gpx.xsd`: not well-formed, or not
 * the shape the schema allows.
 */
export async function schemaProblems(sources: readonly GpxSource[], schema: string): Promise<string[]> {
  const { valid, errors } = await validateXML({ xml: [...sources], schema: [schema] });

  // A malformed file reports the offending source line with no position to hang it on, so the location is printed only
  // when there is one.
  return valid
    ? []
    : errors.map(({ loc, message }) => (loc ? `${loc.fileName}:${loc.lineNumber}: ${message}` : message));
}

/**
 * A `Set` over the shared tuple rather than a second list beside it. `has` takes a `string`, where the tuple's own
 * `includes` would reject one — the field names being literal types is what types `extText` next door.
 */
const PGR_FIELD_NAMES = new Set<string>(PGR_FIELDS);

const VARIANTS = new Set(['short', 'long']);

// Spelled out of PGR_FIELDS rather than beside it, so adding a field cannot leave the message naming the old set.
const PGR_EXPECTED = [...PGR_FIELDS].join(', ').replace(/, (?=[^,]*$)/, ' or ');

/**
 * Every way `sources` falls short of what the viewer reads, which the schema cannot say: the `pgr` extension fields,
 * a country it knows and the file is named for, an event it knows, a name on every entry and points enough on every
 * route.
 */
export function entryProblems(sources: readonly GpxSource[], { eventIds, countries }: Tables): EntryPass {
  const problems: string[] = [];
  const eventIndex = new Map<string, EventEntries>();
  let entryCount = 0;

  // Report against the file, at the element's own line where there is one, matching the schema pass's `file:line:`
  // form.
  const report = (fileName: string, el: Element | undefined, message: string) =>
    problems.push(el?.lineNumber ? `${fileName}:${el.lineNumber}: ${message}` : `${fileName}: ${message}`);

  for (const { fileName, contents } of sources) {
    let doc: Document;

    try {
      doc = parseGpx(contents);
    } catch (error) {
      // Reported even though the schema pass turns down a malformed file too: that pass is another parser, and a file
      // it takes and this one cannot read would otherwise go unchecked.
      problems.push(`${fileName}: ${said(error)}`);
      continue;
    }

    /**
     * Every `<pgr:event>` names an event `data/events.json` or the event feed still has, since a typo or an event
     * renamed out from under it would otherwise sit in the file unnoticed.
     *
     * Read through `eventRefs` rather than the field walk below, because `scripts/prune-events.mts` cuts these elements
     * through the same function — which is what keeps the pruner from leaving behind a reference this check then
     * refuses, failing every Pages deploy until the file is edited by hand. It also reaches a `<pgr:event>` outside a
     * `<trk>` or `<wpt>`, which the walk never visits and the pruner would still cut.
     */
    for (const { element, entry, eventID, temporary } of eventRefs(doc)) {
      if (eventID && !eventIds.has(eventID)) {
        report(
          fileName,
          element,
          `<${element.tagName}> is "${eventID}" — not an eventID in data/events.json or the feed`,
        );
      }

      /**
       * The marker read the way `eventRefs` reads it, so anything but `temporary="true"` keeps the entry for good —
       * which a misspelt attribute would do without a word, the reference going and the waypoint staying on the map.
       * One outside an entry's `<extensions>` has no entry for the pruner to remove.
       */
      for (const { name, value } of Array.from(element.attributes)) {
        if (name.startsWith('xmlns')) {
          continue;
        }

        if (name !== 'temporary' || value !== 'true') {
          report(fileName, element, `<${element.tagName}> has ${name}="${value}" — expected only temporary="true"`);
        }
      }

      if (temporary && !entry) {
        report(fileName, element, `<${element.tagName}> is temporary outside the <extensions> of a <trk> or <wpt>`);
      }
    }

    /**
     * A `<trk>` and a `<wpt>` are the two things the viewer turns into entries, and each must name its country. An
     * emptied `<trk>` is no entry, so its `pgr` fields are not required and nothing is checked for it here.
     */
    const entries = entryElements(doc);

    /**
     * A `<trk>` that kept a single point is a route there is no line to draw between, and `gpxEntries` throws on it,
     * which rejects the whole file — so one such route takes every route beside it off the map. The schema cannot say
     * so — `trkpt` is `minOccurs="0"` — so without this the file passed every check, went into both generated indexes
     * and broke the Map page when someone opened it.
     */
    for (const trk of entries.filter((entry) => entry.localName === 'trk')) {
      const points = trk.getElementsByTagName('trkpt').length;

      if (points < MIN_TRKPTS) {
        report(fileName, trk, `<trk> has ${points} <trkpt> — expected at least ${MIN_TRKPTS}`);
      }
    }

    /**
     * A file with neither is the other half of that gap: `gpxEntries` throws rather than drawing an empty map, and the
     * file reaches the viewer because `GPX_PATHS` is every `.gpx` in the repository.
     */
    if (entries.length === 0) {
      report(fileName, undefined, 'has no <trk> or <wpt>');
    }

    for (const entry of entries) {
      entryCount++;
      const ext = elementChildren(entry).find((child) => child.localName === 'extensions');
      const counts: Record<string, number> = {};
      let eventId = null;
      let country = null;

      for (const field of ext ? elementChildren(ext) : []) {
        /**
         * A foreign element from another tool is not ours to judge, even one called `event` or `country` — the viewer
         * leaves it be, and so does this. Skipped on namespace rather than on name because `eventRefs` matches on
         * namespace: a lookalike read here would put an event it never checked into data/entries-by-event.json.
         */
        if (field.namespaceURI !== PGR_NS) {
          continue;
        }

        // xmldom types `localName` as nullable on every node rather than narrowing it on `Element`. `''` stands in
        // because it is in no branch below, exactly as `null` would be.
        const name = field.localName ?? '';

        // A `pgr`-namespace element the viewer has no field for is a misspelling.
        if (!PGR_FIELD_NAMES.has(name)) {
          report(fileName, field, `<${field.tagName}> is not a pgr field — expected ${PGR_EXPECTED}`);
          continue;
        }

        counts[name] = (counts[name] || 0) + 1;
        const text = field.textContent?.trim() ?? '';

        if (name === 'event' && text) {
          eventId = text;
        } else if (name === 'country' && text) {
          country = text;
        }

        if (!text) {
          report(fileName, field, `<${field.tagName}> is empty`);
        } else if (name === 'variant' && !VARIANTS.has(text)) {
          report(fileName, field, `<${field.tagName}> is "${text}" — expected short or long`);
        } else if (name === 'country' && !Object.hasOwn(countries, text)) {
          // The viewer groups by continent and flags each favourite from `src/countries.ts`, so a country missing from
          // it has no continent and no flag and the PGSharp backup build throws rather than importing it.
          report(fileName, field, `<${field.tagName}> is "${text}" — not a country in COUNTRIES (src/countries.ts)`);
        } else if (name === 'country' && text !== countryOf(fileName)) {
          report(
            fileName,
            field,
            `<${field.tagName}> is "${text}" — expected "${countryOf(fileName)}", which the file is named for`,
          );
        }
      }

      // Each field is one value rather than a list: a second `<pgr:country>` is a silent contradiction, the viewer
      // keeping only the first.
      for (const name of PGR_FIELDS) {
        const seen = counts[name] ?? 0;

        if (seen > 1) {
          report(fileName, ext, `<${entry.localName}> has ${seen} <pgr:${name}> fields — expected one`);
        }
      }

      if (!counts.country) {
        report(fileName, entry, `<${entry.localName}> has no <pgr:country>`);
      }

      /**
       * The other thing the viewer refuses an entry for, valid GPX 1.1 and so invisible to the schema pass: `placeName`
       * wants a direct-child `<name>` with text in it. The refusal is not a skip — it throws, which rejects the whole
       * file, so one nameless waypoint takes every route beside it off the map.
       */
      if (!elementChildren(entry).some((child) => child.localName === 'name' && child.textContent?.trim())) {
        report(fileName, entry, `<${entry.localName}> has no <name>`);
      }

      // Split by element the way the viewer does: the events page counts routes and waypoints separately, so an index
      // that merged them could not label a card.
      if (eventId) {
        const tally = eventIndex.get(eventId) || { routes: 0, waypoints: 0, countries: [] };
        tally[entry.localName === 'trk' ? 'routes' : 'waypoints'] += 1;

        if (country !== null && !tally.countries.includes(country)) {
          tally.countries.push(country);
        }

        eventIndex.set(eventId, tally);
      }
    }
  }

  return { problems, entryCount, eventIndex };
}

/**
 * `eventIndex` as data/entries-by-event.json holds it. Keys are sorted so that two runs over the same repository
 * produce the same bytes.
 */
export function entriesByEvent(eventIndex: ReadonlyMap<string, EventEntries>): string {
  const sorted = [...eventIndex].sort(([a], [b]) => byCodeUnit(a, b));

  return `${JSON.stringify(Object.fromEntries(sorted), null, 2)}\n`;
}
