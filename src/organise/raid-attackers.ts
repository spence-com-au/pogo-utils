/**
 * The raid attackers: the Pokémon worth having several of for raids, a handful for each type a raid boss can be weak
 * to. `meta.ts` counts them as meta-relevant beside PvPoke's top 50 of each league. No boss is weak to Normal.
 *
 * Kept by hand, and there to be corrected: nothing vends it, and a new Mega, a move rebalance or a better idea of what
 * is worth keeping changes it here. The first draft was worked out on 2026-12-30 from the raw game master, over every
 * Pokémon PvPoke's lists as released. Each was given its best fast move and charged move of the type, Elite TM moves
 * and mega moves included, at level 50 with perfect IVs. It was ranked by the damage those do a second against a boss
 * weak to the type, by their raid power, duration and energy, with the same-type bonus and a Shadow's 1.2, and to a
 * lesser degree by the damage done before fainting. The best few Megas, Shadows and others of each type were kept, less
 * Deoxys, which does more damage a second than any but faints too soon for it.
 *
 * To add one, put it under a type it is best at, named as `data/game-master.json` spells its species and form. One
 * entry is enough for a Pokémon that is good at several types, since the type only keeps the list in order. A listed
 * Pokémon covers what evolves into it and a Mega covers the form it Mega Evolves from, so neither needs an entry of its
 * own, but a Shadow does. `meta.test.ts` fails on a name the game master does not have.
 */

/** One Pokémon worth having several of. */
export interface RaidAttacker {
  /** As `Form.species` has it. A Mega or a Primal goes by its own name: `Mega Rayquaza`, `Primal Kyogre`. */
  species: string;

  /** As `Form.form` has it, left out for the ordinary form. */
  form?: string;

  shadow?: true;
}

/** Every raid attacker, by type: the Megas and Primals first, then the Shadows, then the rest. */
export const RAID_ATTACKERS: Readonly<Record<string, readonly RaidAttacker[]>> = {
  Bug: [
    { species: 'Mega Beedrill' },
    { species: 'Mega Heracross' },
    { species: 'Mega Pinsir' },
    { species: 'Mega Scizor' },
    { species: 'Pinsir', shadow: true },
    { species: 'Scizor', shadow: true },
    { species: 'Vikavolt', shadow: true },
    { species: 'Pheromosa' },
    { species: 'Volcarona' },
  ],
  Dark: [
    { species: 'Mega Absol' },
    { species: 'Mega Houndoom' },
    { species: 'Mega Tyranitar' },
    { species: 'Darkrai', shadow: true },
    { species: 'Hydreigon', shadow: true },
    { species: 'Tyranitar', shadow: true },
    { species: 'Darkrai' },
    { species: 'Hydreigon' },
    { species: 'Kingambit' },
  ],
  Dragon: [
    { species: 'Mega Dragonite' },
    { species: 'Mega Garchomp' },
    { species: 'Mega Rayquaza' },
    { species: 'Mega Salamence' },
    { species: 'Dragonite', shadow: true },
    { species: 'Garchomp', shadow: true },
    { species: 'Haxorus', shadow: true },
    { species: 'Palkia', shadow: true },
    { species: 'Salamence', shadow: true },
    { species: 'Dialga', form: 'Origin' },
    { species: 'Eternatus' },
    { species: 'Palkia', form: 'Origin' },
  ],
  Electric: [
    { species: 'Mega Manectric' },
    { species: 'Mega Raichu Y' },
    { species: 'Electivire', shadow: true },
    { species: 'Raikou', shadow: true },
    { species: 'Zekrom', shadow: true },
    { species: 'Regieleki' },
    { species: 'Thundurus', form: 'Therian' },
    { species: 'Xurkitree' },
    { species: 'Zekrom' },
    { species: 'Zeraora' },
  ],
  Fairy: [
    { species: 'Mega Clefable' },
    { species: 'Mega Gardevoir' },
    { species: 'Gardevoir', shadow: true },
    { species: 'Granbull', shadow: true },
    { species: 'Enamorus', form: 'Incarnate' },
    { species: 'Tapu Koko' },
    { species: 'Tapu Lele' },
    { species: 'Xerneas' },
  ],
  Fighting: [
    { species: 'Mega Blaziken' },
    { species: 'Mega Gallade' },
    { species: 'Mega Lucario' },
    { species: 'Mega Mewtwo X' },
    { species: 'Blaziken', shadow: true },
    { species: 'Conkeldurr', shadow: true },
    { species: 'Gallade', shadow: true },
    { species: 'Machamp', shadow: true },
    { species: 'Keldeo', form: 'Resolute' },
    { species: 'Terrakion' },
  ],
  Fire: [
    { species: 'Mega Charizard Y' },
    { species: 'Mega Delphox' },
    { species: 'Darmanitan', form: 'Standard', shadow: true },
    { species: 'Heatran', shadow: true },
    { species: 'Reshiram', shadow: true },
    { species: 'Blacephalon' },
    { species: 'Heatran' },
    { species: 'Reshiram' },
  ],
  Flying: [
    { species: 'Mega Staraptor' },
    { species: 'Moltres', shadow: true },
    { species: 'Staraptor', shadow: true },
    { species: 'Toucannon', shadow: true },
    { species: 'Moltres' },
    { species: 'Rayquaza' },
    { species: 'Yveltal' },
  ],
  Ghost: [
    { species: 'Mega Banette' },
    { species: 'Mega Chandelure' },
    { species: 'Mega Gengar' },
    { species: 'Chandelure', shadow: true },
    { species: 'Gengar', shadow: true },
    { species: 'Dragapult' },
    { species: 'Giratina', form: 'Origin' },
    { species: 'Lunala' },
    { species: 'Necrozma', form: 'Dawn Wings' },
  ],
  Grass: [
    { species: 'Mega Chesnaught' },
    { species: 'Mega Sceptile' },
    { species: 'Mega Venusaur' },
    { species: 'Chesnaught', shadow: true },
    { species: 'Sceptile', shadow: true },
    { species: 'Tangrowth', shadow: true },
    { species: 'Kartana' },
    { species: 'Rillaboom' },
    { species: 'Shaymin', form: 'Sky' },
    { species: 'Zarude' },
  ],
  Ground: [
    { species: 'Primal Groudon' },
    { species: 'Excadrill', shadow: true },
    { species: 'Groudon', shadow: true },
    { species: 'Landorus', form: 'Incarnate', shadow: true },
    { species: 'Excadrill' },
    { species: 'Landorus', form: 'Therian' },
  ],
  Ice: [
    { species: 'Mega Froslass' },
    { species: 'Mega Glalie' },
    { species: 'Mamoswine', shadow: true },
    { species: 'Weavile', shadow: true },
    { species: 'Baxcalibur' },
    { species: 'Darmanitan', form: 'Galarian Standard' },
    { species: 'Kyurem', form: 'Black' },
    { species: 'Kyurem', form: 'White' },
    { species: 'Mamoswine' },
  ],
  Poison: [
    { species: 'Mega Victreebel' },
    { species: 'Muk', form: 'Alola', shadow: true },
    { species: 'Toxicroak', shadow: true },
    { species: 'Naganadel' },
    { species: 'Nihilego' },
    { species: 'Roserade' },
  ],
  Psychic: [
    { species: 'Mega Alakazam' },
    { species: 'Mega Latios' },
    { species: 'Mega Mewtwo Y' },
    { species: 'Alakazam', shadow: true },
    { species: 'Latios', shadow: true },
    { species: 'Mewtwo', shadow: true },
    { species: 'Hoopa', form: 'Unbound' },
    { species: 'Mewtwo' },
  ],
  Rock: [
    { species: 'Mega Aerodactyl' },
    { species: 'Mega Diancie' },
    { species: 'Gigalith', shadow: true },
    { species: 'Rampardos', shadow: true },
    { species: 'Rhyperior', shadow: true },
    { species: 'Tyrantrum', shadow: true },
    { species: 'Gigalith' },
    { species: 'Glimmora' },
    { species: 'Rampardos' },
    { species: 'Rhyperior' },
  ],
  Steel: [
    { species: 'Mega Metagross' },
    { species: 'Dialga', shadow: true },
    { species: 'Metagross', shadow: true },
    { species: 'Metagross' },
    { species: 'Necrozma', form: 'Dusk Mane' },
    { species: 'Tinkaton' },
    { species: 'Zacian', form: 'Crowned Sword' },
    { species: 'Zamazenta', form: 'Crowned Shield' },
  ],
  Water: [
    { species: 'Mega Greninja' },
    { species: 'Mega Starmie' },
    { species: 'Mega Swampert' },
    { species: 'Primal Kyogre' },
    { species: 'Greninja', shadow: true },
    { species: 'Kingler', shadow: true },
    { species: 'Kyogre', shadow: true },
    { species: 'Swampert', shadow: true },
    { species: 'Inteleon' },
    { species: 'Kyogre' },
  ],
};
