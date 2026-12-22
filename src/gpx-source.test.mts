/**
 * What a `<pgr:event>` reference is, and what cutting one does to the file around it — the two halves of one
 * agreement, since a form the validator reads and the pruner does not is an event pruned here and refused there,
 * failing every Pages deploy until the file is edited by hand.
 *
 * The forms below are the ones a line-matching reader gets wrong and a parser does not: inline among siblings,
 * whitespace around the ID, CRLF endings, a prefix other than `pgr`. None is in `data/` today, which is why they are
 * written out rather than read from it — a corpus test can only pin the shape the corpus happens to be in.
 *
 * The cases that refuse matter more than the ones that cut. A span that over-runs deletes whatever followed, the file
 * can still parse afterwards, and the Prune workflow commits that to `master` unwatched — so every shape this cannot
 * read for certain is pinned here as a throw.
 */

import { cutElements, eventRefs, gpxSources, parseGpx, renameRefs } from './gpx-source.mts';
import { expect, test } from 'vitest';

/**
 * A document around `body`, with both namespaces on the root. The `\n` before `xmlns:pgr` is how every file in `data/`
 * is written and is load-bearing for the corpus case below: `XMLSerializer` collapses it, so a reader that wrote back
 * through one would reformat the root of every file it touched.
 */
const gpx = (body: string) =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx xmlns="http://www.topografix.com/GPX/1/1"',
    '     xmlns:pgr="https://spence.com.au/pogo-utils/gpx/1" version="1.1" creator="test">',
    body,
    '</gpx>',
    '',
  ].join('\n');

/** The IDs `eventRefs` reads out of `contents`, which is what the two callers compare against `data/events.json`. */
const idsIn = (contents: string) => eventRefs(parseGpx(contents)).map(({ eventID }) => eventID);

/** `contents` with every reference cut, which is what the pruner does to a file whose events have all ended. */
const cutAll = (contents: string) =>
  cutElements(
    contents,
    eventRefs(parseGpx(contents)).map(({ element }) => element),
  );

/** `contents` with every reference to `from` pointed at `to`, which is what the vend does to a renamed event's. */
const renameAll = (contents: string, from: string, to: string) =>
  renameRefs(
    contents,
    eventRefs(parseGpx(contents)).flatMap(({ element, eventID }) => (eventID === from ? [{ element, to }] : [])),
  );

test('renaming rewrites only the ID, keeping its padding and every other reference', () => {
  const before = gpx(
    ['  <wpt><pgr:event>\n    old-2026\n  </pgr:event></wpt>', '  <wpt><pgr:event>other-2026</pgr:event></wpt>'].join(
      '\n',
    ),
  );

  expect(renameAll(before, 'old-2026', 'new-2026')).toBe(before.replace('old-2026', 'new-2026'));
});

test('a reference spelled with an entity is refused rather than half renamed', () => {
  expect(() => renameAll(gpx('  <wpt><pgr:event>old&#45;2026</pgr:event></wpt>'), 'old-2026', 'new')).toThrow(
    /refusing to rename/,
  );
});

test('a reference is read by namespace and local name, not by the prefix a file happens to bind', () => {
  // The prefix is the file's own affair — `PGR_NS` is what identifies the field — so a file using `x:` carries the same
  // reference. A reader matching the literal `<pgr:event>` finds nothing here and prunes nothing out of it.
  const bound = gpx(
    '  <metadata><x:event xmlns:x="https://spence.com.au/pogo-utils/gpx/1">a-2026</x:event></metadata>',
  );

  expect(idsIn(bound)).toEqual(['a-2026']);
});

test('the ID is trimmed, so a reference written across lines names the same event', () => {
  // `data/events.json` holds the ID with no padding, so an untrimmed reading would compare `'\n      a-2026\n    '`
  // against `'a-2026'` and conclude the event was never referenced.
  expect(idsIn(gpx('  <metadata><pgr:event>\n      a-2026\n    </pgr:event></metadata>'))).toEqual(['a-2026']);
});

test('a reference outside a <trk> or <wpt> is still a reference', () => {
  // The validator's entry walk never visits `<metadata>`, but the pruner cuts whatever `eventRefs` returns. Reading the
  // whole document is what keeps the broader of the two from being the one that writes.
  expect(idsIn(gpx('  <metadata><pgr:event>a-2026</pgr:event></metadata>'))).toEqual(['a-2026']);
});

test('an element on a line of its own takes the line with it, leaving no trailing whitespace', () => {
  // The indentation is part of what is cut. Left behind it joins the following newline into a line of spaces, and
  // nothing formats these files afterwards — `prettier` does not read them.
  const before = gpx('  <wpt>\n    <extensions>\n      <pgr:event>a-2026</pgr:event>\n    </extensions>\n  </wpt>');
  const after = cutAll(before);

  expect(after).toBe(gpx('  <wpt>\n    <extensions>\n    </extensions>\n  </wpt>'));
  expect(after.split('\n').filter((line) => line !== line.trimEnd())).toEqual([]);
});

test('an element sharing its line loses only itself', () => {
  // The case a whole-line cut would get wrong in the expensive direction: taking the line would take the country with
  // it, and a countryless entry is one the viewer throws on rather than draws.
  const before = gpx('  <wpt><pgr:country>Australia</pgr:country><pgr:event>a-2026</pgr:event></wpt>');

  expect(cutAll(before)).toBe(gpx('  <wpt><pgr:country>Australia</pgr:country></wpt>'));
});

test('a CRLF file keeps its endings, and the cut line takes its own carriage return', () => {
  // A line-matching reader anchored on `</pgr:event>\n` never matches here, so the reference survives the prune and the
  // validator then refuses it. Asserted on the exact bytes, because a stray `\r` left mid-file is the other failure.
  const before = gpx('  <wpt>\n    <pgr:event>a-2026</pgr:event>\n  </wpt>').replaceAll('\n', '\r\n');
  const after = cutAll(before);

  expect(after).toBe(gpx('  <wpt>\n  </wpt>').replaceAll('\n', '\r\n'));
  expect(after).not.toContain('\r\r');
});

test('two references in one file are both cut, the earlier not having moved the later', () => {
  // `cutElements` splices by offset, so cutting front to back would leave the second span pointing past where its
  // element now is — which lands the cut inside whatever followed it.
  const before = gpx('  <wpt>\n    <pgr:event>a-2026</pgr:event>\n    <pgr:event>b-2026</pgr:event>\n  </wpt>');

  expect(idsIn(before)).toEqual(['a-2026', 'b-2026']);
  expect(cutAll(before)).toBe(gpx('  <wpt>\n  </wpt>'));
});

test('an end tag written with whitespace is cut, not skipped for the next element’s', () => {
  /*
   * Whitespace before the `>` of an end tag is legal (production 42), and `indexOf('</pgr:event>')` does not match it.
   * It matched the *second* reference's end tag instead, so the first span ran 60 characters past its element, the two
   * spans overlapped, and `<pgr:country>Australia</pgr:country>` came out as `ountry>` — still well-formed XML, so
   * nothing downstream was obliged to notice.
   */
  const country = '<pgr:country>Australia</pgr:country>';
  const before = gpx(`  <wpt><pgr:event>a-2026</pgr:event >\n    <pgr:event>b-2026</pgr:event>${country}</wpt>`);

  expect(idsIn(before)).toEqual(['a-2026', 'b-2026']);
  expect(cutAll(before)).toBe(gpx(`  <wpt>\n    ${country}</wpt>`));
});

test('a comment carrying the literal end tag is refused rather than cut around', () => {
  // The other shape that beat the literal search, and the one there is no right answer for: the element's extent is
  // readable but what the old search matched was inside a comment, so the cut ran past the element and left `-->`
  // behind. Nothing in `data/` writes a comment inside a `<pgr:event>`, and a throw is what says so out loud.
  const before = gpx('  <wpt><pgr:event>a-2026<!-- </pgr:event> --></pgr:event></wpt>');

  expect(() => cutAll(before)).toThrow(/not by its own end tag/);
});

test('a bare carriage return counts as the line terminator XML says it is', () => {
  /*
   * XML ends a line with `\n`, `\r\n` or a lone `\r` alike (production 2.11) and the parser counts all three, where
   * `split('\n')` saw only two: the reported `lineNumber` ran one ahead of the reconstruction and the offset landed
   * somewhere else entirely. That threw rather than mangling, but incidentally — the literal end-tag search happened to
   * find nothing at the wrong offset — and the message named a line the file does not have. `startOfLine` counts the
   * same three now, so the cut simply lands, and the start-tag check is what would refuse if the two ever disagreed.
   */
  const before = gpx('  <wpt>\r    <name>A</name>\n    <pgr:event>a-2026</pgr:event>\n  </wpt>');

  expect(idsIn(before)).toEqual(['a-2026']);
  expect(cutAll(before)).toBe(gpx('  <wpt>\r    <name>A</name>\n  </wpt>'));
});

/** A multi-line `<wpt>` named `name`, its reference to `a-2026` marked `temporary` where `attributes` says so. */
const waypoint = (name: string, attributes = ' temporary="true"') =>
  [
    '  <wpt lat="0" lon="0">',
    `    <name>${name}</name>`,
    '    <extensions>',
    `      <pgr:event${attributes}>a-2026</pgr:event>`,
    '    </extensions>',
    '  </wpt>',
  ].join('\n');

/** `contents` with every entry a temporary reference sits in cut, which is what the pruner does when `a-2026` ends. */
const cutEntries = (contents: string) =>
  cutElements(
    contents,
    eventRefs(parseGpx(contents)).flatMap(({ entry, temporary }) => (temporary && entry ? [entry] : [])),
  );

test('a reference knows the entry it is in, and whether it is temporary', () => {
  const refs = eventRefs(
    parseGpx(
      gpx([waypoint('A'), waypoint('B', ''), '  <metadata><pgr:event>a-2026</pgr:event></metadata>'].join('\n')),
    ),
  );

  expect(refs.map(({ entry, temporary }) => [entry?.localName, temporary])).toEqual([
    ['wpt', true],
    ['wpt', false],
    [undefined, false],
  ]);
});

test('an entry is cut whole, with the blank line that set it apart', () => {
  // Between two neighbours the blank line before it goes, which leaves the one after it parting the two that remain.
  // First or last, the one blank line it has goes, so none is left against `<gpx>` or `</gpx>`.
  const [a, b, c] = [waypoint('A', ''), waypoint('B'), waypoint('C', '')];

  expect(cutEntries(gpx([a, '', b, '', c].join('\n')))).toBe(gpx([a, '', c].join('\n')));
  expect(cutEntries(gpx([b, '', a].join('\n')))).toBe(gpx(a));
  expect(cutEntries(gpx([a, '', b].join('\n')))).toBe(gpx(a));
});

test('neighbouring entries cut together leave no blank line between those left', () => {
  // Cut one at a time, each would claim the blank line between the two and leave the one beyond them stranded.
  const [a, b, c] = [waypoint('A', ''), waypoint('B'), waypoint('C')];

  expect(cutEntries(gpx([a, '', b, '', c].join('\n')))).toBe(gpx(a));
  expect(cutEntries(gpx([b, '', c, '', a].join('\n')))).toBe(gpx(a));
});

test('a CRLF file loses the whole blank line, carriage return and all', () => {
  const crlf = (text: string) => text.replaceAll('\n', '\r\n');
  const [a, b] = [waypoint('A', ''), waypoint('B')];

  expect(cutEntries(crlf(gpx([a, '', b].join('\n'))))).toBe(crlf(gpx(a)));
});

test('an entry holding a comment is refused rather than cut around', () => {
  // Its extent is found by stepping over its children, and a comment is none, so the end tag is not where the walk
  // stops — the same refusal as the comment inside a reference.
  const before = gpx(waypoint('A').replace('<extensions>', '<!-- note --><extensions>'));

  expect(() => cutEntries(before)).toThrow(/not by its own end tag/);
});

test('a position that does not hold a start tag is refused rather than cut at', () => {
  // The guard behind the one above, reached directly: nothing the corpus contains makes the parser and `startOfLine`
  // disagree today, so this hands `cutElements` an element from a *different* document to stand in for that. Without
  // the start-tag check the span would be computed from whatever happened to sit at the offset.
  const before = gpx('  <wpt><pgr:event>a-2026</pgr:event></wpt>');
  const elsewhere = eventRefs(
    parseGpx(gpx('  <wpt>\n    <name>A</name>\n    <pgr:event>a-2026</pgr:event>\n  </wpt>')),
  );

  expect(() =>
    cutElements(
      before,
      elsewhere.map(({ element }) => element),
    ),
  ).toThrow(/where the parser put it/);
});

test('cutting every reference in the corpus removes whole lines and touches nothing else', () => {
  const sources = gpxSources();

  for (const { fileName, contents } of sources) {
    const refs = eventRefs(parseGpx(contents));

    const before = contents.split('\n');
    const after = cutAll(contents).split('\n');

    /*
     * Two readings of the same removal, so neither alone is the test. The count comes from the parser and knows
     * nothing about how a line is written; the filter is a line match over the data and would also pass on a file the
     * serializer had reflowed around the cut. Together they say the output is the input's lines minus exactly the
     * reference lines — the assertion `XMLSerializer` fails, collapsing the root's `xmlns` onto one line in every file.
     *
     * The filter is a claim about how `data/` is written today: every reference there sits on a line of its own. The
     * cases above are what cover the forms it is not.
     */
    expect(after.length, fileName).toBe(before.length - refs.length);
    expect(after, fileName).toEqual(before.filter((line) => !line.includes('<pgr:event')));
  }

  // Only that the corpus was read: the Prune workflow deletes these references as their events end, so a count of them
  // is not something `master` can be held to. The cases above are what pin a cut when none is left in `data/`.
  expect(sources.length).toBeGreaterThan(0);
});

test('cutting every temporary entry in the corpus leaves well-formed files with no stray blank line', () => {
  for (const { fileName, contents } of gpxSources()) {
    const entries = eventRefs(parseGpx(contents)).filter(({ entry, temporary }) => temporary && entry);
    const after = cutEntries(contents);

    expect(eventRefs(parseGpx(after)).length, fileName).toBe(eventRefs(parseGpx(contents)).length - entries.length);

    // Blank lines part neighbouring entries and nothing else, so none is doubled and none is left against the root.
    expect(after, fileName).not.toMatch(/\n[ \t]*\n[ \t]*\n|creator="[^"]*">\n[ \t]*\n|\n[ \t]*\n<\/gpx>/);
  }
});
