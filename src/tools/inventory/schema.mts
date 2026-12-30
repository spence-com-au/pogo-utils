/**
 * The shape of `PGSStats.json` as this repository reads it, declared as a runtime check. `parseSnapshot` calls
 * `validateSnapshot` after `JSON.parse`, so a format shift that drops a field `rowsOf` depends on fails loudly at the
 * reader rather than surfacing as a null row the Search or Pokédex page then fails on. Both the phone (`phoneRows`,
 * over ADB) and the file upload (`fileRows`, in the browser) go through `parseSnapshot`, so this is the one place the
 * check belongs.
 *
 * ## What the export carries
 *
 * Ten top-level sections, of which four are read: `pokemons` and `tags` by `rowsOf`, `account` by `trainerOf` for its
 * `name`, by `rowsOf` for its battle teams and by `gameFavouritesOf` for the searches saved in the game, and `time` by
 * `exportedOn` for its day. The middle column states whether the check pins the section:
 *
 * | Section    | Pinned?            | Notes                                                               |
 * | ---------- | ------------------ | ------------------------------------------------------------------- |
 * | `account`  | no                 | Trainer `name`, battle teams, searches, buddy stats, map progress   |
 * | `friends`  | no                 | Null on every export seen so far                                    |
 * | `gifting`  | no                 | Null on every export seen so far                                    |
 * | `items`    | no                 | Bag contents, item by item                                          |
 * | `player`   | no                 | Trainer nickname, team, join date, codename                         |
 * | `pokedex`  | no                 | Per-species caught/seen counts; the Pokédex page has its own feed   |
 * | `pokemons` | **yes**, each Mon  | Every stored Pokémon, as `Mon` — every field `rowsOf` touches       |
 * | `tags`     | **yes**, each tag  | Each custom tag's `{id, name}`, as `Tag`                            |
 * | `time`     | no                 | When PGSharp wrote the export, e.g. `2026-12-04 10:15:00 AEDT`      |
 * | `trading`  | no                 | Trade-history counters                                              |
 *
 * ## Why only two are pinned
 *
 * The check pins what the rows depend on, not what the export happens to carry. A PGSharp release that adds a field
 * under `account` or reshapes a `pokedex` entry passes silently; a rename like `pokemonDisplay.alignment` → `.align`
 * fails at the first Pokémon that hits it. `account` stays unpinned although three of its fields are read: a missing or
 * non-string `name` only leaves the trainer unnamed, battle teams missing or in another shape leave every Pokémon on
 * none, as an export older than the block does anyway, and Send to phone does without saved searches that are missing
 * or do not decode. `time` stays unpinned too, since the phone panel leaves its day out where it is missing or not a
 * date. Pinning the six sections nothing reads would make the check fire on every cosmetic release — today's two-sample
 * diff (v1 → v2) shows no field-level drift in the sections we read, only new data filling previously empty maps in
 * `account` and a handful of consumables used — and would add maintenance cost for a signal we do not need.
 *
 * ## After the reviver
 *
 * `parseSnapshot`'s reviver converts a 64-bit `id` or `capturedS2CellId` from a JSON number to its exact source digits,
 * and `pokemonTagIds` from a list of such numbers to a list of strings. So the validator sees Pokémon, tag and cell IDs
 * as `string`s and IV/CP fields as `number`s, which is what the `Mon` and `Tag` types in `snapshot.mts` declare.
 *
 * ## Tied to the types
 *
 * The required fields of `Mon`, `Display` and `Tag` are listed as checker tables typed `Record<RequiredKeys<T>, …>`,
 * and the optional fields the same way with `OptionalKeys<T>`. A new field added, removed or renamed on any of those
 * three interfaces lands as a TypeScript error here, not a runtime drift someone has to notice; a retype — same name,
 * different type — still fires only at parse, since the table's `Check` signature does not carry the field's declared
 * type. The two row-converter guards — `isEgg` and `pokemonDisplay` — are checked apart from the Mon table, since an
 * egg or null-display entry short-circuits before the rest is read.
 */

import type { Display, Mon, Snapshot, Tag } from './snapshot.mts';

/**
 * Where in the parsed export the first failing field is, and what was expected there. `path` is the dotted JSON path
 * (`$.pokemons[12].pokemonDisplay.alignment`), so what `textRows` prints on the console carries enough detail to tell
 * one break from another, where the page says only that the export is not one it knows. A class rather than a plain
 * `Error` so a test can filter on `instanceof` instead of matching the prose.
 */
export class SchemaError extends Error {
  readonly path: string;

  constructor(path: string, want: string, got: unknown) {
    super(`${path}: expected ${want}, got ${describe(got)}`);
    this.path = path;
    this.name = 'SchemaError';
  }
}

/** Describe `value` in one word for the error message: `null`, `array`, or its `typeof`. */
function describe(value: unknown): string {
  if (value === null) {
    return 'null';
  }

  if (Array.isArray(value)) {
    return 'array';
  }

  return typeof value;
}

function fail(path: string, want: string, got: unknown): never {
  throw new SchemaError(path, want, got);
}

function asObject(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(path, 'object', value);
  }

  return value as Record<string, unknown>;
}

function asArray(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    fail(path, 'array', value);
  }

  return value;
}

function asString(value: unknown, path: string): void {
  if (typeof value !== 'string') {
    fail(path, 'string', value);
  }
}

function asStringOrNull(value: unknown, path: string): void {
  if (value !== null) {
    asString(value, path);
  }
}

function asNumber(value: unknown, path: string): void {
  if (typeof value !== 'number') {
    fail(path, 'number', value);
  }
}

function asBoolean(value: unknown, path: string): void {
  if (typeof value !== 'boolean') {
    fail(path, 'boolean', value);
  }
}

function asStringArray(value: unknown, path: string): void {
  const list = asArray(value, path);

  list.forEach((entry, index) => asString(entry, `${path}[${index}]`));
}

function asNumberArray(value: unknown, path: string): void {
  const list = asArray(value, path);

  list.forEach((entry, index) => asNumber(entry, `${path}[${index}]`));
}

/** A background: null for none, or the card it shows. */
function asLocationCard(value: unknown, path: string): void {
  if (value === null) {
    return;
  }

  const card = asObject(value, path);

  asNumber(card.locationCard, `${path}.locationCard`);
}

/** A Mega level: null for a Pokémon never Mega Evolved, or how far it has levelled. */
function asMegaLevel(value: unknown, path: string): void {
  if (value === null) {
    return;
  }

  const mega = asObject(value, path);

  asNumber(mega.level, `${path}.level`);
}

/** The Trainer Battles a Pokémon has been in: null for none, or how many and how many of them were won. */
function asCombatStats(value: unknown, path: string): void {
  if (value === null) {
    return;
  }

  const stats = asObject(value, path);

  asNumber(stats.numTotal, `${path}.numTotal`);
  asNumber(stats.numWon, `${path}.numWon`);
}

/** The Max moves a Pokémon has unlocked, each a kind and a level by number. */
function asBreadMoves(value: unknown, path: string): void {
  asArray(value, path).forEach((entry, index) => {
    const slot = asObject(entry, `${path}[${index}]`);

    asNumber(slot.moveType, `${path}[${index}].moveType`);
    asNumber(slot.moveLevel, `${path}[${index}].moveLevel`);
  });
}

/** A per-field runtime check, as the Mon/Display/Tag tables hold. */
type Check = (value: unknown, path: string) => void;

/**
 * The keys of `T` that are declared without `?`. A table typed `Record<RequiredKeys<T>, Check>` holds one entry per
 * required field, so a new required field added to `T`, one removed, or one renamed (add plus remove) lands here as a
 * TypeScript error. A retype of an existing field — same name, different type — does not: the entry's `Check`
 * signature ignores the field's declared type, so retypes still only fire at parse.
 */
type RequiredKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? never : K }[keyof T];

/** The keys of `T` that are declared with `?`. Same guarantee as `RequiredKeys` but for optional fields. */
type OptionalKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T];

/**
 * The required fields of a tag. The table pins `Record<RequiredKeys<Tag>, Check>`, so a Tag that grows a field (or
 * loses one) fails to compile here.
 */
const REQUIRED_TAG_FIELDS: Record<RequiredKeys<Tag>, Check> = {
  id: asString,
  name: asString,
};

/** The fields of a `pokemonDisplay`, every one of them required. */
const REQUIRED_DISPLAY_FIELDS: Record<RequiredKeys<Display>, Check> = {
  form: asNumber,
  formName: asString,
  costume: asNumber,
  gender: asNumber,
  shiny: asBoolean,
  pokemonBadge: asNumber,
  alignment: asNumber,
  breadModeEnum: asNumber,
  megaEvolutionLevel: asMegaLevel,
  currentTempEvolution: asNumber,
  temporaryEvolutionFinishMs: asNumber,
  locationCard: asLocationCard,
};

/**
 * The required fields of a Mon other than `isEgg` and `pokemonDisplay`. Those two are the guards `rowsOf` checks
 * before reading any other field, so they are checked inside `validateMon` and an egg or null-display Mon
 * short-circuits before this table is walked. Insisting on the rest for such an entry would reject real exports —
 * `phone.test.mts`'s fixture carries an egg as `{ id, isEgg: true, pokemonDisplay: null }`, like PGSharp itself
 * does.
 */
const REQUIRED_MON_FIELDS: Record<Exclude<RequiredKeys<Mon>, 'isEgg' | 'pokemonDisplay'>, Check> = {
  id: asString,
  pokemonId: asNumber,
  nickname: asString,
  cp: asNumber,
  cpMultiplier: asNumber,
  additionalCpMultiplier: asNumber,
  individualAttack: asNumber,
  individualDefense: asNumber,
  individualStamina: asNumber,
  maxStamina: asNumber,
  move1: asNumber,
  move2: asNumber,
  move3: asNumber,
  weightKg: asNumber,
  heightM: asNumber,
  size: asNumber,
  favorite: asBoolean,
  isLucky: asBoolean,
  pokemonTagIds: asStringArray,
  creationTimeMs: asNumber,
  pokeball: asNumber,
  tradedTimeMs: asNumber,
  hatchedFromEgg: asBoolean,
  caughtInParty: asBoolean,
  deployedFortId: asString,
  breadMoves: asBreadMoves,
  isActivelyTraining: asBoolean,
  markedRemoteTradable: asBoolean,
};

/**
 * The optional fields of a Mon. Each may be absent for an older export; when present, the type is pinned the same as
 * a required field's is. `originDetail` may also be null on a row the game left blank, as `pvpCombatStats` is on a
 * Pokémon never in a Trainer Battle, and `originalOwnerNickname` and `capturedS2CellId` are let be null too, since a
 * field that fails its check refuses the whole export — the types say so and the checks match.
 */
const OPTIONAL_MON_FIELDS: Record<OptionalKeys<Mon>, Check> = {
  originEvents: asStringArray,
  capturedS2CellId: asStringOrNull,
  preBoostedCp: asNumber,
  preBoostedAdditionalCpMultiplier: asNumber,
  megaEvolvedForms: asNumberArray,
  originalOwnerNickname: asStringOrNull,
  originDetail: (value, path) => {
    if (value === null) {
      return;
    }

    const detail = asObject(value, path);

    asNumber(detail.originDetailCase, `${path}.originDetailCase`);
  },
  isStampCollectionReward: asBoolean,
  numUpgrades: asNumber,
  buddyKmWalked: asNumber,
  buddyCandyAwarded: asNumber,
  pvpCombatStats: asCombatStats,
};

/** Walk a table of `Record<K, Check>` as `[path, check]` pairs, once at module load. */
const entriesOf = (table: Record<string, Check>) => Object.entries(table);
const TAG_ENTRIES = entriesOf(REQUIRED_TAG_FIELDS);
const DISPLAY_ENTRIES = entriesOf(REQUIRED_DISPLAY_FIELDS);
const MON_ENTRIES = entriesOf(REQUIRED_MON_FIELDS);
const OPTIONAL_MON_ENTRIES = entriesOf(OPTIONAL_MON_FIELDS);

/** Validate a `pokemonDisplay` object. The caller handles null — a null display is not an object and is not walked. */
function validateDisplay(value: unknown, path: string): void {
  const display = asObject(value, path);

  for (const [key, check] of DISPLAY_ENTRIES) {
    check(display[key], `${path}.${key}`);
  }
}

/**
 * Validate one stored Pokémon. The row converter at `rowsOf` skips eggs and Mon with null `pokemonDisplay` before
 * reading any other field, so the validator matches: once `isEgg` has been pinned as a boolean, an egg stops here
 * whatever the rest of the entry looks like, and a non-egg Mon with null `pokemonDisplay` stops the same way.
 * PGSharp writes eggs as stripped-down objects — just `id`, `isEgg` and `pokemonDisplay` — and insisting on the
 * rest would reject real exports.
 */
function validateMon(value: unknown, path: string): void {
  const mon = asObject(value, path);

  asBoolean(mon.isEgg, `${path}.isEgg`);

  if (mon.isEgg === true) {
    return;
  }

  const display = mon.pokemonDisplay;

  if (display === null) {
    return;
  }

  validateDisplay(display, `${path}.pokemonDisplay`);

  for (const [key, check] of MON_ENTRIES) {
    check(mon[key], `${path}.${key}`);
  }

  for (const [key, check] of OPTIONAL_MON_ENTRIES) {
    if (mon[key] !== undefined) {
      check(mon[key], `${path}.${key}`);
    }
  }
}

function validateTag(value: unknown, path: string): void {
  const tag = asObject(value, path);

  for (const [key, check] of TAG_ENTRIES) {
    check(tag[key], `${path}.${key}`);
  }
}

/**
 * The parsed export's shape matches `Snapshot`, or a `SchemaError` naming the first field that failed. Called from
 * `parseSnapshot` after the reviver has run, so the IDs the reviver converts to strings arrive as the strings `Mon`
 * and `Tag` declare. The other eight top-level sections — `account`, `friends`, `gifting`, `items`, `player`,
 * `pokedex`, `time`, `trading` — are not inspected, `account` and `time` although each is read in part: see the module
 * doc for why.
 */
export function validateSnapshot(value: unknown): asserts value is Snapshot {
  const root = asObject(value, '$');

  const pokemons = asArray(root.pokemons, '$.pokemons');
  pokemons.forEach((mon, index) => validateMon(mon, `$.pokemons[${index}]`));

  const tags = asArray(root.tags, '$.tags');
  tags.forEach((tag, index) => validateTag(tag, `$.tags[${index}]`));
}
