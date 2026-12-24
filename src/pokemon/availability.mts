/**
 * Which Pokémon are in Pokémon GO and which have a shiny there, worked out for `scripts/vend-availability.mts` from the
 * two lists that say so. The game master does not: it carries a species, and often its pictures, long before a debut.
 *
 * - PvPoke's game master marks each species, regional variant and form `released`, and says nothing of shinies.
 * - Leek Duck's shiny checklist dates every shiny, those still to come included. A Pokémon with a shiny is in the game,
 *   which settles most of what PvPoke leaves out for never being used in battle, as Ditto.
 *
 * Answered for a species and each of its regional variants, which debut and get their shinies apart from one another. A
 * single form that is not in the game, or has no shiny, stays a marker in `pokedex.ts`: PvPoke counts the forms a
 * Pokémon only takes in battle as not released, as Aegislash's Blade Forme, and the checklist leaves them out.
 */

import { type Form } from '../core/game-master.mts';
import { ordinaryIcon } from '../pokedex/icons.ts';
import type Pokemon from './pokemon.ts';
import { regionOf, VARIANT_REGIONS } from './regions.ts';

/**
 * What is missing, in dex order, each by the name `Pokemon` answers to once the dex is declared: `PHIONE`, or
 * `Hisuian ZORUA` for a regional variant. A Pokémon not yet in the game is not listed as shinyless as well.
 */
export interface Availability {
  unreleased: readonly string[];
  shinyless: readonly string[];
}

/** As much of an entry in PvPoke's game master as is read. */
export interface PvPokeEntry {
  dex: number;
  released: boolean;

  /** Holds a regional variant's region, as `hisuian`. */
  tags?: readonly string[];
}

/** As much of a shiny on Leek Duck's checklist as is read. */
export interface ChecklistShiny {
  dex: number;

  /** The day it came or comes out, as `2027/01/05`. */
  released_date: string;

  /** The game's own name for its picture, less the `.icon.png`: `pm570` or `pm26.fALOLA`. */
  aa_fn: string;
}

/** As much of a form in the game master as says whose picture a shiny is of. */
type Artwork = Pick<Form, 'costume' | 'form' | 'icon'>;

/** In the game, though PvPoke counts neither as released and neither has a shiny yet to say otherwise. */
const IN_GAME: readonly string[] = ['COSMOG', 'COSMOEM'];

const keyOf = (dex: number, region: string | null) => `${dex} ${region ?? ''}`;

/** The species and regional variants with a shiny out by `now`, less any that only a costume, a Mega or a G-Max has. */
function shiniesOf(checklist: readonly ChecklistShiny[], forms: readonly Artwork[], now: Date): Set<string> {
  const plain = new Map(forms.flatMap((form) => (form.costume || form.icon === null ? [] : [[form.icon, form]])));

  return new Set(
    checklist
      .filter(({ released_date }) => Date.parse(released_date.replaceAll('/', '-')) <= now.getTime())
      .flatMap(({ dex, aa_fn }) => {
        const icon = `${aa_fn}.icon.png`;
        const region = regionOf(plain.get(icon)?.form ?? null);

        // A species can be on the checklist under a picture no form in the game master has, as Scatterbug is.
        return plain.has(icon) || icon === ordinaryIcon(dex)
          ? [keyOf(dex, region === null ? null : (VARIANT_REGIONS[region] ?? null))]
          : [];
      }),
  );
}

/** The species and regional variants PvPoke has any entry for as released. */
function releasedOf(pvpoke: readonly PvPokeEntry[]): Set<string> {
  const regions = Object.values(VARIANT_REGIONS);

  return new Set(
    pvpoke
      .filter(({ released }) => released)
      .map(({ dex, tags = [] }) => keyOf(dex, regions.find((region) => tags.includes(region.toLowerCase())) ?? null)),
  );
}

/** What of `pokedex` is missing from the game, or has no shiny in it, as of `now`. */
export function availabilityOf(
  pokedex: Readonly<Record<string, Pokemon>>,
  {
    pvpoke,
    checklist,
    forms,
  }: { pvpoke: readonly PvPokeEntry[]; checklist: readonly ChecklistShiny[]; forms: readonly Artwork[] },
  now: Date,
): Availability {
  const released = releasedOf(pvpoke);
  const shinies = shiniesOf(checklist, forms, now);
  const unreleased: string[] = [];
  const shinyless: string[] = [];

  for (const { region, pokemon } of Object.values(pokedex).flatMap((species) => species.parts)) {
    const key = keyOf(pokemon.dex, region);
    const name = String(pokemon);

    if (shinies.has(key)) {
      continue;
    }

    (released.has(key) || IN_GAME.includes(name) ? shinyless : unreleased).push(name);
  }

  return { unreleased, shinyless };
}

/**
 * What `next` takes back: each Pokémon `previous` had in the game that it does not, and each with a shiny that it says
 * has none. The game does neither, so any at all is a list that has gone wrong or changed its layout.
 */
export function withdrawn(previous: Availability, next: Availability): string[] {
  const shinyless = [...previous.unreleased, ...previous.shinyless];

  return [
    ...next.unreleased.filter((name) => !previous.unreleased.includes(name)),
    ...next.shinyless.filter((name) => !shinyless.includes(name)),
  ];
}
