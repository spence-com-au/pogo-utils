/**
 * What the game itself knows about every species, form and move, from its decoded game master and English string table.
 *
 * The tables and the arithmetic over them, which a browser runs as readily as Node. Where the tables come from is
 * `node/download.mts` for the CLIs, the vended `data/game-master.json` for the pages, and a frozen copy of it,
 * `src/testing/game-master.json`, for the tests.
 */

import { regionOf } from '../pokemon/regions.ts';
import { fold } from './ocr.mts';

/** The four bands the game records, each of which `src/search/terms.ts` has a search for. */
export type Size = 'XXL' | 'XL' | 'XS' | 'XXS';

export interface Form {
  dex: number;
  species: string;
  costume: boolean;
  types: string[];
  attack: number;
  defense: number;
  stamina: number;

  /**
   * Where the game draws the line between one size band and the next, in metres: the six `sizeSettings` bounds from
   * XXS's floor to XXL's ceiling, which a Pokémon the export gives no size is banded by. Null for the forms the game
   * master gives none.
   */
  heights: readonly [number, number, number, number, number, number] | null;

  /**
   * How far the form walks as a buddy for each candy, in kilometres: 1, 3, 5 or 20, the game master's
   * `kmBuddyDistance`, which `candykm` finds. Every form of a species shares one. Null for a form the game master gives
   * none, which no form lacked on 2026-12-09.
   */
  candyKm: number | null;

  /** `Alola`, `Paldea Aqua`, or null for the ordinary form. */
  form: string | null;

  /**
   * The file `pogo_assets` holds this form's artwork under, or null where it holds none — the only thing that
   * separates forms whose stats and types are identical.
   *
   * A null is a statement about the game rather than a gap in the data: the game master lists every form Niantic's
   * data knows where the directory holds the ones the game draws, so a form with no icon is one no artwork could ever
   * have narrowed.
   */
  icon: string | null;

  /**
   * The same artwork in the shiny colouring, or null where `pogo_assets` holds none — the three Copy 2019 clones of the
   * Kanto starters, which no shiny was ever drawn for. A form is matched against both, a shiny's colours being as far
   * from the ordinary icon as another form's are.
   */
  shiny: string | null;

  /**
   * Every move this form can hold: the ordinary pools, the elite ones a legacy Pokémon may carry, Rayquaza's
   * untradeable Dragon Ascent, the Frustration and Return a shadow or purified one has, and what a change into the form
   * hands over, as Black Kyurem's Freeze Shock, or a grant kept by hand where the game master records no change, as
   * Origin Forme Palkia's Spacial Rend. Reading a move against this rather than every move in the game is the
   * difference between choosing among three and among hundreds.
   */
  moves: readonly Move[];

  /**
   * The family this form's species sits in, which every form and species in an evolutionary line shares: `FAMILY_EEVEE`
   * for Eevee and every Eeveelution, every costume Eevee wears and every regional Jolteon. This is what the game's
   * `+<name>` phrase picks out — `+eevee` finds nine species in all — so it is the id the game master gives and not
   * the species' own.
   */
  family: string;

  /**
   * Every branch this form could evolve into, each with the target species and what settles the evolution: an item to
   * use, a trade that costs nothing to evolve after, and a buddy task the game gates it behind. Empty for a form the
   * game master records no branch for — a terminal evolution, as Vaporeon, and the costumed forms a species has no
   * branch of its own for.
   */
  evolutions: readonly Evolution[];

  /**
   * The `_NOEVOLVE` costumes the game lets this form evolve in all the same, named as `CostumeIcon.name` names them:
   * the game master's `allowNoevolveEvolution`, which gives Togetic `April 2020`, so a Togetic in that costume follows
   * the ordinary form's branches. Absent on every form the game master gives none.
   */
  allowNoEvolve?: readonly string[];

  /**
   * Which kind of Mega this is, by the number a stored Pokémon's `currentTempEvolution` names it by: 1 Mega, 2 Mega X,
   * 3 Mega Y and 4 Primal, so a Mewtwo at 3 is Mega Mewtwo Y. Absent on every form that is not a Mega.
   */
  tempEvolution?: number;

  /**
   * The charged move a Mega holds beside the two it was taught, which it always has: Mega Mewtwo Y's Future Sight+, the
   * game drawing it a third button. Absent on every other form, and on the 44 Megas the game master gives none.
   */
  megaMove?: string;

  /**
   * Every Mega and Primal the form can take, by the `tempEvolution` each is vended with: `[2, 3]` for Charizard's X and
   * Y. Not every form of a species with a Mega has one: the game master names none on Alolan Raichu, Galarian Slowbro
   * or Armored Mewtwo, where it names X and Y on the Goggles 2026 Charizard as on the ordinary one. Absent on every
   * form that takes none, and on every Mega.
   */
  tempEvolutions?: readonly number[];

  /**
   * Whether the species takes this form only in battle, as Minior's Meteor shell and Aegislash's Blade: what a change
   * of form mid-battle turns it into. The Pokédex draws one apart from the rest, under `BATTLE-ONLY FORM`. Absent on
   * every other form.
   */
  battleOnly?: true;

  /**
   * Whether the form fuses with another species, or is one fused already and can split again: Kyurem and its Black and
   * White forms, Necrozma and its Dusk Mane and Dawn Wings. What the game's `fusion` search finds, which the community
   * phrase list has as these and not the Zekrom or Solgaleo they fuse with. Absent on every other form.
   */
  fusion?: true;

  /**
   * Whether the form has no gender, as Porygon and Mew: the Pokédex draws it an empty ring where every other draws ♂,
   * ♀ or both. Absent on every other form, and on every Mega, which nothing reads it of.
   */
  genderless?: true;

  /**
   * The one gender the form comes in, `female` for Nidoran♀ and `male` for Tauros: the Pokédex draws that gender alone.
   * Absent on every form that has both or neither, and on every Mega.
   */
  onlyGender?: 'male' | 'female';

  /**
   * The game master's `pokemonClass`, which the game's `legendary`, `mythical` and `ultrabeast` searches follow. Every
   * form of a species shares it. Absent on every other species, and on every Mega.
   */
  pokemonClass?: PokemonClass;
}

/** What the game master's `pokemonClass` makes a species, as `Form.pokemonClass` names it. */
export type PokemonClass = 'legendary' | 'mythical' | 'ultraBeast';

export interface Move {
  name: string;
  fast: boolean;

  /**
   * Its type, where its name covers moves of several types and so cannot say: `Water` for Politoed's Weather Ball and
   * `Ice` for Abomasnow's. Every other move has none, being of the type `GameData.combat` gives its name.
   */
  type?: string;

  /**
   * In a form's `moves`, that no TM teaches it the move: an Elite TM move, the Frustration and Return a shadow or
   * purified one has, Rayquaza's Dragon Ascent, and what a change into the form hands over, as Crowned Sword Zacian's
   * Behemoth Blade. A move the form's TMs teach has none, and so does every move in `GameData.moves`.
   */
  special?: true;
}

/**
 * One branch a form could evolve into, named by the target species: Slowpoke's Slowbro or Slowking, Eevee's eight. The
 * game master records the requirement the game puts between a Pokémon and the branch — an item, a trade or a buddy
 * task — and these three carry it, each the one thing that answers an Evolution term.
 */
export interface Evolution {
  /** The target species' name, as `Form.species` spells it: `Slowking`, `Gengar`, `Espeon`. */
  species: string;

  /** Whether an evolution item is needed, as Slowking needs a King's Rock. */
  item: boolean;

  /** Whether the game frees the evolution of its candy cost once the Pokémon has been traded, as Haunter to Gengar. */
  trade: boolean;

  /** Whether a buddy task gates the evolution, as Eevee's Espeon and Umbreon are. */
  quest: boolean;

  /** The one gender the branch takes, as only a female Snorunt becomes Froslass. Absent on a branch either takes. */
  gender?: 'male' | 'female';

  /**
   * Whether the evolution costs no candy, as Zygarde's costs Zygarde Cells and Gimmighoul's Gimmighoul Coins alone.
   * Absent on every branch that costs candy, which is all but those.
   */
  noCandy?: true;
}

/**
 * A costume the game draws a species in, which the `costume` column names. Two kinds, one list: the game master's own
 * costume forms, flagged `isCostume` or named for a year, whose artwork is `pm25.fGOFEST_2026_CAP_RED.icon.png`, and
 * the older costumes the game master has no form for at all and `pogo_assets` draws as `pm25.cHOLIDAY_2016.icon.png` —
 * Pikachu's Santa hat, Ash's cap and 32 more of its own. Neither shows in the Pokédex, which is what keeps them out of
 * `form`.
 */
export interface CostumeIcon {
  dex: number;

  /** `Gofest 2026 Cap Red` for a form, as `Form.form` spells it; `Holiday 2016` for one the game master lacks. */
  name: string;

  /**
   * The form wearing it, as `Form.form` spells it, where the icon is of one other than the ordinary: `Galarian` for
   * Ponyta's `pm77.fGALARIAN.cGOFEST_2021_NOEVOLVE.icon.png`, and one of the four sizes for Pumpkaboo's.
   */
  form?: string;

  icon: string;
  shiny: string | null;

  /**
   * Whether the game lets a Pokémon in this costume evolve, read off the icon's name: `pm25.cHOLIDAY_2016.icon.png`
   * carries forward through evolution (the costume follows the base form's chain), `pm25.cJAN_2020_NOEVOLVE.icon.png`
   * does not — the `_NOEVOLVE` suffix is how the game draws the costume-worn variant that cannot evolve at all. A
   * costume name with both icons has both variants in the list, one per icon, so the judge can see both. Null
   * on a form-costume, whose own `evolutions` on the Form are authoritative — the base chain does not apply there.
   */
  evolves: boolean | null;
}

/** A move as trainer battles have it, which is not as raids do: Aqua Tail is 55 power here and 50 there. */
export interface CombatMove {
  type: string;
  power: number;

  /** What the move does to its user's energy: what a fast move gains, and what a charged move costs, as a negative. */
  energy: number;

  /**
   * How many half-second turns a fast move takes, from one to five: the game master's `durationTurns`, which counts the
   * turns after the first and is left out where there are none. A charged move is 1, its time being the minigame's.
   */
  turns: number;

  /**
   * The stat stages the move changes, and the chance it does: the game master's `buffs`. Absent where it changes none.
   */
  buffs?: Buffs;
}

/**
 * Stat stages a move moves, from −4 to +4, on its user (`own`) and on its target (`their`), each left out where it
 * stays put, and the chance that all of them happen at once: Ancient Power raises both of its user's by 1 a tenth of
 * the time, Close Combat drops its user's defense by 2 every time.
 */
export interface Buffs {
  chance: number;
  ownAttack?: number;
  ownDefense?: number;
  theirAttack?: number;
  theirDefense?: number;
}

/** Level 51 is a best buddy's; nothing is ever higher. */
export const MAX_LEVEL = 51;

/** The highest level a power-up reaches, since the one above it is only a best buddy's boost. */
export const MAX_POWERED = MAX_LEVEL - 1;

/**
 * What one power-up costs, by the whole level it is made at or half a level above, from 1 to 49. Up to 39 it takes
 * Candy and no Candy XL, and from 40 the other way round.
 */
export interface PowerUpCosts {
  stardust: number[];
  candy: number[];
  candyXl: number[];
}

/** What a kind of Pokémon pays for a power-up, as a multiple of the usual cost: 1.2 of each for a shadow. */
export interface CostMultiple {
  stardust: number;

  /** Of Candy XL too. */
  candy: number;
}

/** What a background shows: a place, on a location card, or an event's art, on a special background. */
export type Background = 'location' | 'special';

/** A costume as the export names it, by its number in the game's `Costume` enum. */
export interface Costume {
  /** As `CostumeIcon` spells the same costume off its icon: `JAN_2020_NOEVOLVE` is `Jan 2020`. */
  name: string;

  /** Whether a Pokémon wearing it can evolve, which `_NOEVOLVE` at the end of the enum's name says it cannot. */
  evolves: boolean;
}

export interface GameData {
  forms: Form[];
  costumeIcons: CostumeIcon[];

  /**
   * Every costume the game has, by the number the export names a Pokémon's costume by where its `formName` names none:
   * the older costumes, which the game master has no form for. Without it the number says only that some costume is
   * worn, and the reader has every costume the species has had to choose from.
   */
  costumes: Record<number, Costume>;

  moves: Move[];
  species: string[];

  /**
   * The icon of each species none of whose forms has artwork of its own, by dex number: Scatterbug's and Spewpa's
   * patterns are all named, and `pogo_assets` holds only the bare `pm664.icon.png` and `pm665.icon.png`. The Pokédex
   * draws it, and no form is given it, so nothing takes it for one form's picture.
   */
  speciesIcons: Record<number, string>;

  /**
   * The Gigantamax render of each species that has one, by dex number: `pm6.fGIGANTAMAX.icon.png` and its shiny. No
   * form of the game master's names it, since Gigantamax is a trait the export sets on a Pokémon rather than a form,
   * so only the artwork says which species have one. The Search page draws a Gigantamax Pokémon with it.
   */
  gigantamaxIcons: Record<number, { icon: string; shiny: string | null }>;

  /**
   * The female's picture wherever hers is one of its own, by the name of the ordinary one: `pm521.g2.icon.png` and its
   * shiny under Unfezant's `pm521.icon.png`. The Search page draws a female with it. Kept apart from the forms and
   * costumes, whose `icon` stays the one both genders share, since the battle tool matches the screen against that.
   */
  femaleIcons: Record<string, { icon: string; shiny: string | null }>;

  types: string[];

  /**
   * Every move's name by the number the game names it, which is what PGSharp's export names a Pokémon's moves by: the
   * `V0219_MOVE_QUICK_ATTACK` template's number against `Quick Attack`. A table of its own rather than a field on
   * `Move`, which the form pools repeat thousands of times over in the vended copy. Only `rowsOf`, turning the export
   * into rows for the pages, reads it.
   */
  moveNumbers: Record<number, string>;

  /**
   * Every move's type by the number the game names it, which its name cannot say: Weather Ball is five moves under one
   * name, `V0292_MOVE_WEATHER_BALL_FIRE` to `V0295_MOVE_WEATHER_BALL_WATER` and `V0352_MOVE_WEATHER_BALL_NORMAL`, each
   * of its own type, and Techno Blast, Aura Wheel and Multi-Attack are the same. `combat`, keyed by name, holds the
   * first of them.
   */
  moveTypes: Record<number, string>;

  /** The kind of every background the game has had, by the number the export names a Pokémon's background by. */
  backgrounds: Record<number, Background>;

  /**
   * Every background's name, by the same number, read off its name in the game's `LocationCard` enum: `MLB 15 2024`.
   * The game names none in its own text, and shows only the picture.
   */
  backgroundNames: Record<number, string>;

  /**
   * Every background's picture, by the same number, as the name `backgroundArt` in `pokedex/icons.ts` finds it by. Only
   * the backgrounds the game master lists have one.
   */
  backgroundImages: Record<number, string>;

  /**
   * Every background's effect, by the same number: the animation the game master's `vfxAddress` names, which the game
   * plays over the picture and `backgroundArt` draws a still of where it has one. Only special backgrounds have one.
   */
  backgroundEffects: Record<number, string>;

  /**
   * The backgrounds a trainer's profile can show, by number: the cards the game master gives `cardTreatment:
   * CROP_BLEED`, which `profilebackground` finds. `profileBackgroundsOf` in `node/protocol.mts` says how the game
   * showed it.
   */
  profileBackgrounds: number[];

  /**
   * Every Mega Evolution and Primal Reversion, each a form of its own and named as the game names it, `Mega Mewtwo Y`
   * and `Primal Kyogre`: its own stats and types, its base form's moves and its `megaMove`. Apart from `forms`, which
   * the export's Pokémon are named from, each in storage as its base form; a trainer battle fields them, in `Master
   * League: Mega`.
   */
  megas: Form[];

  /** Every level from 1 to `MAX_LEVEL` in half steps, against its CP multiplier. */
  cpm: [number, number][];

  /**
   * What powering a Pokémon up costs, `species` holding the ones with costs of their own by dex number, as Eternatus
   * has. `lucky` is of the Stardust alone, on top of `purified` for a Pokémon that is both.
   */
  powerUps: PowerUpCosts & {
    species: Record<number, PowerUpCosts>;
    shadow: CostMultiple;
    purified: CostMultiple;
    lucky: number;
  };

  /**
   * Every move's trainer-battle numbers, by its name. A table of its own rather than fields on `Move`, which the form
   * pools repeat 10,000 times over in the vended copy. A name that covers moves of several types has the first one's
   * type here, and `Move.type` says which of them a form has.
   */
  combat: Record<string, CombatMove>;

  /**
   * The name of every move with an Adventure Effect, the power a Pokémon holding it can use out on the map: Origin
   * Forme Dialga's Roar of Time pausing an Incense, Ice Burn slowing the target ring. Mega Mewtwo X and Y's mega moves
   * are here too. A list of its own rather than a field on `Move`, for the reason `combat` is.
   */
  adventure: string[];

  /** What a move of the first type multiplies its damage by against a Pokémon of the second, by type name. */
  effectiveness: Record<string, Record<string, number>>;
}

export interface IVs {
  attack: number;
  defense: number;
  stamina: number;
}

/** The CP the game shows for this form at these IVs and this CP multiplier. */
export function cpOf(form: Form, iv: IVs, multiplier: number): number {
  const a = form.attack + iv.attack;
  const d = form.defense + iv.defense;
  const s = form.stamina + iv.stamina;

  return Math.max(10, Math.floor((a * Math.sqrt(d) * Math.sqrt(s) * multiplier * multiplier) / 10));
}

/** What a move of `type` multiplies its damage by against a Pokémon of the `defender`'s types. */
export function effectiveness(data: Pick<GameData, 'effectiveness'>, type: string, defender: readonly string[]) {
  return defender.reduce((product, against) => product * (data.effectiveness[type]?.[against] ?? 1), 1);
}

/**
 * The forms that can Mega Evolve into a Mega, or revert to a Primal, less the ones in a costume: the ordinary Charizard
 * for Mega Charizard X, and not Alolan Raichu for Mega Raichu X.
 */
export const takersOf = ({ forms }: Pick<GameData, 'forms'>, { dex, tempEvolution = 0 }: Form): Form[] =>
  forms.filter((form) => form.dex === dex && !form.costume && form.tempEvolutions?.includes(tempEvolution));

/** `fielded`'s answer for each `GameData`, which is asked every frame. */
const FIELDED = new WeakMap<GameData, { forms: readonly Form[]; species: readonly string[] }>();

/**
 * Every form a trainer battle can field, and every name the HUD can give one: the game master's forms, and its Megas
 * and Primals beside them as species of their own, as the HUD names them, `Mega Mewtwo Y`.
 */
export function fielded(data: GameData): { forms: readonly Form[]; species: readonly string[] } {
  const known = FIELDED.get(data);

  if (known) {
    return known;
  }

  const made = {
    forms: [...data.forms, ...data.megas],
    species: [...data.species, ...data.megas.map((mega) => mega.species)],
  };

  FIELDED.set(data, made);

  return made;
}

/**
 * Every family the forms fall into, as the dex numbers of its species in order, each family placed by its first:
 * `[4, 5, 6]` is Charmander's and `[25, 26, 172]` Pikachu's. Every form of a species shares one family, so a species
 * is listed once however many forms it has.
 */
export function familiesOf(forms: readonly Pick<Form, 'dex' | 'family'>[]): number[][] {
  const byFamily = new Map<string, Set<number>>();

  for (const { dex, family } of forms) {
    byFamily.set(family, (byFamily.get(family) ?? new Set()).add(dex));
  }

  return [...byFamily.values()]
    .map((species) => [...species].sort((one, two) => one - two))
    .sort((one, two) => (one[0] ?? 0) - (two[0] ?? 0));
}

/** The species of each class, as dex numbers in order. Every form of a species shares its class. */
export function classesOf(forms: readonly Pick<Form, 'dex' | 'pokemonClass'>[]): Record<PokemonClass, number[]> {
  const inClass = (wanted: PokemonClass) =>
    [...new Set(forms.filter(({ pokemonClass }) => pokemonClass === wanted).map(({ dex }) => dex))].sort(
      (one, two) => one - two,
    );

  return { legendary: inClass('legendary'), mythical: inClass('mythical'), ultraBeast: inClass('ultraBeast') };
}

/**
 * A species and the region its forms are from, as `VARIANT_REGIONS` names it, or null for its forms from none: Galarian
 * Mr. Mime is `['Mr. Mime', 'galar']` and Kanto's `['Mr. Mime', null]`.
 */
export type Variant = [species: string, region: string | null];

/**
 * The families a regional form splits, each as its lines: the variants that evolve from or into one another. The game
 * gives both Mr. Mime one family, though only the Galarian one becomes Mr. Rime and only Kanto's comes from Mime Jr.,
 * so it is two lines.
 *
 * A family splits only where one variant of a species evolves into a species that another variant of it does not. Going
 * by the branches alone would also take apart the families the game master leaves an evolution out of, as it names none
 * into Kleavor or Shedinja.
 *
 * A vended branch names the species it leads to but not which form of it. That is taken to be the form from the same
 * region as the one evolving or, where the species has none from there, the form from no region. All 737 branches whose
 * form the game master of 2026-12-23 does name agree.
 */
export function linesOf(forms: readonly Pick<Form, 'species' | 'form' | 'family' | 'evolutions'>[]): Variant[][][] {
  const byFamily = new Map<string, { species: string; region: string | null; into: Set<string> }[]>();

  for (const { species, form, family, evolutions } of forms) {
    const region = regionOf(form);
    const kin = byFamily.get(family) ?? [];
    const variant = kin.find((one) => one.species === species && one.region === region);
    const into = evolutions.map((evolution) => evolution.species);

    if (variant === undefined) {
      byFamily.set(family, [...kin, { species, region, into: new Set(into) }]);
    } else {
      into.forEach((target) => variant.into.add(target));
    }
  }

  return [...byFamily.values()]
    .filter((kin) =>
      kin.some(({ species, into }) =>
        kin.some((other) => other.species === species && [...into].some((target) => !other.into.has(target))),
      ),
    )
    .map((kin) => {
      let lines = kin.map((variant) => [variant]);

      for (const variant of kin) {
        for (const target of variant.into) {
          const targets = kin.filter(({ species }) => species === target);
          const evolved = targets.find(({ region }) => region === variant.region) ?? targets.find((one) => !one.region);
          const joined = lines.filter((line) => line.some((one) => one === variant || one === evolved));

          lines = [...lines.filter((line) => !joined.includes(line)), joined.flat()];
        }
      }

      return lines.map((line) => line.map(({ species, region }): Variant => [species, region]));
    });
}

/** A family's name and the dex number of the species it is named after. */
export interface FamilyName {
  name: string;
  dex: number;
}

/** A name as the game master spells it in a family id: `Nidoran♀` as `nidoranfemale`, `Type: Null` as `typenull`. */
const idSpelling = (name: string) =>
  name
    .normalize('NFD')
    .replace('♀', 'female')
    .replace('♂', 'male')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/gu, '');

/**
 * Every family by its id, named after the species the id names: `FAMILY_PIKACHU` is Pikachu's, though Pichu evolves
 * into it, as the game's `+pikachu` reads. A family whose id names none of its species is named after the lowest dex
 * number in it.
 */
export function familyNames(forms: readonly Pick<Form, 'dex' | 'species' | 'family'>[]): Map<string, FamilyName> {
  const names = new Map<string, FamilyName>();

  for (const { dex, species, family } of forms) {
    const was = names.get(family);

    if (was === undefined || dex < was.dex) {
      names.set(family, { name: species, dex });
    }
  }

  for (const { dex, species, family } of forms) {
    if (idSpelling(family.replace(/^FAMILY_/u, '')) === idSpelling(species)) {
      names.set(family, { name: species, dex });
    }
  }

  return names;
}

/** The bands `Form.heights` bounds, smallest first, with no badge for the middle one. */
export const BANDS = ['XXS', 'XS', null, 'XL', 'XXL'] as const;

/**
 * Which of `BANDS` a height falls in by the form's bounds: 2, the middle band, is the ordinary size, which draws no
 * badge. -1 where the height is outside every band or the form has no bounds. A height on an edge goes to the smaller
 * band.
 *
 * The edges are compared as 32-bit floats, the precision the export writes a height in, so one written as
 * `Math.fround(1.2)`, which is 1.2000000476837158, sits on an edge of 1.2 rather than past it: the game finds a Pokémon
 * on the edge between XL and XXL under `xl` and not `xxl` (checked in the game on 2026-12-11, #1606).
 */
export function bandOf(form: Form, height: number): number {
  const heights = form.heights;

  if (!heights) {
    return -1;
  }

  const at = Math.fround(height);

  return BANDS.findIndex((_, index) => {
    const low = heights[index];
    const high = heights[index + 1];

    return low !== undefined && high !== undefined && at >= Math.fround(low) && at <= Math.fround(high);
  });
}

/**
 * Levenshtein distance over folded text, so case, accents and OCR's stray punctuation cost nothing. `within` measures
 * `a` against the nearest stretch of `b` rather than all of it, which costs nothing for what it leaves off either end:
 * `TIVE` is no distance within SUPER EFFECTIVE.
 *
 * An `m` for an `rn` is one edit rather than two, the font's `r` and `n` running together: the Pixel 8 Pro's HUD reads
 * Xerneas as `Xemeas`, which at two edits is too far from any species for its six letters.
 */
export function distance(a: string, b: string, within = false): number {
  const s = fold(a).replaceAll(' ', '');
  const t = fold(b).replaceAll(' ', '');
  let before: number[] = [];
  let previous = Array.from({ length: t.length + 1 }, (_, i) => (within ? 0 : i));

  for (let i = 1; i <= s.length; i++) {
    const current = [i];

    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      const merged =
        s[i - 1] === 'm' && t.slice(j - 2, j) === 'rn'
          ? (previous[j - 2] ?? Infinity) + 1
          : t[j - 1] === 'm' && s.slice(i - 2, i) === 'rn'
            ? (before[j - 1] ?? Infinity) + 1
            : Infinity;

      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost, merged));
    }

    before = previous;
    previous = current;
  }

  return within ? Math.min(...previous) : (previous[t.length] ?? 0);
}

/**
 * The candidate nearest to what OCR read, if it is near enough to be a misreading rather than a different word: a
 * quarter of the length, so `Pikachv` is Pikachu and `Sparky` is not Sparkling anything.
 */
export function closest<T>(text: string, candidates: readonly T[], name: (c: T) => string, slack = 0.25): T | null {
  const length = fold(text).replaceAll(' ', '').length;

  if (length < 3) {
    return null;
  }

  let best: T | null = null;
  let bestDistance = Infinity;

  for (const candidate of candidates) {
    const d = distance(text, name(candidate));

    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }

  return bestDistance <= Math.max(1, Math.floor(length * slack)) ? best : null;
}
