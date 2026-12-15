/**
 * What the inventory read off the phone says the reader owns, in the shape the Pokédex marks against: the species by
 * dex number for the grid's tiles, and the forms by variant name for an open species' forms table.
 *
 * A row with no dex resolved — a species the game master did not name — is owned nothing can be marked by, so it is
 * left out rather than marked against dex 0.
 */

import type Pokemon from '../pokemon/pokemon.js';
import { squash, type Row } from '../tools/inventory/snapshot.mts';
import { type Entry } from './entries.js';

type Variant = Entry['variants'][number];

/**
 * The forms table's variants an owned form was matched to, as `yours`, and those it could not be told apart from, as
 * `unsure`. A variant missing from the map is one no owned form could be.
 */
export type OwnedForms = ReadonlyMap<string, 'yours' | 'unsure'>;

/** The dex numbers the reader owns at least one of. */
export const ownedSpecies = (rows: readonly Row[]): ReadonlySet<number> =>
  new Set(rows.flatMap((row) => (row.dex === null ? [] : [row.dex])));

/**
 * Every variant under `pokemon`, depth first, with its own token for matching against a row, squashed to letters and
 * digits: its region adjective where it is a regional variant (`Alolan`), or the constant its form is filed under
 * otherwise (`BLUE_FLOWER`). The constant rather than the name the dex shows, which is spelt for a reader and not as
 * the game master spells it: `TEN_PERCENT_FORME` shows as `10% Forme` where the game master says `Ten Percent`. A form
 * of a regional variant carries the region's token before its own, as the game master names Galarian Darmanitan's
 * modes `Galarian Zen` where it names plain Darmanitan's `Zen`.
 */
function tokensOf(pokemon: Pokemon, parent = ''): [Pokemon, string][] {
  return pokemon.variants.flatMap((variant): [Pokemon, string][] => {
    const token = parent + squash(variant.region !== null ? variant.region : variant.form);

    return [[variant.pokemon, token], ...tokensOf(variant.pokemon, token)];
  });
}

/**
 * The variants that could be the form the export resolved a row to. A named form meets the dex's once both are squashed
 * and the game master's is the dex's token, or failing that a prefix of it, as the game master's shorter regional and
 * flower spellings are (`alola` of `alolan`, `blue` of `blueflower`). An exact match goes first because it is a prefix
 * as well: Unown's `E` begins `EXCLAMATION_MARK` too. A null form is the game master's ordinary form, which the dex
 * lists as a `NORMAL` form for the species declared as forms that have one (Deoxys, Castform, Kyurem) — `DEOXYS_NORMAL`
 * is the game master's null, as `ORDINARY` in `core/node/templates.mts` reads it.
 *
 * A form that is a bare number is one of Spinda's patterns, which the game master counts from `00` and the dex from
 * `PATTERN_1`.
 */
function claimantsOf(variants: readonly Variant[], tokens: ReadonlyMap<Pokemon, string>, form: string | null) {
  if (form === null) {
    return variants.filter((variant) => variant.region === null && variant.form === 'NORMAL');
  }

  const squashed = squash(form);
  const spelt = /^\d+$/.test(squashed) ? `pattern${Number(squashed) + 1}` : squashed;
  const exact = variants.filter((variant) => tokens.get(variant.pokemon) === spelt);

  return exact.length > 0 || spelt === ''
    ? exact
    : variants.filter((variant) => tokens.get(variant.pokemon)?.startsWith(spelt));
}

/**
 * The forms of `entry` the reader owns, from a read's rows. The export resolves a row's form to the game master's own
 * name — `Alola`, `Blue`, `Attack` — where the dex spells the variant `Alolan Marowak`, `Flabébé (Blue Flower)`,
 * `Deoxys (Attack)`, and `claimantsOf` reconciles the two.
 *
 * A form is `yours` only where exactly one variant claims it. One that no variant claims — a Paldean breed the game
 * master names `Paldea Aqua` against the dex's `Paldean` and `Aqua Breed`, and so no prefix — could be any of them, and
 * one two variants claim could be either, so those are `unsure` rather than drawn as owned or as not: a guess either
 * way would read as fact.
 *
 * An ordinary-form row of a species whose own variants are all regional, as Marowak's are, is the species itself, which
 * the table has no row for, so it marks nothing here. One of a species declared as forms is one of those forms.
 */
export const ownedForms = (rows: readonly Row[], entry: Entry): OwnedForms => {
  const owned = new Map<string, 'yours' | 'unsure'>();
  const tokens = new Map(tokensOf(entry.species));
  const declaredAsForms = entry.species.variants.some(({ region }) => region === null);

  const forms = new Set(
    rows.flatMap((row) => (row.dex === entry.dex && (row.form !== null || declaredAsForms) ? [row.form] : [])),
  );

  for (const form of forms) {
    const claimants = claimantsOf(entry.variants, tokens, form);
    const [only] = claimants;

    if (only && claimants.length === 1) {
      owned.set(only.name, 'yours');
      continue;
    }

    for (const { name } of claimants.length === 0 ? entry.variants : claimants) {
      if (!owned.has(name)) {
        owned.set(name, 'unsure');
      }
    }
  }

  return owned;
};
