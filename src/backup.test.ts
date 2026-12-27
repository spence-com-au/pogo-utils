import { IDBDatabase, IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { applyBackup, backupName, ownedKeys, parseBackup, restoreBackup, writeBackup } from './backup.js';
import { KEYS, loadPrefs, persist, type Prefs } from './event-prefs.js';
import { databaseNames, inStore, readDatabase, replaceDatabase } from './indexed-db.js';
import { LOCAL_PREFIX } from './storage-namespace.js';
import { installFakeStorage, type FakeStorage } from './testing/storage.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
  vi.stubGlobal('indexedDB', new IDBFactory());
});

// The zone sweep below installs one, and a zone left behind would silently follow every later test in the file.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * The two halves run together, which is what a restore is. Composed here so most cases read as the one step they are
 * about, and the property the split exists for — that judging a file touches nothing — gets a test of its own rather
 * than being implied by all of them. Answers the names of the keys it wrote.
 */
function restore(text: string) {
  const { keys } = parseBackup(text);

  applyBackup(keys);

  return keys.map(([key]) => key);
}

/** A version 3 file, its values keyed by their names within the namespace, as readers still hold. */
const backupOf = (values: unknown) => JSON.stringify({ version: 3, namespace: 'pogo-utils', values });

/** A file as this page writes one, its keys nested as version 3's and the databases beside them. */
const backup4Of = (keys: unknown, databases: unknown = {}) =>
  JSON.stringify({ version: 4, namespace: 'pogo-utils', keys, databases });

/** The keys a written file carries, in the order it carries them, which is what it would write back. */
const carried = (text: string) => parseBackup(text).keys.map(([key]) => key);

/** A reader with every kind of value in play: the sets, the per-view object, both scalars and a populated `seen`. */
function storePrefs(): Prefs {
  const prefs: Prefs = {
    hiddenTypes: new Set(['community-day', 'raid-hour']),
    hiddenByView: { cards: new Set(['raid-hour']), calendar: new Set() },
    filterScope: 'view',
    dismissed: new Set(['event-a']),
    seen: { through: Date.parse('2026-10-01T00:00:00.000Z'), ids: new Set(['event-b', 'event-c']) },
    collapsed: new Set(['ended']),
    view: 'tracks',
  };

  for (const name of Object.keys(KEYS) as (keyof typeof KEYS)[]) {
    persist(prefs, name);
  }

  return prefs;
}

/**
 * The restore this exists for: a browser cleared, then the file read back. Driven through `persist` and `loadPrefs`
 * rather than against the file's text, because what has to survive is the `Prefs` a reader sees and not a spelling.
 */
test('a cleared browser restores to the preferences it was exported from', async () => {
  const was = storePrefs();
  const text = await writeBackup();

  storage = installFakeStorage();
  expect(loadPrefs().dismissed).toEqual(new Set());

  restore(text);

  expect(loadPrefs()).toEqual(was);
});

/**
 * A file exported before the type sets were keyed by slug carries headings, and can be imported on any day. The load
 * after a restore is what rewrites them, so storage holds slugs from then on and not only what `loadPrefs` answers.
 */
test('a backup holding headings is stored as slugs once loaded', async () => {
  restore(
    JSON.stringify({ version: 1, [KEYS.hiddenTypes]: ['Raid Hour'], [KEYS.hiddenByView]: { cards: ['GO Pass'] } }),
  );

  const prefs = loadPrefs();

  expect(prefs.hiddenTypes).toEqual(new Set(['raid-hour']));
  expect(prefs.hiddenByView).toEqual({ cards: new Set(['go-pass']) });
  expect(storage.getItem(KEYS.hiddenTypes)).toBe('["raid-hour"]');
  expect(storage.getItem(KEYS.hiddenByView)).toBe('{"cards":["go-pass"]}');
});

const EMPTY_SEEN = () => ({ through: null, ids: new Set<string>() });
const SOME_SEEN = () => ({ through: 1_000, ids: new Set(['e']) });

/**
 * `seen` null is a first visit and `seen` empty is a reader who has acknowledged nothing, and the two have to stay
 * apart across a round trip — this being the distinction the whole of `event-prefs.ts` is built on, and the one a JSON
 * round trip is most likely to quietly collapse. An absent key and a `null` one both read as a first visit, so the
 * assertion is on what `loadPrefs` answers rather than on which of the two the file carries.
 */
test.for([
  { seen: 'absent', write: () => undefined, reads: null },
  { seen: 'null', write: () => persist({ ...emptyPrefs(), seen: null }, 'seen'), reads: null },
  { seen: 'empty', write: () => persist({ ...emptyPrefs(), seen: EMPTY_SEEN() }, 'seen'), reads: EMPTY_SEEN() },
  { seen: 'populated', write: () => persist({ ...emptyPrefs(), seen: SOME_SEEN() }, 'seen'), reads: SOME_SEEN() },
])('a seen record that is $seen round-trips as itself', async ({ write, reads }) => {
  write();

  const text = await writeBackup();
  storage = installFakeStorage();
  restore(text);

  expect(loadPrefs().seen).toEqual(reads);
});

const emptyPrefs = (): Prefs => ({
  hiddenTypes: new Set(),
  hiddenByView: {},
  filterScope: 'global',
  dismissed: new Set(),
  seen: null,
  collapsed: new Set(),
  view: 'cards',
});

/**
 * `localStorage` is keyed by origin and `spence.com.au` serves every repository published there, so the store
 * an export reads holds another site's keys too. They are not this app's to carry, and the assertion is that the file
 * says so in both directions: not exported, and a file naming another namespace refused rather than written back.
 */
test('a key belonging to another site on this origin is neither carried nor written', async () => {
  storage.setItem('other-project:token', '"secret"');
  persist({ ...emptyPrefs(), dismissed: new Set(['event-a']) }, 'dismissed');

  expect(carried(await writeBackup())).toEqual([KEYS.dismissed]);

  storage = installFakeStorage();
  storage.setItem('other-project:token', '"mine"');

  expect(() =>
    restore(JSON.stringify({ version: 3, namespace: 'other-project', values: { token: 'theirs' } })),
  ).toThrow(/different site/);
  expect(storage.getItem('other-project:token')).toBe('"mine"');
});

/**
 * Keys the file leaves out are left as they stand. That is what makes a restore faithful only into cleared storage —
 * the browser's own site data — and what stops a file trimmed by hand from clearing what was trimmed.
 */
test('a key the file omits is left as it was', async () => {
  storePrefs();

  restore(backupOf({ events: { dismissed: ['from-file'] } }));

  const prefs = loadPrefs();

  expect(prefs.dismissed).toEqual(new Set(['from-file']));
  expect(prefs.hiddenTypes).toEqual(new Set(['community-day', 'raid-hour']));
  expect(prefs.seen?.ids).toEqual(new Set(['event-b', 'event-c']));
});

/**
 * A key inside the namespace that nothing reads yet is written through rather than dropped, so restoring this year's
 * file into next year's page keeps what that page will be able to use. Dropping it would be a silent loss of exactly
 * the thing a backup is for.
 */
test('a key in the namespace with no reader yet is written through', async () => {
  restore(backupOf({ map: { selected: ['a-route'] } }));

  expect(storage.getItem('pogo-utils:map:selected')).toBe('["a-route"]');
});

/**
 * Version 1 files carry each key whole at the top level, and readers hold files exported that way. One still restores
 * its keys in the namespace, and only those: with no `namespace` field to refuse, the prefix is what keeps another
 * site's key or a stray field out of storage.
 */
test('a version 1 file restores its keys in the namespace and nothing else', async () => {
  storage.setItem('other-project:token', '"mine"');

  const written = restore(
    JSON.stringify({
      'version': 1,
      [KEYS.dismissed]: ['from-file'],
      'pogo-utils:map:selected': ['a-route'],
      'other-project:token': 'theirs',
      'dismissed': ['unprefixed'],
    }),
  );

  expect(written).toEqual([KEYS.dismissed, 'pogo-utils:map:selected']);
  expect(loadPrefs().dismissed).toEqual(new Set(['from-file']));
  expect(storage.getItem('pogo-utils:map:selected')).toBe('["a-route"]');
  expect(storage.getItem('other-project:token')).toBe('"mine"');
  expect(storage.getItem('dismissed')).toBeNull();
});

/** A version 1 file exported on a first visit holds nothing but its version, and reads back as nothing to write. */
test('a version 1 file carrying no keys writes nothing and does not throw', async () => {
  storePrefs();

  const before = storage.snapshot();

  expect(restore('{"version":1}')).toEqual([]);
  expect(storage.snapshot()).toEqual(before);
});

/** Enumerated rather than named, which is the same property from the other end: nothing lists the keys to carry. */
test('ownedKeys answers what is in the namespace and nothing else', async () => {
  storage.setItem('other-project:token', '"secret"');
  storage.setItem('pogo-utils:map:selected', '[]');
  persist({ ...emptyPrefs(), dismissed: new Set() }, 'dismissed');

  expect(ownedKeys().sort()).toEqual([KEYS.dismissed, 'pogo-utils:map:selected']);
});

/**
 * A stored value that is not JSON cannot be a field of a JSON file, so it is left out. Nothing is lost: `readJSON`
 * answers null for it, so the key reads as absent from either name. The key beside it still travels, which is what
 * says the one value was skipped rather than the export abandoned.
 */
test('a stored value that is not JSON is left out, and the rest still travel', async () => {
  storage.setItem(KEYS.hiddenTypes, '{oh no');
  persist({ ...emptyPrefs(), dismissed: new Set(['event-a']) }, 'dismissed');

  expect(carried(await writeBackup())).toEqual([KEYS.dismissed]);
});

/**
 * A version or namespace refusal is checked by the same file *becoming accepted* once that one field is corrected, the
 * rest of the file left exactly as it was. That is the strong form, and the one worth having here: both are read
 * before any value is, so a refusal that was really about the value beside them would look identical from the outside,
 * and the repaired file's own key coming back is what tells the two apart.
 */
test.for([
  { refusing: 'a version this page cannot read', bad: { version: 5 }, matching: /different version/ },
  { refusing: 'a version as a string', bad: { version: '3' }, matching: /different version/ },
  { refusing: 'no version at all', bad: { version: undefined }, matching: /not a backup file/ },
  { refusing: "another site's namespace", bad: { namespace: 'other-project' }, matching: /different site/ },
  { refusing: 'no namespace at all', bad: { namespace: undefined }, matching: /different site/ },
])('$refusing is refused, where the same file with that field corrected is not', async ({ bad, matching }) => {
  const good = { version: 3, namespace: 'pogo-utils', values: { x: 1 } };

  expect(() => restore(JSON.stringify({ ...good, ...bad }))).toThrow(matching);

  expect(restore(JSON.stringify(good))).toEqual(['pogo-utils:x']);
});

/**
 * A file that is not a JSON object at all, or whose values are not one, refused with the message that names which
 * defect it has. The weaker claim of the two, and said rather than dressed up: there is no "same file corrected" for
 * `null` or `'{oh no'` — no version to put right and no key to come back — so what rules out a reader that simply
 * refuses everything is the table above, plus every accepting case in this file. What these add is that each defect is
 * reported as itself.
 */
test.for([
  { refusing: 'text that is not JSON', bad: '{oh no', matching: /not a backup file/ },
  { refusing: 'a JSON array', bad: '[]', matching: /not a backup file/ },
  { refusing: 'JSON null', bad: 'null', matching: /not a backup file/ },
  { refusing: 'a bare string', bad: '"a backup"', matching: /not a backup file/ },
  { refusing: 'values that are an array', bad: backupOf([]), matching: /damaged/ },
  { refusing: 'no values at all', bad: backupOf(undefined), matching: /damaged/ },
  {
    refusing: 'a name holding a colon',
    bad: backupOf({ events: { 'hidden-by-view:cards': [] } }),
    matching: /damaged/,
  },
  { refusing: '$value outside any group', bad: backupOf({ $value: 1 }), matching: /damaged/ },
])('$refusing is refused as what it is', async ({ bad, matching }) => {
  expect(() => restore(bad)).toThrow(matching);
});

/**
 * Judging a file touches nothing, which is the whole reason the two halves are separate: a file turned away can never
 * leave storage half-written.
 */
test('parsing a file writes nothing, acceptable or not', async () => {
  storePrefs();

  const before = storage.snapshot();

  expect(parseBackup(backupOf({ events: { dismissed: ['from-file'] } })).keys).toEqual([
    [KEYS.dismissed, ['from-file']],
  ]);
  expect(() => parseBackup('{"version":4}')).toThrow();

  expect(storage.snapshot()).toEqual(before);
});

/**
 * A reader who exported on a first visit has a file with no values in it, and reading it back writes nothing rather
 * than being turned away — the namespace is what says a file is ours, so a file of ours naming no key is one with
 * nothing to say rather than one to refuse.
 */
test('a backup carrying no values writes nothing and does not throw', async () => {
  storePrefs();

  const before = storage.snapshot();

  expect(restore(backupOf({}))).toEqual([]);
  expect(storage.snapshot()).toEqual(before);
});

/**
 * Storage that will not answer is reported rather than swallowed. `persist` swallows it on purpose — a type chip
 * still works for the rest of the session — but the same silence here would hand a reader an empty backup, or tell
 * them a restore had happened when nothing was written.
 */
test('storage that will not answer is reported rather than silently empty', async () => {
  storage.throws = true;

  await expect(writeBackup()).rejects.toThrow();
  expect(() => restore(backupOf({ events: { dismissed: [] } }))).toThrow();
});

/**
 * The file is indented, because a lossless backup whose point is to be repairable has to be readable in an editor —
 * and `scripts/prune-events.mts` already writes `data/events.json` the same way.
 */
test('the file is indented JSON a reader can open', async () => {
  storage.setItem('pogo-utils:coin-bag:acknowledged', '"r9"');
  persist({ ...emptyPrefs(), dismissed: new Set(['event-a']) }, 'dismissed');
  persist({ ...emptyPrefs(), seen: SOME_SEEN() }, 'seen');

  expect(await writeBackup()).toBe(`{
  "version": 4,
  "namespace": "pogo-utils",
  "keys": {
    "coin-bag": {
      "acknowledged": "r9"
    },
    "events": {
      "dismissed": [
        "event-a"
      ],
      "seen": {
        "$value": {
          "through": 1000,
          "ids": [
            "e"
          ]
        }
      }
    }
  },
  "databases": {}
}`);
});

/**
 * Every level is alphabetical whatever order storage lists the keys in, so two exports of the same preferences are the
 * same file. Written out of order on purpose, since the fake lists keys in the order they were first set and an order
 * that happened to be sorted already would pass without the sort. `events-later` comes after the whole of `events`,
 * which a sort by whole key would have put it ahead of.
 */
test('every level is in alphabetical order, not the order the keys were stored', async () => {
  storage.setItem('pogo-utils:map:selected', '[]');
  storage.setItem(KEYS.seen, 'null');
  storage.setItem('pogo-utils:events-later:x', '1');
  storage.setItem(KEYS.dismissed, '[]');
  storage.setItem('pogo-utils:a-later-page', '1');

  expect(carried(await writeBackup())).toEqual([
    'pogo-utils:a-later-page',
    KEYS.dismissed,
    KEYS.seen,
    'pogo-utils:events-later:x',
    'pogo-utils:map:selected',
  ]);
});

/**
 * A path can hold a value and have keys below it too, and a value can be an object; neither may come back as anything
 * else. Each name is one a split at the colons could get wrong — empty parts, the bare namespace, names every object
 * already answers — and the stored object holding a `$value` of its own is data, unwrapped once and no more.
 */
test('every key comes back as itself, however its name splits', async () => {
  const stored = {
    'pogo-utils:a': '1',
    'pogo-utils:a:b': '2',
    'pogo-utils:a:': '3',
    'pogo-utils:o': '{"x":1}',
    'pogo-utils:o:b': 'null',
    'pogo-utils:wrapped': '{"$value":1}',
    'pogo-utils:': '"bare"',
    'pogo-utils::x': '[]',
    'pogo-utils:__proto__': '4',
    'pogo-utils:constructor:x': '5',
  };

  for (const [key, value] of Object.entries(stored)) {
    storage.setItem(key, value);
  }

  const text = await writeBackup();
  const { keys: values } = JSON.parse(text) as { keys: Record<string, unknown> };

  expect(values.a).toEqual({ '$value': 1, '': 3, 'b': 2 });
  expect(values.o).toEqual({ $value: { x: 1 }, b: null });
  expect(values.wrapped).toEqual({ $value: { $value: 1 } });

  storage = installFakeStorage();
  restore(text);

  expect(storage.snapshot()).toEqual(stored);
});

/** It would read back as its group's own value, the key `pogo-utils:a`, so it cannot travel as itself. */
test('a key with a part named $value is left out, and the rest still travel', async () => {
  storage.setItem('pogo-utils:a:$value', '1');
  persist({ ...emptyPrefs(), dismissed: new Set(['event-a']) }, 'dismissed');

  expect(carried(await writeBackup())).toEqual([KEYS.dismissed]);
});

/**
 * Version 2 files carry each key's name within the namespace whole, and readers hold files exported that way. One
 * restores as named, an object value included. The same file relabelled 3 is the likely way a name holding a colon
 * arrives, and is refused before anything is written: read as version 3, `hidden-by-view` would be a group and its
 * views keys of their own.
 */
test('a version 2 file restores its keys as named, and relabelled 3 is refused', async () => {
  const values = { 'events:dismissed': ['from-file'], 'events:hidden-by-view': { cards: ['raid-hour'] } };

  expect(() => restore(JSON.stringify({ version: 3, namespace: 'pogo-utils', values }))).toThrow(/damaged/);
  expect(storage.snapshot()).toEqual({});

  expect(restore(JSON.stringify({ version: 2, namespace: 'pogo-utils', values }))).toEqual([
    KEYS.dismissed,
    KEYS.hiddenByView,
  ]);
  expect(loadPrefs().hiddenByView).toEqual({ cards: new Set(['raid-hour']) });
});

/** Dated, because a fixed name makes the browser number successive exports and they stop saying which is which. */
test('an export is named for the day', async () => {
  expect(backupName(new Date('2026-10-09T12:00:00Z'))).toBe('pogo-utils-backup-2026-10-09.json');
});

/**
 * The day named is the reader's own, which is a sweep rather than one case because the suite's machine has a zone too:
 * each row's UTC date differs from the day it is dated, so a name read off `toISOString` fails here — where a single
 * instant would only have failed on a machine that happened to sit east or west of the file's author.
 *
 * Both directions are covered on purpose. East of UTC the local day runs ahead of the UTC one, west of it behind, and
 * a `getDate` that had been written as a `getUTCDate` is wrong in opposite directions in the two.
 */
test.for([
  { at: '2026-10-09T22:30:00Z', zone: 'Australia/Sydney', dated: '2026-10-10' },
  { at: '2026-10-09T02:30:00Z', zone: 'America/New_York', dated: '2026-10-08' },
  { at: '2026-10-09T12:00:00Z', zone: 'UTC', dated: '2026-10-09' },
])('an export at $at is dated $dated for a reader in $zone', async ({ at, zone, dated }) => {
  vi.stubEnv('TZ', zone);

  expect(backupName(new Date(at))).toBe(`pogo-utils-backup-${dated}.json`);
});

/**
 * A write that fails partway puts back what it found, so the half-written store is a state this cannot reach. The
 * reader near their quota is the one who meets it: `hiddenTypes` from the file and `dismissed` from before it would
 * leave the page drawing from neither, and the status line says the restore failed in either case — so the failure
 * has to be the whole of what happened.
 *
 * The refused key is the *second* of the two written, which is what makes this a rollback rather than a write that
 * never started: the first key has already been set when the throw arrives and has to be walked back. Its earlier
 * value and an absent one are both checked, an absent key put back as empty being a value the file never carried —
 * and for `seen` the difference between the two is a first visit against a reader who has acknowledged nothing.
 */
test('a write that fails partway puts back what it found', async () => {
  persist({ ...emptyPrefs(), hiddenTypes: new Set(['community-day']) }, 'hiddenTypes');

  const before = storage.snapshot();

  expect(before[KEYS.seen]).toBeUndefined();

  storage.refusesWritesTo.add(KEYS.seen);

  expect(() => restore(backupOf({ events: { 'hidden-types': ['raid-hour'], 'seen': ['event-a'] } }))).toThrow(/quota/);

  expect(storage.snapshot()).toEqual(before);
});

/** The shiny marks go back over fewer of the file's, whose XXL marks still take the room they had. */
test('a write that fails in a full store puts back a value longer than the one written over it', () => {
  storage.setItem('pogo-utils:pokedex:marks:shiny', JSON.stringify('s'.repeat(800)));
  storage.setItem('pogo-utils:pokedex:marks:xxl', JSON.stringify('x'.repeat(10)));

  const before = storage.snapshot();

  storage.room = Object.entries(before).flat().join('').length + 100;

  const marks = { shiny: 's'.repeat(300), xxl: 'x'.repeat(500), xxs: 'x'.repeat(200) };

  expect(() => restore(backupOf({ pokedex: { marks } }))).toThrow(/quota/);
  expect(storage.snapshot()).toEqual(before);
});

/** The corrections a restore runs, recorded as they happen. */
async function runRestore(text: string) {
  const calls: (readonly string[])[] = [];
  const result = await restoreBackup(text, (names) => calls.push(names));

  return { calls, result };
}

test('a restore writes the file over what is stored and runs the corrections, told what came back', async () => {
  storage.setItem('pogo-utils:dismissed', JSON.stringify(['old']));

  const { calls, result } = await runRestore(backupOf({ dismissed: ['new'] }));

  expect(calls).toEqual([['settings']]);
  expect(storage.getItem('pogo-utils:dismissed')).toBe(JSON.stringify(['new']));
  expect(result).toEqual(['settings']);
});

test('an empty file changes nothing and runs no corrections', async () => {
  storage.setItem('pogo-utils:dismissed', JSON.stringify(['old']));

  const { calls, result } = await runRestore(backupOf({}));

  expect(calls).toEqual([]);
  expect(result).toBeNull();
  expect(storage.getItem('pogo-utils:dismissed')).toBe(JSON.stringify(['old']));
});

test('a refused file runs no corrections', async () => {
  const calls: string[] = [];

  await expect(restoreBackup('not json', () => calls.push('restored'))).rejects.toThrow('not a backup file');
  expect(calls).toEqual([]);
});

/** The inventory's database as it keeps it, and a second store beside it, which a database is carried with whole. */
const INVENTORY = { export: { latest: { text: '{"box":[]}', at: 1_000 } }, other: { b: 2, a: 1 } };

/**
 * A database in the namespace travels whole, and one outside it — another site's, on the same origin — neither
 * travels nor is touched. Restored into a browser cleared of both, the namespace's comes back as it was.
 */
test('a database in the namespace round-trips, and one outside it is neither carried nor touched', async () => {
  await replaceDatabase('pogo-utils:inventory', INVENTORY);
  await replaceDatabase('other-project:db', { s: { k: 'theirs' } });

  const text = await writeBackup();
  const { databases } = JSON.parse(text) as { databases: Record<string, unknown> };

  expect(Object.keys(databases)).toEqual(['inventory']);
  expect(Object.keys((databases.inventory as Record<string, Record<string, unknown>>).other ?? {})).toEqual(['a', 'b']);

  vi.stubGlobal('indexedDB', new IDBFactory());
  storage = installFakeStorage();

  expect(await restoreBackup(text, () => {})).toEqual(['Pokémon']);
  expect(await databaseNames()).toEqual(['pogo-utils:inventory']);
  expect(await readDatabase('pogo-utils:inventory')).toEqual(INVENTORY);
});

/** What belongs to this browser alone, a picked file's handle, stays behind: it points at a file on this device. */
test('a database under the local prefix is neither carried nor touched', async () => {
  await replaceDatabase(`${LOCAL_PREFIX}export-file`, { picked: { latest: { modified: 1 } } });
  await replaceDatabase('pogo-utils:inventory', INVENTORY);

  const text = await writeBackup();
  const { databases } = JSON.parse(text) as { databases: Record<string, unknown> };

  expect(Object.keys(databases)).toEqual(['inventory']);

  await restoreBackup(text, () => {});
  expect(await readDatabase(`${LOCAL_PREFIX}export-file`)).toEqual({ picked: { latest: { modified: 1 } } });
});

/**
 * A database the file names is replaced whole — a store or key it no longer has goes — and one it does not name is
 * left as it stands, as a key the file omits is.
 */
test('a restore replaces the databases the file names and leaves the rest', async () => {
  await replaceDatabase('pogo-utils:inventory', { export: { latest: 'old', stale: 'gone' }, dropped: { x: 1 } });
  await replaceDatabase('pogo-utils:other', { s: { k: 1 } });

  await restoreBackup(backup4Of({}, { inventory: { export: { latest: 'new' } } }), () => {});

  expect(await readDatabase('pogo-utils:inventory')).toEqual({ export: { latest: 'new' } });
  expect(await readDatabase('pogo-utils:other')).toEqual({ s: { k: 1 } });
});

/**
 * A browser with less room for the site than the kept export takes refuses to write even that back, so what a refused
 * restore leaves can only be what it never took away.
 */
test('a restore refused for lack of room leaves the kept database as it was', async () => {
  await replaceDatabase('pogo-utils:inventory', { export: { latest: 'kept', older: 'kept too' } });

  const { put } = IDBObjectStore.prototype;

  const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...asked) {
    const request = put.apply(this, asked);

    this.transaction.abort();

    return request;
  });

  await expect(restoreBackup(backup4Of({}, { inventory: { export: { latest: 'new' } } }), () => {})).rejects.toThrow(
    'did not commit',
  );
  expect(full).toHaveBeenCalled();

  expect(await readDatabase('pogo-utils:inventory')).toEqual({ export: { latest: 'kept', older: 'kept too' } });
});

/**
 * Another tab with the database open, as one mid-way through an `inStore` is, holds a restore that has to delete it
 * rather than failing it, and says so once it does — so the Settings panel can tell the reader what to close. Let go,
 * the restore finishes as if it had never waited.
 */
test('a restore another tab blocks says so, and finishes once that tab lets go', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  let blocked = 0;

  await replaceDatabase('pogo-utils:inventory', INVENTORY);
  await restoreBackup(
    backup4Of({}, { inventory: { export: { latest: 'new' } } }),
    () => {},
    () => blocked++,
  );

  expect(blocked).toBe(0);

  const holding = indexedDB.open('pogo-utils:inventory');
  const held = await new Promise<IDBDatabase>((resolve) => (holding.onsuccess = () => resolve(holding.result)));

  const names = await restoreBackup(
    backup4Of({}, { inventory: { other: { latest: 'newer' } } }),
    () => {},
    () => {
      blocked++;
      held.close();
    },
  );

  expect(names).toEqual(['Pokémon']);
  expect(blocked).toBe(1);
  expect(warn).toHaveBeenCalledOnce();
  expect(await readDatabase('pogo-utils:inventory')).toEqual({ other: { latest: 'newer' } });
});

/**
 * A connection closed with its transaction still running stays open until that ends, so a restore would find its own
 * read of the database holding it up, and blame another tab. The browser says so, where the stand-in for IndexedDB here
 * never does, so what is held to is the order.
 */
test('a database read is closed only once its transaction is over', async () => {
  await replaceDatabase('pogo-utils:inventory', INVENTORY);

  const { transaction, close } = IDBDatabase.prototype;
  const order: string[] = [];

  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, ...asked) {
    const started = transaction.apply(this, asked);

    started.addEventListener('complete', () => order.push('over'));

    return started;
  });
  vi.spyOn(IDBDatabase.prototype, 'close').mockImplementation(function (this: IDBDatabase) {
    order.push('closed');
    close.call(this);
  });

  expect(await readDatabase('pogo-utils:inventory')).toEqual(INVENTORY);
  expect(order).toEqual(['over', 'closed']);
});

test('a request that fails says why, rather than only that its transaction did not commit', async () => {
  const add = () => inStore('pogo-utils:inventory', 'export', 'readwrite', (store) => store.add('kept', 'latest'));

  await add();
  await expect(add()).rejects.toMatchObject({ name: 'ConstraintError' });
});

/** A name in the file is a name within the namespace, so no edit to a file reaches a database outside it. */
test('a database the file names lands inside the namespace', async () => {
  await restoreBackup(backup4Of({}, { 'other-project:db': { s: { k: 'theirs' } } }), () => {});

  expect(await databaseNames()).toEqual(['pogo-utils:other-project:db']);
});

/** None of versions 1 to 3 carries a database, so reading one back needs no IndexedDB and leaves what is there. */
test('an older file leaves IndexedDB alone, and restores where there is none', async () => {
  await replaceDatabase('pogo-utils:inventory', INVENTORY);

  await restoreBackup(backupOf({ dismissed: ['new'] }), () => {});
  expect(await readDatabase('pogo-utils:inventory')).toEqual(INVENTORY);

  vi.stubGlobal('indexedDB', undefined);
  expect(await restoreBackup(backupOf({ dismissed: ['newer'] }), () => {})).toEqual(['settings']);
  expect(storage.getItem('pogo-utils:dismissed')).toBe('["newer"]');
});

/** Keys that fail to write put the databases back too, so the failure is the whole of what happened. */
test('a key write that fails puts the databases back as they were', async () => {
  await replaceDatabase('pogo-utils:inventory', INVENTORY);
  storage.refusesWritesTo.add('pogo-utils:dismissed');

  await expect(
    restoreBackup(
      backup4Of({ dismissed: ['new'] }, { inventory: { export: { latest: 'new' } }, added: { s: { k: 1 } } }),
      () => {},
    ),
  ).rejects.toThrow(/quota/);

  expect(await databaseNames()).toEqual(['pogo-utils:inventory']);
  expect(await readDatabase('pogo-utils:inventory')).toEqual(INVENTORY);
});

/** Chrome's IndexedDB refuses a site it has blocked with an `UnknownError`, which says nothing of why. */
test('blocked storage is what a restore fails on, rather than what IndexedDB throws where it is blocked too', async () => {
  const denied = new DOMException('The user denied permission to access the database.', 'UnknownError');

  storage.throws = true;
  vi.spyOn(indexedDB, 'databases').mockRejectedValue(denied);

  await expect(
    restoreBackup(backup4Of({}, { inventory: { kept: { current: 'text' } } }), () => {}),
  ).rejects.toMatchObject({ name: 'SecurityError' });
});

/** A database that fails partway through several leaves those already replaced as they were, and none added. */
test('a database that fails to replace puts the ones already replaced back as they were', async () => {
  await replaceDatabase('pogo-utils:inventory', INVENTORY);

  const open = indexedDB.open.bind(indexedDB);

  vi.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
    if (name === 'pogo-utils:added') {
      throw new Error('IndexedDB refused to open');
    }

    return open(name, version);
  });

  await expect(
    restoreBackup(backup4Of({}, { inventory: { export: { latest: 'new' } }, added: { s: { k: 1 } } }), () => {}),
  ).rejects.toThrow('IndexedDB refused to open');

  expect(await databaseNames()).toEqual(['pogo-utils:inventory']);
  expect(await readDatabase('pogo-utils:inventory')).toEqual(INVENTORY);
});

/** A version 4 file whose databases are not stores of values, or that has no `databases` at all, is refused whole. */
test.for([
  { refusing: 'a database that is not an object', databases: { inventory: [] } },
  { refusing: 'a store that is not an object', databases: { inventory: { export: 1 } } },
  { refusing: 'no databases at all', databases: undefined },
])('$refusing is refused before anything is written', async ({ databases }) => {
  await expect(
    restoreBackup(JSON.stringify({ version: 4, namespace: 'pogo-utils', keys: { x: 1 }, databases }), () => {}),
  ).rejects.toThrow(/damaged/);

  expect(storage.snapshot()).toEqual({});
  expect(await databaseNames()).toEqual([]);
});

/**
 * A database holding nothing, as Forget leaves the inventory's, is not carried: restored, it would empty the other
 * browser's, throwing away an export read there.
 */
test('an empty database is left out of the file', async () => {
  await replaceDatabase('pogo-utils:inventory', { export: {} });
  await replaceDatabase('pogo-utils:other', { s: { k: 1 } });

  const { databases } = JSON.parse(await writeBackup()) as { databases: Record<string, unknown> };

  expect(Object.keys(databases)).toEqual(['other']);
});

/**
 * A file can name a database without the store its owner keeps in it, `"inventory": {}` edited down or written by hand.
 * Restored, the owner's next write still lands: the store is added to the database it finds.
 */
test('a restored database without its owner’s store still takes the owner’s writes', async () => {
  await restoreBackup(backup4Of({}, { inventory: {} }), () => {});

  await inStore('pogo-utils:inventory', 'export', 'readwrite', (store) => store.put('kept', 'latest'));

  expect(await inStore('pogo-utils:inventory', 'export', 'readonly', (store) => store.get('latest'))).toBe('kept');
});
