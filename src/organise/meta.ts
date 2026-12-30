/**
 * Which Pokémon are meta-relevant: worth keeping for GO Battle League or for raids. They are PvPoke's top 50 of each
 * open league, which `pnpm vend:meta` writes to `pvp-meta.json`, and the raid attackers kept by hand in
 * `raid-attackers.ts`.
 *
 * What a listed Pokémon covers beside itself:
 *
 * - Everything that can still evolve into it, form by form. Galarian Corsola is ranked and the ordinary one is not. A
 *   Pokémon whose costume cannot evolve is not covered that way.
 * - For a fused or crowned form, the form it is made from: ordinary Kyurem for White Kyurem.
 * - Its Shadows where the Shadow is listed, and no Shadow where it is not. A purified Pokémon is no Shadow.
 * - It in any costume, except one with stats of its own: Armored Mewtwo is listed apart from Mewtwo.
 *
 * It says nothing of a Pokémon's IVs.
 */

import type { Evolution, Form, GameData } from '../core/game-master.mts';
import { regionOf } from '../pokemon/regions.js';
import type { Row } from '../tools/inventory/snapshot.mts';
import { MADE_FORMS } from './made-forms.js';
import PVP_META from './pvp-meta.json' with { type: 'json' };
import type { Listing } from './pvp-meta.mts';
import { RAID_ATTACKERS, type RaidAttacker } from './raid-attackers.js';

/** The two lists a Pokémon is looked up in. A test passes its own, since the vended one follows PvPoke. */
interface Lists {
  pvp: readonly Listing[];
  raids: readonly RaidAttacker[];
}

const LISTS: Lists = { pvp: PVP_META, raids: Object.values(RAID_ATTACKERS).flat() };

/** The form a raid attacker is, and undefined for a name the game data does not have. */
export const formOf = (data: GameData, { species, form }: RaidAttacker): Form | undefined =>
  data.forms.find((one) => one.species === species && one.form === (form ?? null) && !one.costume);

const STATS = ['attack', 'defense', 'stamina'] as const;

const keyOf = (dex: number, form: string | null) => `${dex}|${form ?? ''}`;

/** Whether a Pokémon is meta-relevant, by the vended PvP meta and the raid attackers. */
export const metaOf = (data: GameData, { pvp, raids }: Lists = LISTS): ((row: Row) => boolean) => {
  const shadows = new Set<string>();
  const others = new Set<string>();

  for (const { dex, form, shadow } of pvp) {
    (shadow ? shadows : others).add(keyOf(dex, form));
  }

  for (const attacker of raids) {
    const form = formOf(data, attacker);

    if (form !== undefined) {
      (attacker.shadow ? shadows : others).add(keyOf(form.dex, form.form));
    }
  }

  const isListed = ({ dex, form }: Pick<Form, 'dex' | 'form'>, { shadow }: Row) =>
    (shadow ? shadows : others).has(keyOf(dex, form));
  const byKey = new Map(data.forms.map((form) => [keyOf(form.dex, form.form), form]));
  const bySpecies = new Map<string, Form[]>();

  for (const form of data.forms) {
    if (!form.costume) {
      bySpecies.set(form.species, [...(bySpecies.get(form.species) ?? []), form]);
    }
  }

  /**
   * The forms of `species` that `from` can evolve into, which a vended branch does not name. They are the ones of its
   * own region or, where the species has none from there, of no region, as `linesOf` has it, less any that `from`'s
   * species has as well: Burmy in its Plant Cloak becomes no Wormadam in another, and only a Dusk Rockruff the Dusk
   * Lycanroc. Zygarde evolves into other forms of its own.
   */
  const targetsOf = (from: Form, species: string): Form[] => {
    const forms = bySpecies.get(species) ?? [];
    const region = regionOf(from.form);
    const near = forms.filter((form) => regionOf(form.form) === region);
    const taken =
      species === from.species
        ? []
        : (bySpecies.get(from.species) ?? []).flatMap(({ form }) => (form === from.form ? [] : (form ?? [])));

    return (near.length > 0 ? near : forms.filter((form) => regionOf(form.form) === null)).filter(
      ({ form }) => form === null || !taken.includes(form),
    );
  };

  /**
   * Whether `row`, being `from` now, can become a listed Pokémon along `branches`. `seen` is for Zygarde, whose forms
   * lead back to one another.
   */
  const becomes = (row: Row, from: Form, branches: readonly Evolution[], seen: readonly Form[] = [from]): boolean =>
    branches
      .filter(({ gender }) => gender === undefined || row.gender === null || row.gender === gender)
      .flatMap(({ species }) => targetsOf(from, species))
      .some(
        (into) => !seen.includes(into) && (isListed(into, row) || becomes(row, into, into.evolutions, [...seen, into])),
      );

  /** The form the game master has the costume `row` wears as, where it is sure to be the one worn. */
  const costumedOf = ({ costume }: Row, { dex }: Form): Form | undefined =>
    costume?.length === 1 ? byKey.get(keyOf(dex, costume[0] ?? null)) : undefined;

  /**
   * The branches `row` can evolve along, its costume settling them where it wears one, as `evolvesBy` in
   * `search/judge.ts` reads it: a costume the game master has as a form has its own, and one the game numbers has the
   * ordinary form's or none, a few `_NOEVOLVE` ones being let through by the form. Where several costumes could be the
   * one worn, it is taken to be able to evolve.
   */
  const branchesOf = (row: Row, form: Form): readonly Evolution[] => {
    const [worn = null] = row.costume?.length === 1 ? row.costume : [];
    const stuck = row.costumeEvolves === false && !(worn !== null && form.allowNoEvolve?.includes(worn));

    return costumedOf(row, form)?.evolutions ?? (stuck ? [] : form.evolutions);
  };

  return (row) => {
    const form = row.dex === null || row.unknownForm ? undefined : byKey.get(keyOf(row.dex, row.form));

    if (form === undefined) {
      return false;
    }

    const made = MADE_FORMS[form.species] ?? [];
    const costumed = costumedOf(row, form);
    const isApart = costumed && STATS.some((stat) => costumed[stat] !== form[stat]);

    return (
      isListed(isApart ? costumed : form, row) ||
      becomes(row, form, branchesOf(row, form)) ||
      (!made.includes(form.form ?? '') && made.some((into) => isListed({ dex: form.dex, form: into }, row)))
    );
  };
};
