/**
 * What the inventory read off the phone says the reader owns, in the shape the Pokédex marks against: the species by
 * dex number for the grid's tiles, and the forms by variant name for an open species' forms table.
 *
 * A row with no dex resolved — a species the game master did not name — is owned nothing can be marked by, so it is
 * left out rather than marked against dex 0.
 */

import { claimantsOf, declaredAsForms, type Variant } from '../pokemon/variants.js';
import type { Row } from '../inventory/snapshot.mts';
import { ENTRIES, type Entry } from './entries.js';
import { type Mode } from './state.js';

/**
 * The forms table's variants an owned form was matched to, as `yours`, and those it could not be told apart from, as
 * `unsure`. A variant missing from the map is one no owned form could be.
 */
export type OwnedForms = ReadonlyMap<string, 'yours' | 'unsure'>;

/** Which Pokémon each mode of the Pokédex is about. */
export const FITS: Readonly<Record<Mode, (row: Row) => boolean>> = {
  pokemon: () => true,
  shiny: ({ shiny }) => shiny,
  xxl: ({ size }) => size === 'XXL',
  xxs: ({ size }) => size === 'XXS',
  lucky: ({ lucky }) => lucky,
  gigantamax: ({ max }) => max === 'gigantamax',
  mega: ({ megaEvolved }) => megaEvolved.length > 0,
  shadow: ({ shadow }) => shadow,
  purified: ({ purified }) => purified,
  perfect: ({ iv }) => iv.attack === 15 && iv.defense === 15 && iv.stamina === 15,
};

/** The dex numbers the reader owns at least one of that fits the `mode`. */
export const ownedSpecies = (rows: readonly Row[], mode: Mode): ReadonlySet<number> =>
  new Set(rows.flatMap((row) => (row.dex !== null && FITS[mode](row) ? [row.dex] : [])));

/**
 * Every entry, a species the reader holds being in the game whatever `availability.json` says, since one can be out
 * before that file has it. What else there is to know of such a species waits for the file: its shiny, its hunts and
 * whether it spawns.
 */
export function entriesFor(rows: readonly Row[] | null): readonly Entry[] {
  const held = ownedSpecies(rows ?? [], 'pokemon');

  return ENTRIES.map((entry) => (!entry.released && held.has(entry.dex) ? { ...entry, released: true } : entry));
}

/** Whether `variant` is `other` or a form of it, whose key carries the regional variant's ahead of its own part. */
const isWithin = (variant: Variant, other: Variant) => `${variant.key}/`.startsWith(`${other.key}/`);

/**
 * The forms of `entry` the reader owns, from a read's rows. The export resolves a row's form to the game master's own
 * name — `Alola`, `Blue`, `Attack` — where the dex spells the variant `Alolan Marowak`, `Flabébé (Blue Flower)`,
 * `Deoxys (Attack)`, and `claimantsOf` reconciles the two.
 *
 * A form is `yours` only where exactly one variant claims it. One that no variant claims — Hippopotas's ordinary form,
 * where the dex has a male and a female — could be any of them, and one two variants claim could be either, so those
 * are `unsure` rather than drawn as owned or as not: a guess either way would read as fact.
 *
 * A form of a regional variant marks the variant as well, since a Galarian Darmanitan in its Standard Mode is still a
 * Galarian Darmanitan.
 *
 * An ordinary-form row of a species whose own variants are all regional, as Marowak's are, is the species itself, which
 * the table has no row for, so it marks nothing here. One of a species declared as forms is one of those forms.
 */
export const ownedForms = (rows: readonly Row[], entry: Entry): OwnedForms => {
  const owned = new Map<string, 'yours' | 'unsure'>();
  const byForm = declaredAsForms(entry.species);

  const forms = new Set(
    rows.flatMap((row) => (row.dex === entry.dex && (row.form !== null || byForm) ? [row.form] : [])),
  );

  for (const form of forms) {
    const claimants = claimantsOf(entry, form);
    const mark = claimants.length === 1 ? 'yours' : 'unsure';

    const marked =
      claimants.length === 0
        ? entry.variants
        : entry.variants.filter((variant) => claimants.some((claimant) => isWithin(claimant, variant)));

    for (const { name } of marked) {
      if (mark === 'yours' || !owned.has(name)) {
        owned.set(name, mark);
      }
    }
  }

  return owned;
};
