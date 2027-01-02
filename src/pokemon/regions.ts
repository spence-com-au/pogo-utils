/**
 * The regions a species can wear a variant of, and which of them a form is from. They are kept out of the Pokédex,
 * which names a species' variants by them, because `scripts/vend-game-master.mts` needs a form's region too, and the
 * Pokédex reads a file that script writes.
 */

import { fold } from './names.ts';

/** The regions a species can wear a variant of, valued at the adjective the games call that variant. */
export const ALOLA = 'Alolan';
export const GALAR = 'Galarian';
export const HISUI = 'Hisuian';
export const PALDEA = 'Paldean';

/**
 * The adjective of each region a species can wear a variant of, by the name in-game search gives the region. The Search
 * page reads a form's region and names its variant from this one list.
 */
export const VARIANT_REGIONS: Readonly<Record<string, string>> = {
  alola: ALOLA,
  galar: GALAR,
  hisui: HISUI,
  paldea: PALDEA,
};

const REGIONS = Object.keys(VARIANT_REGIONS);

/** Each form name's region, worked out the first time it is asked, since a search asks it of every Pokémon. */
const REGION_BY_FORM = new Map<string, string | null>();

/** A regional form's region, from a form name such as `Galarian Zen` or `Paldea Aqua`. */
export function regionOf(form: string | null): string | null {
  const name = form ?? '';
  let region = REGION_BY_FORM.get(name);

  if (region === undefined) {
    region = REGIONS.find((one) => fold(name).startsWith(one)) ?? null;
    REGION_BY_FORM.set(name, region);
  }

  return region;
}

/**
 * A form's name with the adjective of its region in place of the noun, as `Alolan` and `Paldean Aqua`. The game master
 * names a form by either, as `Alola` and `Galarian`.
 */
export function withAdjective(form: string): string {
  const region = regionOf(form);

  return region === null ? form : form.replace(/^\S+/, VARIANT_REGIONS[region] ?? region);
}

/** The names a form is found by: its own, but for a regional form, found by its region's noun and by its adjective. */
export function spellingsOf(form: string): string[] {
  const region = regionOf(form);

  return region === null ? [form] : [form.replace(/^\S+/, region), withAdjective(form)];
}
