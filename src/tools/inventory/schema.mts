/**
 * The shape of `PGSStats.json` as this repository reads it, declared as a runtime check. `parseSnapshot` calls
 * `validateSnapshot` after `JSON.parse`, so a format shift that drops a field `rowsOf` depends on fails loudly at the
 * reader rather than surfacing as a null row the Search or Pokédex page then fails on. Both the phone (`phoneRows`,
 * over ADB) and the file upload (`fileRows`, in the browser) go through `parseSnapshot`, so this is the one place the
 * check belongs.
 *
 * ## What the export carries
 *
 * Ten top-level sections, of which only two are read. The right-hand column states whether the check pins the section:
 *
 * | Section    | Pinned?            | Notes                                                               |
 * | ---------- | ------------------ | ------------------------------------------------------------------- |
 * | `account`  | no                 | Buddy stats, walk souvenirs, map progress, account-level IDs        |
 * | `friends`  | no                 | Null on every export seen so far                                    |
 * | `gifting`  | no                 | Null on every export seen so far                                    |
 * | `items`    | no                 | Bag contents, item by item                                          |
 * | `player`   | no                 | Trainer nickname, team, join date, codename                         |
 * | `pokedex`  | no                 | Per-species caught/seen counts; the Pokédex page has its own feed   |
 * | `pokemons` | **yes**, each Mon  | Every stored Pokémon, as `Mon` — every field `rowsOf` touches       |
 * | `tags`     | **yes**, each tag  | Each custom tag's `{id, name}`, as `Tag`                            |
 * | `time`     | no                 | When PGSharp wrote the export, e.g. `2026-12-04 09:53:26 AEDT`      |
 * | `trading`  | no                 | Trade-history counters                                              |
 *
 * ## Why only two
 *
 * The check pins what the code depends on, not what the export happens to carry. A PGSharp release that adds a field
 * under `account` or reshapes a `pokedex` entry passes silently; a rename like `pokemonDisplay.alignment` → `.align`
 * fails at the first Pokémon that hits it. Pinning the eight sections nothing reads would make the check fire on every
 * cosmetic release — today's two-sample diff (v1 → v2) shows no field-level drift in the sections we read, only new
 * data filling previously empty maps in `account` and a handful of consumables used — and would add maintenance cost
 * for a signal we do not need.
 *
 * ## After the reviver
 *
 * `parseSnapshot`'s reviver converts a 64-bit `id` from a JSON number to its exact source digits, and `pokemonTagIds`
 * from a list of such numbers to a list of strings. So the validator sees Pokémon and tag IDs as `string`s and IV/CP
 * fields as `number`s, which is what the `Mon` and `Tag` types in `snapshot.mts` declare.
 */

import type { Snapshot } from './snapshot.mts';

/**
 * Where in the parsed export the first failing field is, and what was expected there. `path` is the dotted JSON path
 * (`$.pokemons[12].pokemonDisplay.alignment`), so `textRows`'s existing wrap — "could not read the inventory: …" —
 * carries enough detail to tell one break from another. A class rather than a plain `Error` so a test can filter on
 * `instanceof` instead of matching the prose.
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

function asString(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    fail(path, 'string', value);
  }

  return value;
}

function asNumber(value: unknown, path: string): number {
  if (typeof value !== 'number') {
    fail(path, 'number', value);
  }

  return value;
}

function asBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    fail(path, 'boolean', value);
  }

  return value;
}

function asStringArray(value: unknown, path: string): readonly string[] {
  const list = asArray(value, path);

  list.forEach((entry, index) => asString(entry, `${path}[${index}]`));

  return list as readonly string[];
}

/**
 * The `pokemonDisplay` fields `rowOf` reads. The two optional subfields distinguish undefined (older export without the
 * field) from null (field present, nothing to say), so both are permitted here and the row converter decides what the
 * row says for each.
 */
function validateDisplay(value: unknown, path: string): void {
  const display = asObject(value, path);

  asNumber(display.form, `${path}.form`);
  asString(display.formName, `${path}.formName`);
  asNumber(display.costume, `${path}.costume`);
  asNumber(display.gender, `${path}.gender`);
  asBoolean(display.shiny, `${path}.shiny`);
  asNumber(display.alignment, `${path}.alignment`);
  asNumber(display.breadModeEnum, `${path}.breadModeEnum`);

  if (display.megaEvolutionLevel !== undefined && display.megaEvolutionLevel !== null) {
    const mega = asObject(display.megaEvolutionLevel, `${path}.megaEvolutionLevel`);

    asNumber(mega.level, `${path}.megaEvolutionLevel.level`);
  }

  if (display.locationCard !== undefined && display.locationCard !== null) {
    const card = asObject(display.locationCard, `${path}.locationCard`);

    asNumber(card.locationCard, `${path}.locationCard.locationCard`);
  }
}

/** One stored Pokémon, as the `Mon` type in `snapshot.mts` declares it. Every field `rowOf` reads is pinned. */
function validateMon(value: unknown, path: string): void {
  const mon = asObject(value, path);

  asString(mon.id, `${path}.id`);
  asNumber(mon.pokemonId, `${path}.pokemonId`);
  asString(mon.nickname, `${path}.nickname`);
  asNumber(mon.cp, `${path}.cp`);
  asNumber(mon.cpMultiplier, `${path}.cpMultiplier`);
  asNumber(mon.additionalCpMultiplier, `${path}.additionalCpMultiplier`);
  asNumber(mon.individualAttack, `${path}.individualAttack`);
  asNumber(mon.individualDefense, `${path}.individualDefense`);
  asNumber(mon.individualStamina, `${path}.individualStamina`);
  asNumber(mon.maxStamina, `${path}.maxStamina`);
  asNumber(mon.move1, `${path}.move1`);
  asNumber(mon.move2, `${path}.move2`);
  asNumber(mon.move3, `${path}.move3`);
  asNumber(mon.weightKg, `${path}.weightKg`);
  asNumber(mon.heightM, `${path}.heightM`);
  asNumber(mon.size, `${path}.size`);
  asBoolean(mon.favorite, `${path}.favorite`);
  asBoolean(mon.isLucky, `${path}.isLucky`);
  asBoolean(mon.isEgg, `${path}.isEgg`);
  asStringArray(mon.pokemonTagIds, `${path}.pokemonTagIds`);

  if (mon.pokemonDisplay !== null) {
    validateDisplay(mon.pokemonDisplay, `${path}.pokemonDisplay`);
  }

  // Each optional field on `Mon` is permitted to be absent for an older export; where it is present, its type is
  // pinned so an in-place rename or retype is caught the same as a required field's would be.

  if (mon.creationTimeMs !== undefined) {
    asNumber(mon.creationTimeMs, `${path}.creationTimeMs`);
  }

  if (mon.tradedTimeMs !== undefined) {
    asNumber(mon.tradedTimeMs, `${path}.tradedTimeMs`);
  }

  if (mon.hatchedFromEgg !== undefined) {
    asBoolean(mon.hatchedFromEgg, `${path}.hatchedFromEgg`);
  }

  if (mon.caughtInParty !== undefined) {
    asBoolean(mon.caughtInParty, `${path}.caughtInParty`);
  }

  if (mon.deployedFortId !== undefined) {
    asString(mon.deployedFortId, `${path}.deployedFortId`);
  }

  if (mon.buddyKmWalked !== undefined) {
    asNumber(mon.buddyKmWalked, `${path}.buddyKmWalked`);
  }

  if (mon.originEvents !== undefined) {
    asStringArray(mon.originEvents, `${path}.originEvents`);
  }

  if (mon.originDetail !== undefined && mon.originDetail !== null) {
    const detail = asObject(mon.originDetail, `${path}.originDetail`);

    asNumber(detail.originDetailCase, `${path}.originDetail.originDetailCase`);
  }
}

/** One custom tag, as the `Tag` type in `snapshot.mts` declares it. */
function validateTag(value: unknown, path: string): void {
  const tag = asObject(value, path);

  asString(tag.id, `${path}.id`);
  asString(tag.name, `${path}.name`);
}

/**
 * The parsed export's shape matches `Snapshot`, or a `SchemaError` naming the first field that failed. Called from
 * `parseSnapshot` after the reviver has run, so the IDs the reviver converts to strings arrive as the strings `Mon`
 * and `Tag` declare. The eight top-level sections `rowsOf` does not read — `account`, `friends`, `gifting`, `items`,
 * `player`, `pokedex`, `time`, `trading` — are not inspected: see the module doc for why.
 */
export function validateSnapshot(value: unknown): asserts value is Snapshot {
  const root = asObject(value, '$');

  const pokemons = asArray(root.pokemons, '$.pokemons');
  pokemons.forEach((mon, index) => validateMon(mon, `$.pokemons[${index}]`));

  const tags = asArray(root.tags, '$.tags');
  tags.forEach((tag, index) => validateTag(tag, `$.tags[${index}]`));
}
