/**
 * The forms and regional variants the dex has under a species, and which of them a form the game master names is. The
 * two spell a form apart, `Blue` in the game master being `BLUE_FLOWER` in `pokedex.ts`.
 */

import { formConstant } from './forms.js';
import { fold, formNameOf } from './names.js';
import POKEMON from './pokedex.js';
import type Pokemon from './pokemon.js';
import { PALDEA } from './regions.js';
import { SPECIES } from './species.js';

/**
 * One form or regional variant under a species, as the Pokédex's forms table reads it. `region` is the adjective a
 * regional variant wears (`Alolan`) and `form` the constant a form is filed under (`BLUE_FLOWER`) — one set and the
 * other null, as `Pokemon.variants` holds them — kept beside the display name so the owned-form reconciliation can
 * match the export's game-master form name against the dex's own spelling without parsing it back out of the label.
 * `key` is the dex number and every region and form down to this one, as in `128/Paldean/AQUA_BREED`.
 */
export type Variant = { key: string; name: string; region: string | null; form: string | null; pokemon: Pokemon };

/** A species and the variants under it, as its Pokédex entry has them. */
interface Varied {
  dex: number;
  name: string;
  species: Pokemon;
  variants: readonly Variant[];
}

/**
 * Every variant under one, depth first, each carrying the name it reads as. A form of a regional variant is named by
 * both, so Paldean Tauros's breeds read as `Paldean Tauros (Combat Breed)` rather than as a breed of the Kantonian
 * bull.
 */
export function variantsOf(pokemon: Pokemon, name: string, key: string): Variant[] {
  return pokemon.variants.flatMap((variant) => {
    // A variant is a region or a form and never both, which is a pairing the object holds and two bindings lose. The
    // test is `!== null` rather than truthiness because `''` is a falsy string, so truthiness cannot rule the region
    // out and leaves the form nullable in the branch that names it.
    const label = variant.region !== null ? `${variant.region} ${name}` : `${name} (${formNameOf(variant.form)})`;
    const path = `${key}/${variant.region ?? variant.form}`;

    return [{ ...variant, key: path, name: label }, ...variantsOf(variant.pokemon, label, path)];
  });
}

/** Whether a species, or a regional variant of one, is its forms, with no plain one beside them. */
export const declaredAsForms = (pokemon: Pokemon) => pokemon.variants.some(({ region }) => region === null);

/** What the dex calls the ordinary form of a species declared as forms, which the game master gives no name. */
const ORDINARY: ReadonlySet<string | null> = new Set([
  'NORMAL',
  'NORMAL_FORM',
  'ALTERED_FORME',
  'ROAMING_FORM',
  'TEAL_MASK',
]);

/**
 * A variant's own token for matching against a form's name, its key past the number, each part of it folded: the region
 * it is of (`Alolan`), then the constant its form is filed under (`BLUE_FLOWER`). The constant rather than the name the
 * dex shows, which is spelt for a reader and not as the game master spells it: `TEN_PERCENT_FORME` shows as `10% Forme`
 * where the game master says `Ten Percent`. A form of a regional variant carries the region's before its own, as the
 * game master names Galarian Darmanitan's modes `Galarian Zen` where it names plain Darmanitan's `Zen`. The one region
 * it has another word for with more to come after it is Paldea, as in Tauros's `Paldea Aqua`.
 */
const tokenOf = ({ key }: Variant) =>
  key
    .split('/')
    .slice(1)
    .map((part) => (part === PALDEA ? 'paldea' : fold(part)))
    .join('');

/**
 * The variants that could be the form the game master names. A named form's constant, from `formConstant`, meets the
 * dex's once both are folded and it is the dex's token, or failing that a prefix of it, as the game master's shorter
 * regional and flower spellings are (`alola` of `alolan`, `blue` of `blueflower`). An exact match goes first because it
 * is a prefix as well: Unown's `E` begins `EXCLAMATION_MARK` too. A null form is the game master's ordinary form —
 * `DEOXYS_NORMAL` is its null, as `ORDINARY` in `core/node/templates.mts` reads it — which the dex names for a species
 * declared as forms.
 */
export function claimantsOf({ name, variants }: Varied, form: string | null) {
  if (form === null) {
    return variants.filter((variant) => ORDINARY.has(variant.form));
  }

  const spelt = fold(formConstant(name, form));
  const exact = variants.filter((variant) => tokenOf(variant) === spelt);

  return exact.length > 0 || spelt === '' ? exact : variants.filter((variant) => tokenOf(variant).startsWith(spelt));
}

/**
 * The key of the one Pokédex slot the form the game master names is, or null where it could be several or none: the
 * species itself, where the dex keeps no forms of it apart or keeps only the regional ones beside it.
 */
export function placeOf(entry: Varied, form: string | null): string | null {
  if (entry.variants.length === 0 || (form === null && !declaredAsForms(entry.species))) {
    return String(entry.dex);
  }

  const claimants = claimantsOf(entry, form);

  return claimants.length === 1 ? (claimants[0]?.key ?? null) : null;
}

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
    const { constant = '', name = '' } = SPECIES.find((one) => one.dex === dex) ?? {};
    const species = POKEMON[constant];
    const variants = species ? variantsOf(species, name, String(dex)) : [];
    const place = species ? placeOf({ dex, name, species, variants }, form) : null;
    const filed = variants.find(({ key }) => key === place)?.form ?? null;

    shown = filed === null ? null : formNameOf(filed);
    SHOWN.set(asked, shown);
  }

  return shown;
}
