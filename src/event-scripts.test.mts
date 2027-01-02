/**
 * `scripts/prune-events.mts`, `scripts/vend-feed.mts` and `scripts/validate-gpx.mts` driven as subprocesses. All keep
 * their orchestration at the top level, so importing one runs it, and the first two commit what they write to `master`
 * unattended — the Prune and Vend workflows — so the order they do things in is the behaviour.
 * `src/event-feed.test.ts`, `src/gpx-source.test.mts` and `src/gpx-checks.test.mts` pin the pieces; this pins how they
 * are put together, which nothing else reaches.
 *
 * Hermetic for the same reason `src/serve.test.mts` is: the paths in `src/event-feed.ts` are relative, so the
 * directory a subprocess runs in decides which `data/` it reads and writes. Each test gets a git repository of its own,
 * `scripts/prune-events.mts` listing the GPX files through `git ls-files`. The vend's one network call is replaced by a
 * preloaded `fetch` that answers with the test's feed, so nothing here leaves the machine.
 *
 * A run that fails for an unrelated reason leaves every file as it found it, which is also what an all-or-nothing run
 * that did refuse looks like. The failing cases therefore match the message they expect, not just the exit code.
 */

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import prettier from 'prettier';
import { afterEach, expect, test } from 'vitest';

import type { StampedEvent } from './event-feed.ts';
import { calendarEvents } from './ics.mts';

const PRUNE = fileURLToPath(new URL('../scripts/prune-events.mts', import.meta.url));
const VEND = fileURLToPath(new URL('../scripts/vend-feed.mts', import.meta.url));
const VENDED = 'data/events-feed.json';
const LOCAL = 'data/events.json';
const VALIDATE = fileURLToPath(new URL('../scripts/validate-gpx.mts', import.meta.url));

const SCHEMA = readFileSync(new URL('../resources/gpx.xsd', import.meta.url), 'utf8');

const ANSWER = 'globalThis.fetch = async () => new Response(process.env.UPSTREAM)';

/** Preloaded into the vend to answer its one `fetch` with the `UPSTREAM` environment variable. */
const FETCH_STUB = `data:text/javascript,${encodeURIComponent(ANSWER)}`;

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

/** A git repository holding `files`, every one of them tracked, which is what `git ls-files` lists. */
function repository(files: Record<string, string>) {
  const directory = mkdtempSync(join(tmpdir(), 'pogo-events-'));
  directories.push(directory);

  execFileSync('git', ['init', '--quiet'], { cwd: directory });

  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(directory, dirname(path)), { recursive: true });
    writeFileSync(join(directory, path), contents);
  }

  execFileSync('git', ['add', '--', ...Object.keys(files)], { cwd: directory });

  return directory;
}

/** The script's exit code and output. A non-zero exit is an answer here rather than a failure. */
async function run(cwd: string, args: string[], upstream = '') {
  const env = { ...process.env, UPSTREAM: upstream };

  return promisify(execFile)(process.execPath, args, { cwd, env }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );
}

const read = (directory: string, path: string) => readFileSync(join(directory, path), 'utf8');

const events = (directory: string, path: string): StampedEvent[] => JSON.parse(read(directory, path));

/** The way the scripts write a list, which is also the way `prettier` would. */
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const event = (eventID: string, over: Partial<StampedEvent> = {}): StampedEvent => ({
  eventID,
  name: eventID,
  eventType: 'regional-event',
  heading: 'Regional Event',
  link: 'https://example.com/',
  image: 'https://example.com/image.jpg',
  start: '2020-01-01T00:00:00.000Z',
  end: '2999-01-01T00:00:00.000Z',
  ...over,
});

/** Over by every clock, so `prunable` says so unless the vended list carries it. */
const ended = (eventID: string) => event(eventID, { end: '2020-01-02T00:00:00.000Z' });

/** A GPX file around `body`, with the namespace on the root as the files in `data/` bind it. */
const gpx = (body: string) =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx xmlns="http://www.topografix.com/GPX/1/1"',
    '     xmlns:pgr="https://spence.com.au/pogo-utils/gpx/1" version="1.1" creator="test">',
    body,
    '</gpx>',
    '',
  ].join('\n');

/** A waypoint naming each of `ids`, each reference on a line of its own. */
const waypoint = (...ids: string[]) =>
  gpx(
    [
      '  <wpt lat="0" lon="0">',
      '    <extensions>',
      ...ids.map((id) => `      <pgr:event>${id}</pgr:event>`),
      '    </extensions>',
      '  </wpt>',
    ].join('\n'),
  );

test('prune drops an ended event from the list and every reference to it from the GPX', async () => {
  const directory = repository({
    'data/events.json': json([ended('over-2020'), event('live-2999')]),
    'data/events-feed.json': json([]),
    'data/one.gpx': waypoint('over-2020', 'live-2999'),
    'data/two.gpx': waypoint('live-2999'),
  });

  const { code, stdout } = await run(directory, [PRUNE]);

  expect(code).toBe(0);
  expect(stdout).toContain('removed over-2020');
  expect(read(directory, 'data/events.json')).toBe(json([event('live-2999')]));
  expect(read(directory, 'data/one.gpx')).toBe(waypoint('live-2999'));
  expect(read(directory, 'data/two.gpx')).toBe(waypoint('live-2999'));
});

test('prune cuts a reference on the line a byte order mark opens, which moves no column it is cut by', async () => {
  const oneLine = (reference: string) => gpx(`<wpt lat="0" lon="0"><extensions>${reference}</extensions></wpt>`);
  const flat = (contents: string) => contents.replaceAll(/\n */g, ' ');
  const directory = repository({
    'data/events.json': json([ended('over-2020'), event('live-2999')]),
    'data/events-feed.json': json([]),
    'data/one.gpx': `\uFEFF${flat(oneLine('<pgr:event>over-2020</pgr:event>'))}`,
  });

  const { code } = await run(directory, [PRUNE]);

  expect(code).toBe(0);
  expect(read(directory, 'data/one.gpx')).toBe(flat(oneLine('')));
});

test('prune writes what it keeps as Prettier would, a renamed entry’s earlier IDs and all', async () => {
  // An adopted entry is the previous feed's copy whole, so it can carry `renamedFrom`, and the prune rewrites the
  // whole file whenever anything in it ends.
  const kept = event('revealed', { renamedFrom: ['placeholder'], adopted: true });
  const directory = repository({
    'data/events.json': json([ended('over-2020'), kept]),
    'data/events-feed.json': json([]),
  });

  const { code } = await run(directory, [PRUNE]);
  const options = await prettier.resolveConfig(LOCAL);

  expect(code).toBe(0);
  expect(events(directory, LOCAL)).toEqual([kept]);
  expect(await prettier.check(read(directory, LOCAL), { ...options, filepath: LOCAL })).toBe(true);
});

/** A named waypoint whose one reference is to `id`, marked `temporary="true"`. */
const temporary = (name: string, id: string) =>
  [
    '  <wpt lat="0" lon="0">',
    `    <name>${name}</name>`,
    '    <extensions>',
    `      <pgr:event temporary="true">${id}</pgr:event>`,
    '    </extensions>',
    '  </wpt>',
  ].join('\n');

test('prune drops a temporary entry whole, and deletes a file it leaves with none', async () => {
  const live = temporary('Stays', 'live-2999');
  const directory = repository({
    'data/events.json': json([ended('over-2020'), event('live-2999')]),
    'data/events-feed.json': json([]),
    'data/one.gpx': gpx([temporary('Goes', 'over-2020'), '', live].join('\n')),
    'data/two.gpx': gpx(temporary('Goes too', 'over-2020')),
  });
  const git = (...args: string[]) => execFileSync('git', args, { cwd: directory, encoding: 'utf8' });

  // Committed, as the workflow's checkout is, so a deletion is something the index can differ from.
  git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '--message', 'fixture');

  const { code, stdout } = await run(directory, [PRUNE]);

  expect(code).toBe(0);
  expect(stdout).toContain('data/two.gpx: deleted');
  expect(read(directory, 'data/one.gpx')).toBe(gpx(live));
  expect(existsSync(join(directory, 'data/two.gpx'))).toBe(false);

  // Gone from the index too, which is what `gpxSources` lists: the workflow's `pnpm lint:xml` runs before the commit,
  // and a file deleted only from the tree is one it lists and then fails to read.
  expect(git('ls-files', '*.gpx')).toBe('data/one.gpx\n');

  // The Prune workflow commits through this pathspec, so the deletion has to be one it stages.
  git('add', '--', 'data/events.json', '*.gpx');

  expect(git('diff', '--cached', '--name-status')).toContain('D\tdata/two.gpx');
});

test('prune writes nothing when the only ended event is one the vended list also carries', async () => {
  // Removing it would uncover upstream's copy, which is what `prunable` exists to refuse; here it is the script's
  // early exit that has to leave the GPX files alone as well.
  const files = {
    'data/events.json': json([event('live-2999'), ended('override-2020')]),
    'data/events-feed.json': json([ended('override-2020')]),
    'data/one.gpx': waypoint('override-2020', 'live-2999'),
  };
  const directory = repository(files);

  const { code, stdout } = await run(directory, [PRUNE]);

  expect(code).toBe(0);
  expect(stdout).toContain('nothing has ended');

  for (const [path, contents] of Object.entries(files)) {
    expect(read(directory, path), path).toBe(contents);
  }
});

test.each([
  // xmldom hands a fatal error to a handler and returns a document regardless, which `parseGpx` turns into a throw.
  ['a file that is not well-formed', '<gpx><wpt></gpx>', /Opening and ending tag mismatch/],

  // Well-formed, and the one shape `cutElements` refuses for want of an extent it can read.
  [
    'a reference it cannot cut',
    gpx('  <wpt><pgr:event>over-2020<!-- </pgr:event> --></pgr:event></wpt>'),
    /not by its own end tag/,
  ],
])('prune writes nothing at all when it cannot edit %s', async (_, broken, message) => {
  /*
   * `data/a.gpx` sorts first and is editable, so a run that wrote each file as it went would have rewritten it by the
   * time `data/b.gpx` threw, and one that wrote `data/events.json` ahead of the edits would have lost the entry whose
   * references `validate-gpx.mts` then refuses. Either leaves a tree the build rejects.
   */
  const files = {
    'data/events.json': json([ended('over-2020'), event('live-2999')]),
    'data/events-feed.json': json([]),
    'data/a.gpx': waypoint('over-2020', 'live-2999'),
    'data/b.gpx': broken,
  };
  const directory = repository(files);

  const { code, stderr } = await run(directory, [PRUNE]);

  expect(code).not.toBe(0);
  expect(stderr).toMatch(message);

  for (const [path, contents] of Object.entries(files)) {
    expect(read(directory, path), path).toBe(contents);
  }
});

test('prune writes nothing at all when `git rm` refuses a file it would delete', async () => {
  // `data/a.gpx` would be edited and `data/b.gpx` and `data/c.gpx` deleted, which `git rm` refuses for `data/c.gpx`
  // once the tree's copy has changes of its own, as a hand run's might.
  const files = {
    'data/events.json': json([ended('over-2020'), event('live-2999')]),
    'data/events-feed.json': json([]),
    'data/a.gpx': waypoint('over-2020', 'live-2999'),
    'data/b.gpx': gpx(temporary('Goes', 'over-2020')),
    'data/c.gpx': gpx(temporary('Goes too', 'over-2020')),
  };
  const directory = repository(files);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: directory, encoding: 'utf8' });

  git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '--message', 'fixture');

  const edited = { ...files, 'data/c.gpx': `${files['data/c.gpx']}<!-- edited -->\n` };

  writeFileSync(join(directory, 'data/c.gpx'), edited['data/c.gpx']);

  const { code, stderr } = await run(directory, [PRUNE]);

  expect(code).not.toBe(0);
  expect(stderr).toMatch(/local modifications/);
  expect(git('ls-files', '*.gpx')).toBe('data/a.gpx\ndata/b.gpx\ndata/c.gpx\n');

  for (const [path, contents] of Object.entries(edited)) {
    expect(read(directory, path), path).toBe(contents);
  }
});

/** The vend run in `files`, answering its `fetch` with `upstream`, and the window the clock was read within. */
async function vend(files: Record<string, string>, upstream: StampedEvent[]) {
  const directory = repository(files);
  const from = Date.now();
  const { code, stdout, stderr } = await run(directory, ['--import', FETCH_STUB, VEND], JSON.stringify(upstream));
  const to = Date.now();

  expect(stderr).toBe('');
  expect(code).toBe(0);

  return {
    directory,
    stdout,

    /** Whether `added` is an instant the run itself stamped, as against one carried in from a file. */
    isNow(added: string | undefined) {
      const at = Date.parse(added ?? '');

      return at >= from && at <= to;
    },
  };
}

test('vend keeps the previous copy’s stamp over a local entry’s, which stands in for a missing one', async () => {
  // `held` is in all three, with two different stamps: the previous copy's wins, being the instant the page first saw
  // it. `promoted` is new to the feed but already on the page through `data/events.json`, so its local stamp stands in
  // for the clock. `fresh` is the only one the run itself stamps.
  const { directory, isNow } = await vend(
    {
      'data/events-feed.json': json([event('held', { added: '2026-01-01T00:00:00.000Z' })]),
      'data/events.json': json([
        event('held', { added: '2026-02-02T00:00:00.000Z' }),
        event('promoted', { added: '2026-03-03T00:00:00.000Z' }),
      ]),
    },
    [event('fresh'), event('held'), event('promoted')],
  );

  const vended = events(directory, 'data/events-feed.json');

  expect(vended.map(({ eventID }) => eventID)).toEqual(['fresh', 'held', 'promoted']);
  expect(vended.map(({ added }) => added)).toEqual([
    expect.stringMatching(/Z$/),
    '2026-01-01T00:00:00.000Z',
    '2026-03-03T00:00:00.000Z',
  ]);
  expect(isNow(vended[0]?.added)).toBe(true);
});

test('vend carries a renamed event’s stamp and points its references at the new ID, adopting nothing', async () => {
  // As `max-battle-day-january-2027` became `gigantamax-toxtricity-max-battle-day-2027` in `8b33d158`: dropped and
  // listed in one scrape, with the same type and dates. A waypoint naming the placeholder would otherwise have it
  // adopted, and the page draw it beside the event that replaced it.
  const { directory, stdout } = await vend(
    {
      'data/events-feed.json': json([event('placeholder', { added: '2026-01-01T00:00:00.000Z' })]),
      'data/one.gpx': waypoint('placeholder'),
    },
    [event('revealed')],
  );

  expect(events(directory, 'data/events-feed.json')).toEqual([
    { ...event('revealed'), renamedFrom: ['placeholder'], added: '2026-01-01T00:00:00.000Z' },
  ]);
  expect(read(directory, 'data/one.gpx')).toBe(waypoint('revealed'));
  expect(existsSync(join(directory, 'data/events.json'))).toBe(false);

  // Under this repository's own Prettier config, which `pnpm lint` holds the committed copy to: `JSON.stringify` puts
  // each item of `renamedFrom` on a line of its own, where Prettier wants a short list on one.
  const options = await prettier.resolveConfig(VENDED);

  expect(await prettier.check(read(directory, VENDED), { ...options, filepath: VENDED })).toBe(true);
  expect(stdout).toContain(
    'data/events-feed.json: changed, 1 events\n' +
      '  changed event: revealed (revealed), eventID placeholder → revealed, name placeholder → revealed, ' +
      'renamedFrom +placeholder\n',
  );
  expect(stdout).toContain('data/one.gpx: pointed 1 reference(s) at a renamed event');
});

test('vend moves our override of a renamed event to its new ID, so that it goes on overriding it', async () => {
  // Ours changes the name and end and copies the rest, so those two stay and the link it copied follows the reveal.
  // `ours-only` has the placeholder's type and dates but overrides nothing, so it is left alone.
  const placeholder = event('placeholder', { added: '2026-01-01T00:00:00.000Z' });
  const oursOnly = event('ours-only', { added: '2026-02-02T00:00:00.000Z' });
  const last = event('last', { start: '2027-01-01T00:00:00.000Z', added: '2026-03-03T00:00:00.000Z' });
  const revealed = event('revealed', { link: 'https://example.com/revealed' });
  const changes = { name: 'A name of ours', end: '2998-01-01T00:00:00.000Z' };
  const { directory, stdout } = await vend(
    {
      'data/events-feed.json': json([placeholder]),
      'data/events.json': json([oursOnly, { ...placeholder, ...changes }, last]),
      'data/one.gpx': waypoint('placeholder', 'ours-only'),
    },
    [revealed],
  );

  const options = await prettier.resolveConfig(LOCAL);
  const moved = { ...revealed, ...changes, added: '2026-01-01T00:00:00.000Z', renamedFrom: ['placeholder'] };

  expect(read(directory, LOCAL)).toBe(
    await prettier.format(json([oursOnly, moved, last]), { ...options, filepath: LOCAL }),
  );
  expect(read(directory, 'data/one.gpx')).toBe(waypoint('revealed', 'ours-only'));
  expect(stdout).toContain('data/events.json: moved the override of placeholder to revealed');

  // As the page and the calendar merge the two lists: the event once, with our end.
  expect(calendarEvents(events(directory, VENDED), events(directory, LOCAL)).map(({ eventID }) => eventID)).toEqual([
    'ours-only',
    'revealed',
    'last',
  ]);
});

test('vend moves an override merged after its event was renamed as it was written', async () => {
  // Named by the first of two earlier IDs, as one drafted before either rename is. What the feed held under it is gone.
  const renamedFrom = ['placeholder', 'second-placeholder'];
  const revealed = event('revealed', { name: 'As announced', renamedFrom, added: '2026-01-01T00:00:00.000Z' });
  const ours = event('placeholder', { name: 'A name of ours', end: '2998-01-01T00:00:00.000Z' });
  const { directory, stdout } = await vend(
    { 'data/events-feed.json': json([revealed]), 'data/events.json': json([ours]) },
    [event('revealed', { name: 'As announced' })],
  );
  const moved = { ...ours, eventID: 'revealed', renamedFrom, added: '2026-01-01T00:00:00.000Z' };

  expect(events(directory, LOCAL)).toEqual([moved]);
  expect(calendarEvents(events(directory, VENDED), events(directory, LOCAL))).toHaveLength(1);
  expect(stdout).toContain(
    'data/events.json: moved the override of placeholder to revealed as it was written, so check its name and link',
  );
});

test('vend leaves an override of an earlier ID that the feed lists again, as after a wrong pairing', async () => {
  const revealed = event('revealed', { renamedFrom: ['placeholder'], added: '2026-01-01T00:00:00.000Z' });
  const local = json([event('placeholder', { name: 'A name of ours', added: '2026-02-02T00:00:00.000Z' })]);
  const { directory, stdout } = await vend({ 'data/events-feed.json': json([revealed]), 'data/events.json': local }, [
    event('placeholder'),
    event('revealed'),
  ]);

  expect(read(directory, LOCAL)).toBe(local);
  expect(stdout).not.toContain('override');
});

test('vend leaves our override of a renamed event where we have an entry for its new ID, and says so', async () => {
  // Two entries of one ID are what `validate-gpx.mts` refuses, which would hold back this vend and every later one.
  const placeholder = event('placeholder', { added: '2026-01-01T00:00:00.000Z' });
  const local = json([placeholder, event('revealed', { added: '2026-02-02T00:00:00.000Z' })]);
  const { directory, stdout } = await vend(
    { 'data/events-feed.json': json([placeholder]), 'data/events.json': local },
    [event('revealed')],
  );

  expect(read(directory, LOCAL)).toBe(local);
  expect(stdout).toContain('data/events.json: placeholder overrides nothing now, revealed having its own entry');
});

test('vend keeps a renamed event’s earlier IDs on every later run', async () => {
  const revealed = event('revealed', { renamedFrom: ['placeholder'], added: '2026-01-01T00:00:00.000Z' });
  const { directory } = await vend({ 'data/events-feed.json': json([revealed]) }, [event('revealed')]);

  expect(events(directory, 'data/events-feed.json')).toEqual([revealed]);
});

test('vend says which events the feed added, dropped and changed', async () => {
  const stamped = (ev: StampedEvent) => ({ ...ev, added: '2026-01-01T00:00:00.000Z' });
  const before = [event('dropped', { name: 'Dropped Raid Hour' }), event('held'), event('moved')].map(stamped);
  const { stdout } = await vend({ 'data/events-feed.json': json(before) }, [
    event('held'),
    event('listed', { name: 'Listed Hatch Day', eventType: 'event' }),
    event('moved', { start: '2020-01-02T00:00:00.000Z' }),
  ]);

  expect(stdout).toBe(
    `${[
      'data/events-feed.json: changed, 3 events',
      '  added event: Listed Hatch Day (listed)',
      '  removed event: Dropped Raid Hour (dropped)',
      '  changed event: moved (moved), start 2020-01-01T00:00:00.000Z → 2020-01-02T00:00:00.000Z',
    ].join('\n')}\n`,
  );
});

test('vend says so of a feed that has not moved', async () => {
  const held = event('held', { added: '2026-01-01T00:00:00.000Z' });
  const { stdout } = await vend({ 'data/events-feed.json': json([held]) }, [event('held')]);

  expect(stdout).toBe('data/events-feed.json: unchanged, 1 events\n');
});

test('vend leaves a stamped data/events.json exactly as it was', async () => {
  // Not even reformatted: `data/events.json` is written by hand, and a run that stamps nothing has no business
  // producing a diff in it. The compact, unterminated form is what would show a rewrite.
  const local = JSON.stringify([event('held', { added: '2026-02-02T00:00:00.000Z' })]);
  const { directory, stdout } = await vend({ 'data/events.json': local }, [event('held')]);

  expect(read(directory, 'data/events.json')).toBe(local);
  expect(stdout).not.toContain('stamped');
});

test('vend stamps a data/events.json entry with the feed’s stamp for its ID, else with its own run', async () => {
  const { directory, stdout, isNow } = await vend(
    {
      'data/events-feed.json': json([event('known', { added: '2026-01-01T00:00:00.000Z' })]),
      'data/events.json': json([event('known'), event('new-to-feed'), event('local-only')]),
    },
    [event('known'), event('new-to-feed')],
  );

  const vended = events(directory, 'data/events-feed.json');
  const local = events(directory, 'data/events.json');

  // An override carries the stamp of the entry it replaces, so the two copies of one event can never disagree.
  expect(local[0]?.added).toBe('2026-01-01T00:00:00.000Z');
  expect(local[1]?.added).toBe(vended.find(({ eventID }) => eventID === 'new-to-feed')?.added);
  expect(isNow(local[1]?.added)).toBe(true);
  expect(isNow(local[2]?.added)).toBe(true);

  expect(read(directory, 'data/events.json')).toBe(json(local));
  expect(stdout).toContain('stamped known, new-to-feed, local-only');
});

test('vend adopts a GPX entry’s feed event, dates and all, once the feed drops it', async () => {
  // `dropped` is gone from the feed, so it is taken as the previous copy had it. `unnamed` has no waypoint, `kept`
  // keeps its dates and `local` is already in `data/events.json`, so none of those needs adopting.
  const dropped = event('dropped', { added: '2026-01-01T00:00:00.000Z' });
  const local = event('local', { added: '2026-02-02T00:00:00.000Z' });
  const { directory, stdout } = await vend(
    {
      'data/events-feed.json': json([dropped, event('kept'), event('unnamed')]),
      'data/events.json': json([local]),
      'data/one.gpx': waypoint('dropped', 'kept', 'local'),
    },
    [event('kept')],
  );

  expect(read(directory, 'data/events.json')).toBe(json([local, { ...dropped, adopted: true }]));
  expect(stdout).toContain('adopted dropped from the previous feed');
});

test('vend releases an adopted event once the feed lists it again, so upstream’s corrections show', async () => {
  // `back` was adopted when the feed dropped it and is listed again, rescheduled; `local` is written by hand, so it
  // overrides the feed for good. The feed entry keeps the stamp and the earlier IDs the adopted copy carried.
  const back = event('back', { renamedFrom: ['placeholder'], added: '2026-01-01T00:00:00.000Z', adopted: true });
  const local = event('local', { added: '2026-02-02T00:00:00.000Z' });
  const { directory, stdout } = await vend(
    {
      'data/events-feed.json': json([]),
      'data/events.json': json([back, local]),
      'data/one.gpx': waypoint('back', 'local'),
    },
    [event('back', { start: '2027-03-01T00:00:00.000Z' }), event('local')],
  );

  expect(read(directory, 'data/events.json')).toBe(json([local]));
  expect(events(directory, 'data/events-feed.json')[0]).toMatchObject({
    eventID: 'back',
    start: '2027-03-01T00:00:00.000Z',
    renamedFrom: ['placeholder'],
    added: '2026-01-01T00:00:00.000Z',
  });
  expect(stdout).toContain('released back back to the feed');
});

test('vend releases an adopted event the feed lists again blanked with the dates it was adopted with', async () => {
  // The previous copy lacks an adopted event, so its dates come from the adopted entry. Released dateless, it would
  // never read as ended, and the prune would never take it or the references to it.
  const back = event('back', {
    added: '2026-01-01T00:00:00.000Z',
    adopted: true,
    start: '2026-11-06T16:00:00.000Z',
    end: '2026-11-09T00:00:00.000Z',
  });
  const { directory } = await vend(
    {
      'data/events-feed.json': json([]),
      'data/events.json': json([back]),
      'data/one.gpx': waypoint('back'),
    },
    [event('back', { start: null, end: null })],
  );

  const [vended] = events(directory, 'data/events-feed.json');

  expect(read(directory, 'data/events.json')).toBe(json([]));
  expect([vended?.start, vended?.end]).toEqual(['2026-11-06T16:00:00.000Z', '2026-11-09T00:00:00.000Z']);
});

test('vend writes nothing at all when it cannot read a GPX file', async () => {
  // `dropped` is gone from the event feed, so the previous copy is the only list it can be adopted from: rewritten
  // ahead of the throw, it would leave the reference to `dropped` one that `validate-gpx.mts` refuses on every later
  // run.
  const files = {
    'data/events-feed.json': json([event('dropped')]),
    'data/events.json': json([]),
    'data/a.gpx': waypoint('dropped'),
    'data/b.gpx': '<gpx><wpt></gpx>',
  };
  const directory = repository(files);

  const { code, stderr } = await run(directory, ['--import', FETCH_STUB, VEND], JSON.stringify([event('live')]));

  expect(code).not.toBe(0);
  expect(stderr).toMatch(/Opening and ending tag mismatch/);

  for (const [path, contents] of Object.entries(files)) {
    expect(read(directory, path), path).toBe(contents);
  }
});

test('vend carries the previous copy’s dates into an event upstream has just blanked', async () => {
  // ScrapedDuck blanks an event's dates between a few hours and a day after it ends, well before dropping it. Writing
  // the blanks would file the event under "Date unknown" on the page and withdraw it from the calendar during that
  // window; carried forward, the event reads as ended with the dates it ran until upstream drops it altogether.
  const dated = event('dated', {
    added: '2026-01-01T00:00:00.000Z',
    start: '2026-11-06T16:00:00.000Z',
    end: '2026-11-09T00:00:00.000Z',
  });
  const { directory } = await vend({ 'data/events-feed.json': json([dated]) }, [
    event('dated', { start: null, end: null }),
  ]);

  const [vended] = events(directory, 'data/events-feed.json');

  expect([vended?.start, vended?.end]).toEqual(['2026-11-06T16:00:00.000Z', '2026-11-09T00:00:00.000Z']);
});

/** A waypoint a file validates with, in Japan and naming each of `ids`. */
const place = (...ids: string[]) =>
  gpx(
    [
      '  <wpt lat="0" lon="0">',
      '    <name>Somewhere</name>',
      '    <extensions>',
      '      <pgr:country>Japan</pgr:country>',
      ...ids.map((id) => `      <pgr:event>${id}</pgr:event>`),
      '    </extensions>',
      '  </wpt>',
    ].join('\n'),
  );

/** The repository the validator runs in: the schema it reads from `resources/`, and `local` beside the event feed. */
const validated = (gpxContents: string, local = [event('local-2999')]) =>
  repository({
    'resources/gpx.xsd': SCHEMA,
    'data/events.json': json(local),
    'data/events-feed.json': json([event('vended-2999')]),
    'data/Japan.gpx': gpxContents,
  });

test('vend adopts an event with dates and an ID that validate takes, and says what it changed', async () => {
  // The feed is held to none of the rules `data/events.json` is. One adopted entry that breaks one would fail the Vend
  // workflow's check on this run and, nothing being committed, on every later run as well.
  const mixed = event('mixed', { added: '2026-01-01T00:00:00.000Z', end: '2999-01-01T00:00:00.000' });
  const { directory, stdout } = await vend(
    {
      'resources/gpx.xsd': SCHEMA,
      'data/events-feed.json': json([mixed, event('twice', { name: 'Hidden' }), event('twice', { name: 'Shown' })]),
      'data/events.json': json([]),
      'data/Australia.gpx': place('twice').replace('Japan', 'Australia'),
      'data/Japan.gpx': place('mixed'),
    },
    [event('live')],
  );

  const { code, stderr } = await run(directory, [VALIDATE]);

  expect(stderr).toBe('');
  expect(code).toBe(0);
  expect(events(directory, 'data/events.json')).toEqual([
    { ...mixed, start: '2020-01-01T00:00:00.000', adopted: true },
    { ...event('twice', { name: 'Shown' }), adopted: true },
  ]);
  expect(stdout).toContain(
    'data/events.json: mixed: start "2020-01-01T00:00:00.000Z" and end "2999-01-01T00:00:00.000" mix a zoned and a ' +
      'floating time, so it was adopted with start "2020-01-01T00:00:00.000" and end "2999-01-01T00:00:00.000"',
  );
});

test('validate writes both indexes for files that pass, an event from either list counting as known', async () => {
  const directory = repository({
    'resources/gpx.xsd': SCHEMA,
    'data/events.json': json([event('local-2999')]),
    'data/events-feed.json': json([event('vended-2999')]),
    'data/Australia.gpx': place('vended-2999').replace('Japan', 'Australia'),
    'data/Japan.gpx': place('local-2999'),
  });

  const { code, stdout } = await run(directory, [VALIDATE, '--write']);

  expect(code).toBe(0);
  expect(stdout).toContain('Wrote data/entries-by-event.json');
  expect(JSON.parse(read(directory, 'data/gpx-paths.json'))).toEqual(['data/Australia.gpx', 'data/Japan.gpx']);
  expect(JSON.parse(read(directory, 'data/entries-by-event.json'))).toEqual({
    'local-2999': { routes: 0, waypoints: 1, countries: ['Japan'] },
    'vended-2999': { routes: 0, waypoints: 1, countries: ['Australia'] },
  });
});

test('validate reads a file that opens with a byte order mark as it does any other', async () => {
  const marked = validated(`\uFEFF${place('local-2999')}`);
  const { code } = await run(marked, [VALIDATE, '--write']);

  expect(code).toBe(0);
  expect(JSON.parse(read(marked, 'data/entries-by-event.json'))).toEqual({
    'local-2999': { routes: 0, waypoints: 1, countries: ['Japan'] },
  });

  const refused = await run(validated(`\uFEFF${place().replace(/.*<pgr:country>.*\n/, '')}`), [VALIDATE]);

  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain('data/Japan.gpx:4: <wpt> has no <pgr:country>');
});

test('validate writes the paths but refuses the event index when a file does not validate', async () => {
  // An index naming an event that does not exist is worse than none, where the paths come from `git ls-files` and
  // cannot be wrong for want of a good file.
  const directory = validated(place('nowhere-2999'));

  const { code, stderr } = await run(directory, [VALIDATE, '--write']);

  expect(code).toBe(1);
  expect(stderr).toContain('"nowhere-2999" — not an eventID');
  expect(stderr).toContain('Refusing to write data/entries-by-event.json from files that do not validate.');
  expect(JSON.parse(read(directory, 'data/gpx-paths.json'))).toEqual(['data/Japan.gpx']);
  expect(existsSync(join(directory, 'data/entries-by-event.json'))).toBe(false);
});

test('validate refuses a data/events.json with an ID used twice, naming the file and the problem', async () => {
  // The GPX file is fine, so the list is all there is to refuse.
  const directory = validated(place('local-2999'), [event('local-2999'), event('local-2999')]);

  const { code, stdout, stderr } = await run(directory, [VALIDATE]);

  expect(code).toBe(1);
  expect(stderr).toBe(
    'data/events.json: local-2999: an earlier entry has this eventID, which this one would silently override\n',
  );
  expect(stdout).not.toContain('events carry an eventID of their own');
});

test('validate writes nothing without --write, and exits 0 on files that pass', async () => {
  const directory = validated(place('local-2999'));

  const { code, stdout } = await run(directory, [VALIDATE]);

  expect(code).toBe(0);
  expect(stdout).toContain('1 entries carry the pgr fields the viewer needs.');
  expect(existsSync(join(directory, 'data/gpx-paths.json'))).toBe(false);
  expect(existsSync(join(directory, 'data/entries-by-event.json'))).toBe(false);
});
