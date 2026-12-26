/**
 * What the inventory read off the phone says the reader owns, in the shape the Pokédex marks against: the species by
 * dex number for the grid's tiles, and the forms by variant name for an open species' forms table.
 *
 * A row with no dex resolved — a species the game master did not name — is owned nothing can be marked by, so it is
 * left out rather than marked against dex 0.
 */

import { formConstant } from '../pokemon/forms.js';
import { formNameOf } from '../pokemon/names.js';
import { PALDEA } from '../pokemon/regions.js';
import { squash, type Row } from '../tools/inventory/snapshot.mts';
import { declaredAsForms, ENTRY_BY_DEX, type Entry } from './entries.js';
import { type Mode } from './state.js';

type Variant = Entry['variants'][number];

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
  perfect: ({ iv }) => iv.attack === 15 && iv.defense === 15 && iv.stamina === 15,
};

/** The dex numbers the reader owns at least one of that fits the `mode`. */
export const ownedSpecies = (rows: readonly Row[], mode: Mode): ReadonlySet<number> =>
  new Set(rows.flatMap((row) => (row.dex !== null && FITS[mode](row) ? [row.dex] : [])));

/** What the dex calls the ordinary form of a species declared as forms, which the game master gives no name. */
const ORDINARY: ReadonlySet<string | null> = new Set([
  'NORMAL',
  'NORMAL_FORM',
  'ALTERED_FORME',
  'ROAMING_FORM',
  'TEAL_MASK',
]);

/**
 * A variant's own token for matching against a form's name, its key past the number squashed to letters and digits: the
 * region it is of (`Alolan`), then the constant its form is filed under (`BLUE_FLOWER`). The constant rather than the
 * name the dex shows, which is spelt for a reader and not as the game master spells it: `TEN_PERCENT_FORME` shows as
 * `10% Forme` where the game master says `Ten Percent`. A form of a regional variant carries the region's before its
 * own, as the game master names Galarian Darmanitan's modes `Galarian Zen` where it names plain Darmanitan's `Zen`. The
 * one region it has another word for with more to come after it is Paldea, as in Tauros's `Paldea Aqua`.
 */
const tokenOf = ({ key }: Variant) =>
  key
    .split('/')
    .slice(1)
    .map((part) => (part === PALDEA ? 'paldea' : squash(part)))
    .join('');

/**
 * The variants that could be the form the game master names. A named form's constant, from `formConstant`, meets the
 * dex's once both are squashed and it is the dex's token, or failing that a prefix of it, as the game master's shorter
 * regional and flower spellings are (`alola` of `alolan`, `blue` of `blueflower`). An exact match goes first because it
 * is a prefix as well: Unown's `E` begins `EXCLAMATION_MARK` too. A null form is the game master's ordinary form —
 * `DEOXYS_NORMAL` is its null, as `ORDINARY` in `core/node/templates.mts` reads it — which the dex names for a species
 * declared as forms.
 */
function claimantsOf({ name, variants }: Entry, form: string | null) {
  if (form === null) {
    return variants.filter((variant) => ORDINARY.has(variant.form));
  }

  const spelt = squash(formConstant(name, form));
  const exact = variants.filter((variant) => tokenOf(variant) === spelt);

  return exact.length > 0 || spelt === '' ? exact : variants.filter((variant) => tokenOf(variant).startsWith(spelt));
}

/**
 * The key of the one Pokédex slot the form the game master names is, or null where it could be several or none: the
 * species itself, where the dex keeps no forms of it apart or keeps only the regional ones beside it.
 */
export function placeOf(entry: Entry, form: string | null): string | null {
  if (entry.variants.length === 0 || (form === null && !declaredAsForms(entry.species))) {
    return String(entry.dex);
  }

  const claimants = claimantsOf(entry, form);

  return claimants.length === 1 ? (claimants[0]?.key ?? null) : null;
}

/** Every name `formShown` can answer, each once: `Blue Flower` and `Blue Plumage` as well as `Plant Cloak`. */
export const FORM_NAMES: readonly string[] = [
  ...new Set(
    [...ENTRY_BY_DEX.values()].flatMap(({ variants }) =>
      variants.flatMap(({ form }) => (form === null ? [] : [formNameOf(form)])),
    ),
  ),
];

/** What `formShown` has answered, by dex number and form, since a search asks it of every Pokémon. */
const SHOWN = new Map<string, string | null>();

/**
 * What the forms table has in brackets for the form the game master names `form`: `Plant Cloak` for Burmy's `Plant`,
 * and `Altered Forme` for the ordinary Dialga, which the game master gives no name. Null where the Pokédex names no
 * form for it, or could mean one of several.
 */
export function formShown(dex: number, form: string | null): string | null {
  const asked = `${dex}/${form}`;
  let shown = SHOWN.get(asked);

  if (shown === undefined) {
    const entry = ENTRY_BY_DEX.get(dex);
    const place = entry === undefined ? null : placeOf(entry, form);
    const constant = entry?.variants.find(({ key }) => key === place)?.form ?? null;

    shown = constant === null ? null : formNameOf(constant);
    SHOWN.set(asked, shown);
  }

  return shown;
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
