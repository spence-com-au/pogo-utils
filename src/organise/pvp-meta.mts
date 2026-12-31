/**
 * The Pokémon PvPoke ranks highest in GO Battle League's open leagues, in the game master's own terms, worked out for
 * `scripts/vend-meta.mts` to write to `pvp-meta.json`, which `meta.ts` reads.
 *
 * PvPoke has one id for a species, its form and whether it is a Shadow: `ninetales_alolan_shadow`. The id is matched to
 * a form by the dex number, stats and types PvPoke gives it. Where several forms share all three, the id says which, as
 * `keldeo_resolute` does. Where it says nothing, it is all of them: `florges` is Florges in every colour, and
 * `lugia_shadow` the Apex Lugia as well. A form taken only in battle is no Pokémon's in storage, so it is left out, and
 * a costume is the form under it, except where its stats are its own, as Armored Mewtwo's are.
 */

import { byCodeUnit } from '../code-unit.ts';
import { takersOf, type Form, type GameData } from '../core/game-master.mts';
import type { PvPokeSpecies } from '../core/pvpoke.mts';
import { megaOf, sharesStats, type Ranking } from '../tools/battle/meta.mts';

/** How many of each league's rankings count as its meta. */
const TOP = 50;

/** One Pokémon of a list `meta.ts` reads. A Mega is listed as the form that Mega Evolves into it. */
export interface Listing {
  dex: number;

  /** As `Form.form` has it: `Alola`, null for the ordinary form, or `A` for the costume Armored Mewtwo is. */
  form: string | null;

  shadow: boolean;
}

/** PvPoke's rankings of each league, by the league's name. */
type Rankings = Readonly<Record<string, readonly Pick<Ranking, 'speciesId'>[]>>;

const spelt = (words: string) => words.toLowerCase().replaceAll(' ', '_');

/** The forms a species of PvPoke's is, and none where the game master has nothing like it. */
function formsOf(data: GameData, species: PvPokeSpecies): Form[] {
  if (species.tags?.includes('mega')) {
    const mega = megaOf(data, species);

    return mega === undefined ? [] : takersOf(data, mega);
  }

  const types = species.types?.filter((type) => type !== 'none').sort();
  const alike = data.forms.filter(
    (form) => !form.battleOnly && sharesStats(form, species) && form.types.map(spelt).sort().join() === types?.join(),
  );
  const plain = alike.filter(({ costume }) => !costume);
  const forms = plain.length > 0 ? plain : alike;
  const named = forms.filter(({ form }) => form !== null && `${species.speciesId}_`.includes(`_${spelt(form)}_`));

  return named.length > 0 ? named : forms;
}

/**
 * The top `top` of every league, each Pokémon once however many leagues rank it, in dex order. A league that ranks
 * fewer, as one cut short or in another layout does, and an id that is no form in the game master are both thrown over:
 * leaving either out would drop Pokémon from the meta with nothing to say so.
 */
export function pvpMetaOf(
  data: GameData,
  { pokemon = [] }: { pokemon?: readonly PvPokeSpecies[] },
  rankings: Rankings,
  top = TOP,
): Listing[] {
  for (const [league, ranked] of Object.entries(rankings)) {
    const count = Array.isArray(ranked) ? ranked.length : 0;

    if (count < top) {
      throw new Error(`PvPoke ranks ${count} Pokémon in ${league} League, short of the ${top} taken`);
    }
  }

  const byId = new Map(pokemon.map((species) => [species.speciesId, species]));
  const ids = Object.values(rankings).flatMap((ranked) => ranked.slice(0, top).map(({ speciesId }) => speciesId));
  const listings = new Map<string, Listing>();
  const unmatched: string[] = [];

  for (const id of new Set(ids)) {
    const species = byId.get(id);
    const forms = species === undefined ? [] : formsOf(data, species);

    if (forms.length === 0) {
      unmatched.push(id);
    }

    for (const { dex, form } of forms) {
      const shadow = id.endsWith('_shadow');

      listings.set([dex, form, shadow].join('|'), { dex, form, shadow });
    }
  }

  if (unmatched.length > 0) {
    throw new Error(`PvPoke ranks ${unmatched.join(', ')}, which no form in the game master matches`);
  }

  return [...listings.values()].sort(
    (one, two) =>
      one.dex - two.dex || byCodeUnit(one.form ?? '', two.form ?? '') || Number(one.shadow) - Number(two.shadow),
  );
}
