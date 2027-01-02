/**
 * The site backup: what this app has stored in `localStorage` and IndexedDB, read and written as one file. A transport
 * and nothing more: it narrows no value, because what a value may be is known to whoever owns the key rather than here
 * — `loadPrefs` already treats storage as a channel that can hand it anything, so a file with a right key name and a
 * wrong value lands in storage and is dropped on the next read.
 *
 * Every key in `localStorage` is carried, the site having it to itself, and nested in the file under `keys`, split at
 * every colon: `events:seen` is `keys.events.seen`.
 *
 * IndexedDB holds what a file must not, so `BACKED_UP` is the allowlist there. One list decides both what an export
 * carries and what an import writes, rather than two that can come to disagree. Each database stands in the file under
 * `databases` by its name, holding its stores and theirs their values by key. A database is carried and restored whole,
 * since what belongs together in one is its owner's to know — the inventory's export beside when it was read — and so
 * is how a value is read back, as for a key.
 *
 * Versions 1 to 3 are still read. Version 1 carries each key at the top level, beside `version` and behind
 * `OLD_PREFIX`, version 2 each key whole under `values`, and version 3 nests them under `values` as version 4 does
 * under `keys`. Readers exported each for as long as it was the only layout: a backup exists to be read back long after
 * it was taken, so a page that stopped reading them would strand the very files it asked people to keep. Only the keys
 * behind the prefix are taken from version 1, which has no `namespace` field to say whose the rest are. None of them
 * carries a database, so reading one back leaves IndexedDB alone.
 */

import { namesIn } from './backup-names.js';
import { byCodeUnit } from './code-unit.js';
import { databaseNames, inStore, readDatabase, replaceDatabase, type Stores } from './indexed-db.js';
import { marksToEmpty, trainerToTakeOut } from './pokedex/marks-trainer.js';
import { otherFile } from './site-files.js';
import { BACKED_UP, EXPORT_STORE, INVENTORY, LATEST, NAMESPACE, OLD_PREFIX } from './storage-names.js';

/**
 * What a file this code writes says it is. `parseBackup` reads this and versions 1 to 3, and refuses any other rather
 * than read it as best it can: a version is the one signal that a key may have come to mean something different, which
 * is the case a lenient reader gets wrong. Adding a key does not bump it — the version says how to read a file, not
 * what is in it.
 */
const VERSION = 4;

/**
 * Where a group in a version 3 or 4 file keeps the value stored at its own path. A value that is itself an object needs
 * it, since bare it would read as a group of keys — `events:seen` and `events:hidden-by-view` are both stored as
 * objects — and so does a path that holds a value and has keys below it too. Any other value stands bare under its
 * name, which is most of them and the point of nesting: `"acknowledged": "r9"` under `"coin-bag"`.
 *
 * Which makes it a name no key part can have, since it would be read as its group's own value. No key has one, and an
 * export leaves out a key that does, as it leaves out a value that is not JSON.
 */
const MARKER = '$value';

const pathOf = (key: string) => key.split(':');

const keyOf = (path: readonly string[]) => path.join(':');

/**
 * The date in the name of a file the site saves, so successive ones do not land as `… (1).json` and stop saying which
 * is which.
 *
 * Read off the local calendar, because the only clock a reader checks the name against is their own: a `toISOString`
 * here named the file 9 October for an export taken at 09:00 on the 10th anywhere east of UTC. Spelled out rather than
 * formatted through `Intl`, which answers a locale's shape where a filename wants one that sorts — the page's
 * `dayFmt` and the rest are for prose a reader reads, not for a name they scan a directory of.
 */
export const dated = (when: Date) =>
  `${when.getFullYear()}-${twoDigit(when.getMonth() + 1)}-${twoDigit(when.getDate())}`;

const twoDigit = (part: number) => String(part).padStart(2, '0');

/** What an export downloads as. */
export const backupName = (when: Date) => `pogo-utils-backup-${dated(when)}.json`;

/**
 * The keys `storage` holds, in whatever order it lists them. Enumerated rather than named, so a key some later page
 * persists is carried without this module ever learning what it is called.
 */
const keysOf = (storage: Storage): string[] =>
  Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key) => key !== null);

/** What a backup file holds: the keys to write, and each database to replace by its name. */
export interface Backup {
  keys: [string, unknown][];
  databases: Map<string, Stores>;
}

/**
 * This app's stored keys and databases as the text of a backup file, indented so it can be read and repaired in an
 * editor.
 *
 * Values are parsed and re-emitted rather than carried as strings, which is what makes the file JSON rather than JSON
 * holding JSON. A value that will not parse therefore cannot travel and is left out — which loses nothing, `readJSON`
 * already answering null for one, so the key reads as absent either way.
 *
 * Storage that will not answer is not caught here, IndexedDB included. Every reader in `event-prefs.ts` swallows that
 * on purpose, because a type chip still works for the rest of the session; an export that quietly produced an empty
 * backup would be the same silence where it does real harm. So `unsaved` has each database by its name as it would be
 * had the browser not refused what was written to it, and goes in the file in place of what the browser did keep.
 *
 * Every level is in alphabetical order rather than the order storage lists the keys, which follows when each key was
 * first written and differs from one browser to the next. Sorted, two exports of the same preferences are the same
 * file, so a diff between them shows what changed and nothing else, and a reader finds a key where they expect it.
 * Sorted by code unit rather than through `localeCompare`, so the order is one file's and not one locale's — and a
 * level at a time rather than by whole key, which would put `coin-bag-x` ahead of `coin-bag`, `-` sorting before `:`.
 * A database's stores and keys are sorted the same way. A database's values travel as JSON, as a key's do, which every
 * one this app keeps is.
 */
export async function writeBackup(unsaved: ReadonlyMap<string, Stores> = new Map()): Promise<string> {
  const keys = groupOf();

  for (const path of keysOf(localStorage).map(pathOf).sort(byLevel)) {
    const stored = localStorage.getItem(keyOf(path));

    if (stored === null || path.includes(MARKER)) {
      continue;
    }

    let value: unknown;

    try {
      value = JSON.parse(stored);
    } catch {
      /* Not JSON, so it cannot be a field of one; it reads as absent from either name. */
      continue;
    }

    place(keys, path, value);
  }

  const databases = groupOf();
  const present = new Set([...(await databaseNames()), ...unsaved.keys()]);
  const owned = [...present].filter((name) => BACKED_UP.includes(name)).sort();

  for (const name of owned) {
    const stores = unsaved.get(name) ?? (await readDatabase(name));

    // A database holding nothing is left out, as Forget leaves the inventory's: restored, it would empty the same
    // database in the browser it lands in, throwing away an export read there.
    if (Object.values(stores).every((entries) => Object.keys(entries).length === 0)) {
      continue;
    }

    databases[name] = sorted(
      Object.fromEntries(Object.entries(stores).map(([store, entries]) => [store, sorted(entries)])),
    );
  }

  return JSON.stringify({ version: VERSION, namespace: NAMESPACE, keys, databases }, null, 2);
}

/** `record` with its names in code-unit order, the order `JSON.stringify` writes them in. */
const sorted = <T>(record: Record<string, T>): Record<string, T> =>
  Object.assign(groupOf(), Object.fromEntries(Object.entries(record).sort(([a], [b]) => byCodeUnit(a, b))));

/** Paths a level at a time: a path before any below it, and the names within a group in code-unit order. */
function byLevel(a: readonly string[], b: readonly string[]): number {
  for (const [index, name] of a.entries()) {
    const other = b[index];

    if (other === undefined) {
      return 1;
    }

    if (name !== other) {
      return byCodeUnit(name, other);
    }
  }

  return a.length - b.length;
}

/**
 * Set a value at its path, making the groups above it on the way. Called in `byLevel` order, which places a path
 * before any below it, so a value is already standing where a later path needs a group, and moves under `$value` to
 * make room.
 */
function place(values: Record<string, unknown>, path: readonly string[], value: unknown) {
  let group = values;

  for (const name of path.slice(0, -1)) {
    const standing = group[name];
    const below = isObject(standing) ? standing : groupOf(standing);

    group[name] = below;
    group = below;
  }

  // A key split at its colons has one part at least.
  group[path.at(-1) as string] = isObject(value) ? groupOf(value) : value;
}

/**
 * A group, holding `value` as its own where there is one. Without a prototype, so a key part such as `__proto__` or
 * `constructor` is a name like any other rather than a property every object already answers.
 */
function groupOf(value?: unknown): Record<string, unknown> {
  const group: Record<string, unknown> = Object.create(null);

  if (value !== undefined) {
    group[MARKER] = value;
  }

  return group;
}

// Read in the Settings panel after `Could not restore that file:`, so plain words rather than which field failed.
const NOT_A_BACKUP = 'it is not a backup file';
const DAMAGED = 'it is damaged or has been edited';
const CUT_SHORT = 'it is damaged or cut short';

/**
 * Why a backup this version of the site does not know how to read is refused. A class of its own, since a newer version
 * can read it: a save to Drive asks before it replaces one.
 */
export class OtherVersion extends Error {
  constructor() {
    super('it comes from a different version of this site');
  }
}

/** How every file from version 2 on starts, which one that was cut short still does. */
const STARTS_AS_BACKUP = new RegExp(`^\\s*\\{\\s*"version":\\s*\\d+,\\s*"namespace":\\s*"${NAMESPACE}"`);

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The keys and databases a backup file carries, or a refusal naming which defect it has. Separate from the writes
 * `restoreBackup` makes, so that a file is judged whole before storage is touched at all, and a refusal can never leave
 * storage half-written. Separate messages rather than one because they ask different things of a reader: a backup file,
 * the button that takes the file they picked, a file from this site, a version of the site that reads it, or one that
 * has not been damaged.
 *
 * A file carrying no keys is an empty answer rather than a refusal. The version, and from version 2 the namespace, is
 * what says a file is ours, so a reader who exported on a first visit has a legitimately empty backup — refusing that
 * would turn the one export nobody can reconstruct into the one that cannot be read back.
 */
export function parseBackup(text: string): Backup {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new Error(STARTS_AS_BACKUP.test(text) ? CUT_SHORT : NOT_A_BACKUP, { cause: e });
  }

  if (!isObject(parsed)) {
    throw new Error(NOT_A_BACKUP);
  }

  const none = new Map<string, Stores>();

  switch (parsed.version) {
    case 1:
      return {
        keys: Object.entries(parsed)
          .filter(([field]) => field.startsWith(OLD_PREFIX))
          .map(([field, value]) => [field.slice(OLD_PREFIX.length), value]),
        databases: none,
      };

    case 2:
      return { keys: Object.entries(groupIn(parsed, 'values')), databases: none };

    case 3:
      return { keys: keysIn(groupIn(parsed, 'values')), databases: none };

    case 4:
      return { keys: keysIn(groupIn(parsed, 'keys')), databases: databasesIn(groupIn(parsed, 'databases')) };

    // Every version writes one, so a file without it was never a backup at all.
    case undefined:
      throw new Error(otherFile(text, 'backup') ?? NOT_A_BACKUP);

    default:
      throw new OtherVersion();
  }
}

/** A file's `field`, once its namespace has said the file is this page's. */
function groupIn(file: Record<string, unknown>, field: string): Record<string, unknown> {
  if (file.namespace !== NAMESPACE) {
    throw new Error('it comes from a different site');
  }

  const group = file[field];

  if (!isObject(group)) {
    throw new Error(DAMAGED);
  }

  return group;
}

/**
 * The databases a version 4 file carries, each by its name. One outside `BACKED_UP` is refused, so that however a file
 * is edited it cannot replace the key a phone trusts this browser by. Refused rather than skipped, since a later
 * version of the site may back up more, and leaving some of it behind would be a silent loss.
 */
function databasesIn(group: Record<string, unknown>): Map<string, Stores> {
  return new Map(
    Object.entries(group).map(([name, stores]) => {
      if (!BACKED_UP.includes(name)) {
        throw new OtherVersion();
      }

      if (!isObject(stores) || !Object.values(stores).every(isObject)) {
        throw new Error(DAMAGED);
      }

      return [name, stores as Stores];
    }),
  );
}

/**
 * The keys a version 3 or 4 file nests, each path joined back at the colons an export split it at.
 *
 * A name holding a colon, and `$value` standing directly in `values`, are refused rather than read: an export writes
 * neither, so a file holding one has been edited into something with two readings. A version 2 file relabelled 3 is
 * the likely one, whose `events:seen` would otherwise read as a group and write the record's fields as keys of their
 * own. `$value` there would be the value of no key at all.
 */
function keysIn(group: Record<string, unknown>, path: readonly string[] = []): [string, unknown][] {
  return Object.entries(group).flatMap(([name, node]): [string, unknown][] => {
    if (name === MARKER) {
      if (path.length === 0) {
        throw new Error(DAMAGED);
      }

      return [[keyOf(path), node]];
    }

    if (name.includes(':')) {
      throw new Error(DAMAGED);
    }

    return isObject(node) ? keysIn(node, [...path, name]) : [[keyOf([...path, name]), node]];
  });
}

/**
 * Write what `parseBackup` answered into storage.
 *
 * Keys the file leaves out are left as they stand rather than cleared, so a restore is faithful into cleared storage —
 * which is the loss this exists for. Clearing the browser's site data is what gets there, nothing in the app clearing
 * all of it. Leaving an omitted key alone is also what stops a file someone has trimmed by hand from clearing whatever
 * they trimmed.
 *
 * All of it or none of it. A `setItem` that raises partway — a store near the origin's quota is the way to see it —
 * would otherwise leave storage holding some keys from the file and the rest from before it, which is a state neither
 * the reader nor the page can reason about, and the caller is told the restore failed either way. Rolling back makes
 * "a refusal leaves storage alone" hold for a write that fails as well as for a file that is turned away.
 */
export function applyBackup(owned: readonly [string, unknown][]) {
  const before = owned.map(([key]) => [key, localStorage.getItem(key)] as const);

  try {
    for (const [key, value] of owned) {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (e) {
    putBack(before);
    throw e;
  }
}

/**
 * Put the keys a failed write touched back to what they held, an absent one included — restoring it as empty would
 * invent a value, and for `seen` an empty record is a reader who has acknowledged nothing, every event marked new,
 * rather than one who has not been here.
 *
 * Values shorter than what the file wrote over them go back first, since the write that failed is commonly a full
 * store: a longer one finds no room while the file's still take it. Removing the file's first would make that room too,
 * but lose for good a value that is then refused.
 *
 * Each key catches for itself, since the keys that can be recovered are worth recovering even where another tab has
 * taken the room meanwhile. Nothing is thrown from here: the caller is about to be handed the failure that started
 * this, which is the one it needs.
 */
function putBack(before: readonly (readonly [string, string | null])[]) {
  for (const longer of [false, true]) {
    for (const [key, stored] of before) {
      try {
        if (stored === null) {
          localStorage.removeItem(key);
        } else if (stored.length > (localStorage.getItem(key)?.length ?? 0) === longer) {
          localStorage.setItem(key, stored);
        }
      } catch {
        /* What is left of the rollback is still worth attempting. */
      }
    }
  }
}

/**
 * Replace each database `databases` names, answering what each held before — null for one that did not exist — for
 * putting back. A replacement that fails puts back the ones already replaced and throws, so a refusal leaves IndexedDB
 * as it was, as `applyBackup` leaves `localStorage`. None named is none touched, so a file without databases restores
 * in a browser that has no IndexedDB to give. `onBlocked` is `replaceDatabase`'s.
 */
async function applyDatabases(
  databases: Map<string, Stores>,
  onBlocked?: () => void,
): Promise<Map<string, Stores | null>> {
  const before = new Map<string, Stores | null>();

  if (databases.size === 0) {
    return before;
  }

  const present = new Set(await databaseNames());

  for (const name of databases.keys()) {
    before.set(name, present.has(name) ? await readDatabase(name) : null);
  }

  try {
    for (const [name, stores] of databases) {
      await replaceDatabase(name, stores, onBlocked);
    }
  } catch (e) {
    await putDatabasesBack(before, onBlocked);
    throw e;
  }

  return before;
}

/** Each database back to what it held, each trying for itself, as `putBack` does for keys. */
async function putDatabasesBack(before: Map<string, Stores | null>, onBlocked?: () => void) {
  for (const [name, stores] of before) {
    try {
      await replaceDatabase(name, stores, onBlocked);
    } catch {
      /* What is left of the rollback is still worth attempting. */
    }
  }
}

/**
 * Read a backup back over whatever is stored now: the orchestration `parseBackup`, `applyDatabases` and `applyBackup`
 * are the parts of, kept here rather than in the settings panel so that its order can be tested without a DOM. The
 * databases go first, being the writes that can be put back whole, and are put back if the keys then fail. With the
 * keys go the export marks that another trainer's file leaves behind, as `marksToEmpty` says, and with the databases
 * the Pokémon here, where the file has another trainer's export marks alone, as `trainerToTakeOut` says.
 *
 * Answers what of the reader's came back, as `namesIn` names it, or null where the file has nothing of theirs. That is
 * nothing to change, the site's own notes included, which this browser has made for itself. Leaving before the
 * corrections as well is what makes the message a caller shows for it true: the corrections are not free — the Events
 * page closes a reveal the reader had opened — so running them anyway would say nothing changed on the one render where
 * *Ended* had just emptied itself.
 *
 * `restored` runs the corrections once the keys are written, and is told the same names, and that of the trainer whose
 * Pokémon were taken out, or null where none were. It is the caller's, since the corrections need the store that owns
 * them. `onBlocked` hears when a database waits on another tab that has it open, the restore carrying on once that tab
 * lets it go. `unsaved` is `writeBackup`'s, for Pokémon here that the browser did not keep.
 */
export async function restoreBackup(
  text: string,
  restored: (names: readonly string[], takenOut: string | null) => void,
  onBlocked?: () => void,
  unsaved: ReadonlyMap<string, Stores> = new Map(),
): Promise<string[] | null> {
  const backup = parseBackup(text);
  const { keys, databases } = backup;
  const names = namesIn(backup);

  if (names.length === 0) {
    return null;
  }

  // Asked before the databases, so that blocked storage says so. Chrome's IndexedDB throws an `UnknownError` for it.
  localStorage.getItem('');

  // Storage the browser refuses holds nothing.
  const kept =
    unsaved.get(INVENTORY)?.[EXPORT_STORE]?.[LATEST] ??
    (await inStore(INVENTORY, EXPORT_STORE, 'readonly', (store) => store.get(LATEST)).catch(() => undefined));

  const takenOut = trainerToTakeOut(backup, kept);

  // Emptied as Forget empties it, in the same write, so that no other tab can read it back and mark it after the keys.
  const before = await applyDatabases(
    takenOut === null ? databases : new Map([...databases, [INVENTORY, { [EXPORT_STORE]: {} }]]),
    onBlocked,
  );

  try {
    applyBackup([...keys, ...marksToEmpty(backup, keysOf(localStorage))]);
  } catch (e) {
    await putDatabasesBack(before, onBlocked);
    throw e;
  }

  restored(names, takenOut);

  return names;
}
