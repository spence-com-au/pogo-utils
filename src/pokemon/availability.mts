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
 *
 * A costume is answered for its shiny alone, by the checklist, since `pogo_assets` has a shiny picture of nearly every
 * one, Armored Mewtwo's among them, whether or not the shiny is ever out.
 */

import type { CostumeIcon, Form } from '../core/game-master.mts';
import type { PvPokeSpecies } from '../core/pvpoke.mts';
import { ordinaryIcon } from './pogo-assets.ts';
import type Pokemon from './pokemon.ts';
import { regionOf, VARIANT_REGIONS } from './regions.ts';

/**
 * What is missing, in dex order, each by the name `Pokemon` answers to once the dex is declared: `PHIONE`, or
 * `Hisuian ZORUA` for a regional variant. A Pokémon not yet in the game is not listed as shinyless as well.
 */
export interface Availability {
  unreleased: readonly string[];
  shinyless: readonly string[];

  /** The costumes with no shiny out, each by its `CostumeIcon.icon`: Armored Mewtwo's `pm150.fA.icon.png`. */
  shinylessCostumes: readonly string[];
}

/** As much of an entry in PvPoke's game master as is read. */
export type PvPokeEntry = Pick<PvPokeSpecies, 'dex' | 'released' | 'tags'>;

/** As much of a shiny on Leek Duck's checklist as is read. */
export interface ChecklistShiny {
  dex: number;

  /** The day it came or comes out, as `2027/01/05`. */
  released_date: string;

  /** The game's own name for its picture, less the `.icon.png`: `pm570` or `pm26.fALOLA`. */
  aa_fn: string;
}

/** Leek Duck's shiny checklist. */
export const CHECKLIST = 'https://leekduck.com/shiny/pms.json';

/** The shinies of `checklist` that are out on `now`, each from its day in UTC. */
export const outOn = (checklist: readonly ChecklistShiny[], now: Date) =>
  checklist.filter(({ released_date }) => Date.parse(released_date.replaceAll('/', '-')) <= now.getTime());

/** As much of a form in the game master as says whose picture a shiny is of. */
type Artwork = Pick<Form, 'costume' | 'form' | 'icon'>;

/** In the game, though PvPoke counts neither as released and neither has a shiny yet to say otherwise. */
const IN_GAME: readonly string[] = ['COSMOG', 'COSMOEM'];

const keyOf = (dex: number, region: string | null) => `${dex} ${region ?? ''}`;

/** The species and regional variants with a shiny in `out`, less any that only a costume, a Mega or a G-Max has. */
function shiniesOf(out: readonly ChecklistShiny[], forms: readonly Artwork[]): Set<string> {
  const plain = new Map(forms.flatMap((form) => (form.costume || form.icon === null ? [] : [[form.icon, form]])));

  return new Set(
    out.flatMap(({ dex, aa_fn }) => {
      const icon = `${aa_fn}.icon.png`;
      const region = regionOf(plain.get(icon)?.form ?? null);

      // A species can be on the checklist under a picture no form in the game master has, as Scatterbug is.
      return plain.has(icon) || icon === ordinaryIcon(dex)
        ? [keyOf(dex, region === null ? null : (VARIANT_REGIONS[region] ?? null))]
        : [];
    }),
  );
}

/** The costumes with none of the shinies in `out`. The checklist has Eevee's `cMay_2023` as `cMAY_2023`. */
function shinylessCostumesOf(out: readonly ChecklistShiny[], costumeIcons: readonly Pick<CostumeIcon, 'icon'>[]) {
  const shinies = new Set(out.map(({ aa_fn }) => `${aa_fn}.icon.png`.toLowerCase()));

  return costumeIcons.map(({ icon }) => icon).filter((icon) => !shinies.has(icon.toLowerCase()));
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
    costumeIcons,
  }: {
    pvpoke: readonly PvPokeEntry[];
    checklist: readonly ChecklistShiny[];
    forms: readonly Artwork[];
    costumeIcons: readonly Pick<CostumeIcon, 'icon'>[];
  },
  now: Date,
): Availability {
  const out = outOn(checklist, now);
  const released = releasedOf(pvpoke);
  const shinies = shiniesOf(out, forms);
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

  return { unreleased, shinyless, shinylessCostumes: shinylessCostumesOf(out, costumeIcons) };
}

/**
 * What `next` takes back: each Pokémon `previous` had in the game that it does not, and each with a shiny that it says
 * has none. The game does neither, so any at all is a list that has gone wrong or changed its layout. Costumes are left
 * out, since a new one is often in the game before its shiny and nothing here tells the two apart.
 */
export function withdrawn(
  previous: Omit<Availability, 'shinylessCostumes'>,
  next: Omit<Availability, 'shinylessCostumes'>,
): string[] {
  const shinyless = [...previous.unreleased, ...previous.shinyless];

  return [
    ...next.unreleased.filter((name) => !previous.unreleased.includes(name)),
    ...next.shinyless.filter((name) => !shinyless.includes(name)),
  ];
}
