/**
 * The game master's templates, read a pass at a time into the tables of `GameData`: the moves, the forms and their
 * Megas, the artwork each is drawn with, the type chart, the CP multipliers and the cost of powering up. Each pass
 * takes the templates, and the string table or the artwork's listing where it names things by them, and reaches nothing
 * else: `download.mts` fetches and caches what they read, and wires the passes together in `loadGameData`.
 */

import { titleise } from '../../pokemon/names.ts';
import { ordinaryIcon, shinyIcon } from '../../pokemon/pogo-assets.ts';
import {
  MAX_LEVEL,
  MAX_POWERED,
  type CombatMove,
  type CostumeIcon,
  type Evolution,
  type Form,
  type GameData,
  type Move,
  type PokemonClass,
  type PowerUpCosts,
} from '../game-master.mts';

/** A move as trainer battles have it, which a `COMBAT_` template holds. */
interface CombatTemplate {
  type: string;
  power?: number;
  energyDelta?: number;
  durationTurns?: number;
  vfxName?: string;
  buffs?: {
    buffActivationChance?: number;
    attackerAttackStatStageChange?: number;
    attackerDefenseStatStageChange?: number;
    targetAttackStatStageChange?: number;
    targetDefenseStatStageChange?: number;
  };
}

export interface Template {
  templateId: string;
  data: {
    pokemonSettings?: {
      pokemonId: string;
      type: string;
      type2?: string;
      stats: { baseAttack?: number; baseDefense?: number; baseStamina?: number };
      quickMoves?: string[];
      cinematicMoves?: string[];
      eliteQuickMove?: string[];
      eliteCinematicMove?: string[];
      nonTmCinematicMoves?: string[];
      shadow?: { shadowChargeMove?: string; purifiedChargeMove?: string };

      /** The family the species sits in, which every form shares with every other form in the same evolution line. */
      familyId?: string;

      /** How far the form walks as a buddy for each candy, in kilometres: 1, 3, 5 or 20. */
      kmBuddyDistance?: number;

      /** `POKEMON_CLASS_LEGENDARY`, `POKEMON_CLASS_MYTHIC` or `POKEMON_CLASS_ULTRA_BEAST`, and absent on the rest. */
      pokemonClass?: string;

      /**
       * Each evolution: the id of the target species, and what gates it where the game asks for more than candy. A mega
       * evolution is a branch too, where the `temporaryEvolution` names the kind and no `evolution` the target.
       */
      evolutionBranch?: {
        evolution?: string;
        evolutionItemRequirement?: string;
        noCandyCostViaTrade?: boolean;
        kmBuddyDistanceRequirement?: number;
        mustBeBuddy?: boolean;
        questDisplay?: { questRequirementTemplateId?: string }[];
        temporaryEvolution?: string;

        /** The candy the evolution costs, absent where it costs none, as Zygarde's costs Zygarde Cells alone. */
        candyCost?: number;

        /** `MALE` or `FEMALE` on a branch only that gender takes, as Snorunt's to Froslass is `FEMALE`. */
        genderRequirement?: 'MALE' | 'FEMALE';
      }[];

      /** The `_NOEVOLVE` costumes the form evolves in all the same, by the enum's name: `APRIL_2020_NOEVOLVE`. */
      allowNoevolveEvolution?: string[];

      /**
       * The form's name, or its number where it is too new for the names the dump was made with: `3362` for Zubat's
       * Halloween 2026 costume, the week it arrived.
       */
      form?: string | number;

      /**
       * The forms this one changes into, and the charged moves each change hands over: Kyurem's Freeze Shock. A change
       * that fuses with another species, or splits from one, names it in `componentPokemonSettings`: Zekrom on
       * Kyurem's change into its Black form, as `FUSE`, and on the Black form's change back, as `UNFUSE`.
       */
      formChange?: {
        availableForm: string[];
        moveReassignment?: { cinematicMoves?: { replacementMoves?: string[] }[] };
        componentPokemonSettings?: { pokedexId?: string; formChangeType?: string };
      }[];

      /** The change of form mid-battle, by the forms it turns into: Minior's `MINIOR_METEOR`, Cramorant's two. */
      ibfc?: { alternateForm?: string; AlternateForms?: string[] };

      /**
       * Each Mega Evolution or Primal Reversion, `TEMP_EVOLUTION_MEGA_Y` and the like, with its own stats and types,
       * and its mega move by the id of the `COMBAT_VM_MOVE_` template that holds it.
       */
      tempEvoOverrides?: {
        tempEvoId?: string;
        stats?: { baseAttack?: number; baseDefense?: number; baseStamina?: number };
        typeOverride1?: string;
        typeOverride2?: string;
        specialMove?: string;
      }[];
    };
    formSettings?: {
      pokemon: string;
      forms?: { form: string | number; isCostume?: boolean }[];
    };

    /** The move's type, and the animation it plays, which a mega move shares with the move it is a stronger copy of. */
    moveSettings?: { pokemonType?: string; vfxName?: string };

    /** A move's Adventure Effect, which only the moves that have one carry a template of. */
    nonCombatMoveSettings?: object;

    combatMove?: CombatTemplate;
    pokemonExtendedSettings?: {
      sizeSettings: {
        xxsLowerBound: number;
        xsLowerBound: number;
        mLowerBound: number;
        mUpperBound: number;
        xlUpperBound: number;
        xxlUpperBound: number;
      };
    };
    typeEffective?: { attackType: string; attackScalar: number[] };
    playerLevel?: { cpMultiplier: number[] };

    /**
     * What powering up costs, each list by the whole level from 1, but `xlCandyCost`, which starts at
     * `xlCandyMinPokemonLevel`. A species with costs of its own has a template for it beside the usual one.
     */
    pokemonUpgrades?: {
      stardustCost: number[];
      candyCost: number[];
      xlCandyCost: number[];
      xlCandyMinPokemonLevel: number;
      shadowStardustMultiplier: number;
      shadowCandyMultiplier: number;
      purifiedStardustMultiplier: number;
      purifiedCandyMultiplier: number;
    };

    luckyPokemonSettings?: { powerUpStardustDiscountPercent: number };

    /** How a form's wild spawns split between the genders, or `genderlessPercent` alone where it has none. */
    genderSettings?: { gender: { malePercent?: number; femalePercent?: number; genderlessPercent?: number } };

    /**
     * A background still in use, by its name in the `LocationCard` enum, its kind where the template states it, and
     * `CROP_BLEED` for one a trainer's profile can show.
     */
    locationCardSettings?: {
      locationCard: string;
      cardType?: string;
      cardTreatment?: string;
      imageUrl?: string;
      vfxAddress?: string;
    };
  };
}

/**
 * The order of `typeEffective.attackScalar`, which is the game's `PokemonType` enum from `NORMAL` = 1. The templates
 * themselves come alphabetically and name only the attacking type, so nothing in the game master states it.
 */
const SCALAR_ORDER = [
  'NORMAL',
  'FIGHTING',
  'FLYING',
  'POISON',
  'GROUND',
  'ROCK',
  'BUG',
  'GHOST',
  'STEEL',
  'FIRE',
  'WATER',
  'GRASS',
  'ELECTRIC',
  'PSYCHIC',
  'ICE',
  'DRAGON',
  'DARK',
  'FAIRY',
];

/**
 * The game master's `pokemonClass` values by what `Form.pokemonClass` calls them. A value not here is vended as no
 * class, and `pokedex.test.ts` then fails on whatever species it was given to.
 */
const CLASSES: Record<string, PokemonClass> = {
  POKEMON_CLASS_LEGENDARY: 'legendary',
  POKEMON_CLASS_MYTHIC: 'mythical',
  POKEMON_CLASS_ULTRA_BEAST: 'ultraBeast',
};

/** What a form has to be called to be the species' ordinary one, which decides its display name and its icon alike. */
const ORDINARY = /(^|_)NORMAL$/;

/**
 * A form named for the year of the event that handed it out, as `CHARMANDER_GOGGLES_2026` and
 * `PIKACHU_GOFEST_2024_MTIARA` are, which the game counts as a costume whether or not the game master says `isCostume`.
 *
 * Checked in the game on 2026-12-11 (#1606): `costume` found 2,254 where `isCostume` alone gave 2,116, the 138 between
 * them every Goggles 2026 Charmander and Charizard, Swim 2025 Psyduck and Copy 2019 Pikachu held, four forms the game
 * master lists without the flag. No field of theirs sets them apart from a regional form, but the name does: of the
 * game master's 1,482 forms that day, 106 were named for a year, 98 of them with `isCostume` and eight without — the
 * four, and the Goggles 2026 Charmeleon and Copy 2019 Venusaur, Charizard and Blastoise, which the account holds none
 * of. The 18 costumes named for no year, as `MEWTWO_A` and `PIKACHU_DOCTOR`, all carry the flag.
 */
const EVENT_YEAR = /_20\d\d(_|$)/;

/**
 * The charged moves a form gains with the change into it where no `formChange` says so, by the form's name. The game
 * master gives Origin Forme Dialga and Palkia the Altered Forme's pools and no change into either, but they hold Roar
 * of Time and Spacial Rend: a Pixel 8 Pro showed Palkia's, and PvPoke's `dialga_origin` and `palkia_origin` list both.
 */
const GRANTED: Record<string, string[]> = {
  DIALGA_ORIGIN: ['ROAR_OF_TIME'],
  PALKIA_ORIGIN: ['SPACIAL_REND'],
};

/**
 * How the game names each kind of temporary evolution, by its `tempEvoId`. The number is the one its name has in the
 * string table, `pokemon_name_0150_0003` being Mega Mewtwo Y: the game's own enum, which the game master never states,
 * any more than it states `SCALAR_ORDER`, and the `tempEvolution` a Mega is vended with. The name is for a Mega the
 * table does not name yet, as 13 of the 63 went unnamed on 2026-11-10, and is how it names every one of the 50 it does.
 */
const TEMPORARY: Record<string, { number: string; name: (species: string) => string }> = {
  TEMP_EVOLUTION_MEGA: { number: '0001', name: (species) => `Mega ${species}` },
  TEMP_EVOLUTION_MEGA_X: { number: '0002', name: (species) => `Mega ${species} X` },
  TEMP_EVOLUTION_MEGA_Y: { number: '0003', name: (species) => `Mega ${species} Y` },
  TEMP_EVOLUTION_PRIMAL: { number: '0004', name: (species) => `Primal ${species}` },
};

/**
 * Which file holds a form's artwork, or null where the directory holds none.
 *
 * The name is the form's own rather than a number: `assetBundleValue` is not how these assets are named and is not even
 * unique, Zygarde's 50% and Complete 50% both carrying `1`. Two candidates for a named form, the species prefix being
 * kept for some and dropped for others with nothing in the game master saying which. Measured over 1,352 non-costume
 * forms, 262 resolve trimmed and 34 full, and **none resolve both ways**, so asking the index settles it.
 *
 * The bare `pm{dex}.icon.png` is a third candidate and **only** for the ordinary form, 14 families' worth: no
 * `fNORMAL` exists for Frillish, so its male would be the one member of its pair with no icon. Only the ordinary one,
 * because offered to `RAIKOU_S` it would hand two forms one signature — the indecision `assetBundleValue` caused. And
 * a fallback rather than a replacement, `GENESECT_NORMAL` having an `fNORMAL` and no bare name at all.
 */
function iconName(index: ReadonlySet<string>, dex: number, suffix: string, form: string | undefined): string | null {
  const named = form === undefined ? [] : [`pm${dex}.f${suffix}.icon.png`, `pm${dex}.f${form}.icon.png`];
  const ordinary = form === undefined || ORDINARY.test(suffix);
  const names = ordinary ? [...named, `pm${dex}.icon.png`] : named;

  return names.find((name) => index.has(name)) ?? null;
}

type PokemonSettings = NonNullable<Template['data']['pokemonSettings']>;

/** The English string table, which the download holds as one flat array of keys and values alternating. */
export function stringsOf(flat: string[]): Map<string, string> {
  const strings = new Map<string, string>();

  for (let i = 0; i + 1 < flat.length; i += 2) {
    strings.set(flat[i] ?? '', flat[i + 1] ?? '');
  }

  return strings;
}

/** The name the game gives a `POKEMON_TYPE_` value, or the one `titleise` makes of it where the table has none. */
export const typeNamer = (strings: ReadonlyMap<string, string>) => (type: string) => {
  const key = type.replace(/^POKEMON_TYPE_/, '').toLowerCase();

  return strings.get(`pokemon_type_${key}`) ?? titleise(key);
};

type TypeName = ReturnType<typeof typeNamer>;

/** The forms the game master marks as costumes, by the form as the form settings give it. */
export function costumeFormsOf(templates: Template[]): Set<string | number> {
  const costumes = new Set<string | number>();

  for (const { data } of templates) {
    for (const f of data.formSettings?.forms ?? []) {
      if (f.isCostume || (typeof f.form === 'string' && EVENT_YEAR.test(f.form))) {
        costumes.add(f.form);
      }
    }
  }

  return costumes;
}

/**
 * The moves whose id reads wrong as words, by that id, among those the game's text has no name for: it stops at
 * `move_name_0487`. Multi-Attack has an id for each type, `MULTI_ATTACK_FIRE`, as Techno Blast does under the one name
 * the text gives it.
 */
const MOVE_SPELLINGS: Record<string, string> = {
  PYROBALL: 'Pyro Ball',
  GULP_MISSILE_GULPING: 'Gulp Missile',
  GULP_MISSILE_GORGING: 'Gulp Missile',
  ...Object.fromEntries(SCALAR_ORDER.map((type) => [`MULTI_ATTACK_${type}`, 'Multi-Attack'])),
};

/** What the game calls the move of that number, or its id as words where the game's text does not name it. */
const moveNameOf = (strings: ReadonlyMap<string, string>, number: string | undefined, id: string) =>
  strings.get(`move_name_${number}`) ?? MOVE_SPELLINGS[id] ?? titleise(id.replace(/_FAST$/, ''));

/** Every move, and the ways to find one. */
interface Moves {
  moves: Move[];
  byId: Map<string, Move>;

  // The name and the type against the number the game gives the move, which the export names a Pokémon's moves by.
  moveNumbers: GameData['moveNumbers'];
  moveTypes: GameData['moveTypes'];

  // Each charged move by the animation it plays, the first-numbered where several share one: what names a mega move.
  animations: Map<string, Move>;
}

export function movesOf(templates: Template[], strings: ReadonlyMap<string, string>, typeName: TypeName): Moves {
  const moves: Move[] = [];
  const byId = new Map<string, Move>();
  const moveNumbers: GameData['moveNumbers'] = {};
  const moveTypes: GameData['moveTypes'] = {};
  const animations = new Map<string, Move>();
  const typed: { move: Move; type: string }[] = [];

  for (const { templateId, data } of templates) {
    // `movementId` is a name for most moves and a bare number for a few, so the template's own id is the one to read.
    const match = /^V(\d{4})_MOVE_(\w+)$/.exec(templateId);
    const id = match?.[2];

    if (!data.moveSettings || !match || id === undefined) {
      continue;
    }

    const fast = id.endsWith('_FAST');
    const move: Move = { name: moveNameOf(strings, match[1], id), fast };
    const { pokemonType, vfxName: animation } = data.moveSettings;

    moves.push(move);
    byId.set(id, move);
    moveNumbers[Number(match[1])] = move.name;

    if (pokemonType !== undefined) {
      const type = typeName(pokemonType);

      moveTypes[Number(match[1])] = type;
      typed.push({ move, type });
    }

    if (!fast && animation !== undefined && !animations.has(animation)) {
      animations.set(animation, move);
    }
  }

  // A name that covers moves of several types leaves each to say its own, which the form pools copy.
  for (const { move, type } of typed) {
    if (typed.some((other) => other.move.name === move.name && other.type !== type)) {
      move.type = type;
    }
  }

  return { moves, byId, moveNumbers, moveTypes, animations };
}

const combatOf = (
  typeName: TypeName,
  { type, power, energyDelta, durationTurns, buffs }: CombatTemplate,
): CombatMove => ({
  type: typeName(type),
  power: power ?? 0,
  energy: energyDelta ?? 0,
  turns: (durationTurns ?? 0) + 1,

  // Secret Sword carries an empty `buffs`, which changes nothing.
  ...(buffs?.buffActivationChance && {
    buffs: {
      chance: buffs.buffActivationChance,
      ownAttack: buffs.attackerAttackStatStageChange,
      ownDefense: buffs.attackerDefenseStatStageChange,
      theirAttack: buffs.targetAttackStatStageChange,
      theirDefense: buffs.targetDefenseStatStageChange,
    },
  }),
});

export function combatMovesOf(
  templates: Template[],
  strings: ReadonlyMap<string, string>,
  typeName: TypeName,
): GameData['combat'] {
  const combat: GameData['combat'] = {};

  for (const { templateId, data } of templates) {
    const match = /^COMBAT_V(\d{4})_MOVE_(\w+)$/.exec(templateId);
    const name = match && moveNameOf(strings, match[1], match[2] ?? '');

    // A name can be several templates — Blastoise's own 90-power Hydro Pump beside everyone's 130, Weather Ball once
    // per type — and the screen shows only the name, so the first-numbered stands for it: the ordinary move, or for a
    // move varying by type, its first type, `Move.type` saying which a form has. Splash and Transform have no power at
    // all rather than a power of 0.
    if (data.combatMove && name && !(name in combat)) {
      combat[name] = combatOf(typeName, data.combatMove);
    }
  }

  return combat;
}

/**
 * A mega move is a template of its own, `COMBAT_VM_MOVE_` and the id a Mega's `specialMove` names, with no name in the
 * string table: Mega Mewtwo Y's is Future Sight's animation at 130 power for 80 energy. It is named for the move whose
 * animation it plays, with the `+` the game gives Apex Lugia's Aeroblast+: `FUTURE SIGHT+` is what its button reads,
 * and how PvPoke names all 18 it lists. Each of the 19 shares its animation with exactly one charged move.
 *
 * Adds each one to `moves` and `combat` too, which hold the game master's other moves already.
 */
export function megaMovesOf(
  templates: Template[],
  animations: ReadonlyMap<string, Move>,
  moves: Move[],
  combat: GameData['combat'],
  typeName: TypeName,
): Map<string, Move> {
  const megaMoves = new Map<string, Move>();

  for (const { templateId, data } of templates) {
    const special = /^COMBAT_VM_MOVE_(\w+)$/.exec(templateId)?.[1];

    if (data.combatMove && special !== undefined) {
      const { vfxName = '' } = data.combatMove;
      const name = `${animations.get(vfxName)?.name ?? titleise(vfxName)}+`;
      const known = moves.find((m) => m.name === name);
      const move = known ?? { name, fast: false };

      if (!known) {
        moves.push(move);
      }

      combat[name] ??= combatOf(typeName, data.combatMove);
      megaMoves.set(special, move);
    }
  }

  return megaMoves;
}

/**
 * The moves with an Adventure Effect, which have a `NON_COMBAT_` template beside their others, numbered as the move is,
 * and a mega move has one under the mega move's own id: `NON_COMBAT_V0394_MOVE_ROAR_OF_TIME`, and Mega Mewtwo Y's
 * `NON_COMBAT_VM_MOVE_TEMP_EVOLUTION_MEGA_Y_V0150_POKEMON_MEWTWO`.
 */
export function adventureMovesOf(
  templates: Template[],
  moveNumbers: GameData['moveNumbers'],
  megaMoves: ReadonlyMap<string, Move>,
): Set<string> {
  const adventure = new Set<string>();

  for (const { templateId, data } of templates) {
    const number = /^NON_COMBAT_V(\d{4})_MOVE_/.exec(templateId)?.[1];
    const mega = /^NON_COMBAT_VM_MOVE_(\w+)$/.exec(templateId)?.[1];
    const name = number === undefined ? megaMoves.get(mega ?? '')?.name : moveNumbers[Number(number)];

    if (data.nonCombatMoveSettings && name !== undefined) {
      adventure.add(name);
    }
  }

  return adventure;
}

export function effectivenessOf(templates: Template[], typeName: TypeName): GameData['effectiveness'] {
  const effectiveness: GameData['effectiveness'] = {};

  for (const { data } of templates) {
    if (data.typeEffective) {
      const { attackType, attackScalar } = data.typeEffective;

      effectiveness[typeName(attackType)] = Object.fromEntries(
        SCALAR_ORDER.map((type, i) => [typeName(type), attackScalar[i] ?? 1]),
      );
    }
  }

  return effectiveness;
}

/**
 * What a change of form hands over, by the form changed into: Black Kyurem's Freeze Shock is in neither its pools nor
 * Kyurem's, only in the `moveReassignment` of the change from one to the other, which Kyurem's bare template and its
 * `_NORMAL` one both carry. Hence a set of the pool's moves, which also holds Keldeo's Sacred Sword only once.
 */
export function grantedMovesOf(templates: Template[]): Map<string, string[]> {
  const granted = new Map(Object.entries(GRANTED));

  for (const { data } of templates) {
    for (const change of data.pokemonSettings?.formChange ?? []) {
      const replacements = (change.moveReassignment?.cinematicMoves ?? []).flatMap((m) => m.replacementMoves ?? []);

      for (const form of change.availableForm) {
        granted.set(form, [...(granted.get(form) ?? []), ...replacements]);
      }
    }
  }

  return granted;
}

/**
 * A form's size bands, which are in a template of their own, named for the form's with `EXTENDED_` in front: every one
 * of them but Minior's eight Meteor forms has one.
 */
export function sizeBandsOf(templates: Template[]): Map<string, Form['heights']> {
  const heights = new Map<string, Form['heights']>();

  for (const { templateId, data } of templates) {
    const size = data.pokemonExtendedSettings?.sizeSettings;

    if (size) {
      heights.set(templateId.replace(/^EXTENDED_/, ''), [
        size.xxsLowerBound,
        size.xsLowerBound,
        size.mLowerBound,
        size.mUpperBound,
        size.xlUpperBound,
        size.xxlUpperBound,
      ]);
    }
  }

  return heights;
}

/**
 * The forms whose spawns are all of one gender, or all of none, a form's genders being on its `SPAWN_` template as its
 * sizes are.
 */
export const gendersOf = (templates: Template[]) =>
  new Map(
    templates.flatMap(({ templateId, data }) => {
      const { malePercent, femalePercent, genderlessPercent } = data.genderSettings?.gender ?? {};
      const only =
        genderlessPercent !== undefined
          ? 'none'
          : malePercent === 1
            ? 'male'
            : femalePercent === 1
              ? 'female'
              : undefined;

      return only === undefined ? [] : [[templateId.replace(/^SPAWN_/, ''), only] as const];
    }),
  );

/** The forms a species takes only in battle, which are named by the change into them, on its bare template. */
export const battleOnlyOf = (templates: Template[]) =>
  new Set(
    templates.flatMap(({ data }) => {
      const { alternateForm, AlternateForms = [] } = data.pokemonSettings?.ibfc ?? {};

      return alternateForm === undefined ? AlternateForms : [alternateForm, ...AlternateForms];
    }),
  );

/**
 * The species name a `pokemonId` has, for naming the target of an evolution branch: the branches hold the id —
 * `GENGAR`, `SLOWKING` — and the one with the display name is the species' own template.
 */
export function speciesNamesOf(templates: Template[], strings: ReadonlyMap<string, string>): Map<string, string> {
  const speciesName = new Map<string, string>();

  for (const { templateId, data } of templates) {
    const match = /^V(\d{4})_POKEMON_(.*)$/.exec(templateId);
    const settings = data.pokemonSettings;

    if (settings && match && !speciesName.has(settings.pokemonId)) {
      speciesName.set(settings.pokemonId, strings.get(`pokemon_name_${match[1]}`) ?? titleise(settings.pokemonId));
    }
  }

  return speciesName;
}

/** What `formsOf` reads a form's template against, each table made by a pass of its own over the game master. */
interface FormTables {
  index: ReadonlySet<string>;
  strings: ReadonlyMap<string, string>;
  typeName: TypeName;
  costumes: ReadonlySet<string | number>;
  byId: ReadonlyMap<string, Move>;
  megaMoves: ReadonlyMap<string, Move>;
  granted: ReadonlyMap<string, string[]>;
  heights: ReadonlyMap<string, Form['heights']>;
  genders: ReadonlyMap<string, 'male' | 'female' | 'none'>;
  battleOnly: ReadonlySet<string>;
  speciesName: ReadonlyMap<string, string>;
}

function evolutionsOf(
  branches: NonNullable<PokemonSettings['evolutionBranch']>,
  speciesName: ReadonlyMap<string, string>,
): Evolution[] {
  return branches.flatMap((branch): Evolution[] => {
    // A mega evolution lives in `evolutionBranch` too, with its `temporaryEvolution` kind and no `evolution`
    // target. The real evolutions are the ones with a target, and `tempEvoOverrides` already carries the Mega.
    if (branch.evolution === undefined) {
      return [];
    }

    return [
      {
        species: speciesName.get(branch.evolution) ?? titleise(branch.evolution),
        item: branch.evolutionItemRequirement !== undefined,
        trade: branch.noCandyCostViaTrade === true,

        // The game draws the branch with a buddy requirement — hearts, distance, time of day — as a task. The
        // quest template id is the game's own marker for it (`ESPEON_EVOLUTION_QUEST`), and `mustBeBuddy` covers
        // the branches that were quests before the template was given a name.
        quest: branch.questDisplay !== undefined || branch.mustBeBuddy === true,
        ...(branch.genderRequirement !== undefined && {
          gender: branch.genderRequirement === 'MALE' ? 'male' : 'female',
        }),
        ...(!branch.candyCost && { noCandy: true as const }),
      },
    ];
  });
}

/**
 * The Mega that `override` makes of `form`, the ordinary form it is one of the overrides of, which keeps that form's
 * moves and adds its mega move, where it has one. None where the game names no Mega for the override.
 */
function megaOf(
  override: NonNullable<PokemonSettings['tempEvoOverrides']>[number],
  settings: PokemonSettings,
  number: string,
  form: Form,
  { index, strings, typeName, megaMoves }: FormTables,
): Form | undefined {
  const { tempEvoId = '', stats, typeOverride1, typeOverride2, specialMove = '' } = override;
  const kind = TEMPORARY[tempEvoId];
  const species = kind && (strings.get(`pokemon_name_${number}_${kind.number}`) ?? kind.name(form.species));

  if (!kind || !species) {
    return undefined;
  }

  const kindName = tempEvoId.replace(/^TEMP_EVOLUTION_/, '');
  const artwork = iconName(index, form.dex, kindName, `${settings.pokemonId}_${kindName}`);
  const megaMove = megaMoves.get(specialMove);

  return {
    dex: form.dex,
    species,
    form: null,
    costume: false,
    icon: artwork,
    shiny: artwork !== null && index.has(shinyIcon(artwork)) ? shinyIcon(artwork) : null,
    types: [typeOverride1, typeOverride2].filter((t) => t !== undefined).map(typeName),
    attack: stats?.baseAttack ?? 0,
    defense: stats?.baseDefense ?? 0,
    stamina: stats?.baseStamina ?? 0,
    heights: null,
    candyKm: form.candyKm,
    moves: megaMove ? [...form.moves, megaMove] : form.moves,
    family: form.family,
    evolutions: [],
    shadowOnly: false,
    tempEvolution: Number(kind.number),
    ...(megaMove && { megaMove: megaMove.name }),
  };
}

/** Each form of each species, and each Mega its ordinary form has. */
export function formsOf(templates: Template[], tables: FormTables): { forms: Form[]; megas: Form[] } {
  const { index, strings, typeName, costumes, byId, granted, heights, genders, battleOnly, speciesName } = tables;
  const forms: Form[] = [];
  const megas: Form[] = [];
  const bare = new Map<number, Form>();

  for (const { templateId, data } of templates) {
    const settings = data.pokemonSettings;
    const match = /^V(\d{4})_POKEMON_(.*)$/.exec(templateId);

    if (!settings || !match) {
      continue;
    }

    // A form's template is named for it after the dex — `V0034_POKEMON_NIDOKING_NORMAL` holds `NIDOKING_NORMAL`, as all
    // 1,465 named ones in the dump do — so the template names a form that arrived as its number.
    const name = typeof settings.form === 'number' ? match[2] : settings.form;
    const dex = Number(match[1]);
    const { baseAttack = 0, baseDefense = 0, baseStamina = 0 } = settings.stats;
    const prefix = `${settings.pokemonId}_`;
    const suffix = name?.startsWith(prefix) ? name.slice(prefix.length) : (name ?? '');
    const icon = iconName(index, dex, suffix, name);
    const gender = genders.get(templateId);
    const shiny = icon === null ? null : shinyIcon(icon);

    // What a TM teaches the form, which is every move the game's `@special` leaves out.
    const taught = new Set([...(settings.quickMoves ?? []), ...(settings.cinematicMoves ?? [])]);

    // An override with no `tempEvoId` is no Mega: Hisuian Zorua's sets only how far off it stands as a raid boss, and
    // the Copy 2019 Blastoise's only its camera.
    const tempEvolutions = (settings.tempEvoOverrides ?? []).flatMap(({ tempEvoId = '' }) => {
      const kind = TEMPORARY[tempEvoId];

      return kind ? [Number(kind.number)] : [];
    });
    const form: Form = {
      dex,
      species: strings.get(`pokemon_name_${match[1]}`) ?? titleise(settings.pokemonId),

      // Nidoran's is `NIDORAN_NORMAL` under a `pokemonId` of `NIDORAN_FEMALE`, so the prefix test alone misses it. A
      // species with no forms at all, as Ogerpon is upstream, has nothing to test and is ordinary too.
      form: name === undefined || ORDINARY.test(suffix) ? null : titleise(suffix),

      // By the form as the form settings give it too, which is the number where the name is missing.
      costume: settings.form !== undefined && costumes.has(settings.form),
      icon,
      shiny: shiny !== null && index.has(shiny) ? shiny : null,
      types: [settings.type, settings.type2].filter((t) => t !== undefined).map(typeName),
      attack: baseAttack,
      defense: baseDefense,
      stamina: baseStamina,
      heights: heights.get(templateId) ?? null,
      candyKm: settings.kmBuddyDistance ?? null,

      // A handful of pool entries are bare numbers where every move template is named, so some do not resolve; the
      // reader falls back on the whole list when nothing in the pool fits, which is also what covers a move the game
      // has since dropped from the pool of a Pokémon still holding it.
      moves: [
        ...new Set([
          ...(settings.quickMoves ?? []),
          ...(settings.eliteQuickMove ?? []),
          ...(settings.cinematicMoves ?? []),
          ...(settings.eliteCinematicMove ?? []),
          ...(settings.nonTmCinematicMoves ?? []),
          ...[settings.shadow?.shadowChargeMove, settings.shadow?.purifiedChargeMove].filter((m) => m !== undefined),
          ...(granted.get(name ?? '') ?? []),
        ]),
      ].flatMap((id) => {
        const move = byId.get(id);

        return move === undefined ? [] : [taught.has(id) ? move : { ...move, special: true as const }];
      }),

      // The game master gives every species template a `familyId`, so a form without one is a species the dump has
      // dropped a field from. Keep the species' id as the fallback, since the form's own identity is more useful than
      // the empty string a search `+<name>` would read as nothing.
      family: settings.familyId ?? settings.pokemonId,
      evolutions: evolutionsOf(settings.evolutionBranch ?? [], speciesName),

      // Named as `costumesOf` names the enum's, so `APRIL_2020_NOEVOLVE` is the `April 2020` a costumed row wears.
      ...(settings.allowNoevolveEvolution !== undefined && {
        allowNoEvolve: settings.allowNoevolveEvolution.map((costume) => titleise(costume.replace(/_NOEVOLVE$/, ''))),
      }),

      // No field says a form exists only as a shadow. What says it is the move shadowing one teaches: Frustration on
      // every form that has a shadow at all but the two Apex forms, whose `shadowChargeMove` is their own Aeroblast+
      // and Sacred Fire+. `RAIKOU_S` and its kind keep Frustration, and nothing in the data says they are shadows.
      shadowOnly: (settings.shadow?.shadowChargeMove ?? 'FRUSTRATION') !== 'FRUSTRATION',
      ...(battleOnly.has(name ?? '') && { battleOnly: true }),

      // A fused form carries the change that splits it as surely as the unfused one carries the change that fuses it.
      ...(settings.formChange?.some((change) => change.componentPokemonSettings !== undefined) && { fusion: true }),
      ...(gender === 'none' ? { genderless: true } : gender !== undefined && { onlyGender: gender }),
      ...(settings.pokemonClass !== undefined &&
        settings.pokemonClass in CLASSES && { pokemonClass: CLASSES[settings.pokemonClass] }),
      ...(tempEvolutions.length > 0 && { tempEvolutions }),
    };

    // A Mega is the ordinary form's, whose bare template and `_NORMAL` one both carry it, as some costumes do too.
    for (const override of form.costume || form.form !== null ? [] : (settings.tempEvoOverrides ?? [])) {
      const mega = megaOf(override, settings, match[1] ?? '', form, tables);

      if (mega && !megas.some((known) => known.species === mega.species)) {
        megas.push(mega);
      }
    }

    // A species with forms is listed once bare and once per form, the bare entry repeating the `_NORMAL` one. Keep it
    // only for species that have nothing else.
    if (name === undefined) {
      bare.set(dex, form);
    } else {
      forms.push(form);
    }
  }

  for (const [dex, form] of bare) {
    if (!forms.some((f) => f.dex === dex)) {
      forms.push(form);
    }
  }

  return { forms, megas };
}

/**
 * The bare `pm{dex}.icon.png` of a species none of whose forms has artwork of its own, which `iconName` holds back from
 * a named form so that two forms never share one picture: Scatterbug's and Spewpa's 20 patterns are all named, and
 * `pogo_assets` holds a render of each species and none of a pattern. Kept apart from the forms so that the battle
 * tool, which tells forms apart by their artwork, is given none that would not, while the Pokédex has a picture.
 */
export function speciesIconsOf(forms: Form[], index: ReadonlySet<string>): Record<number, string> {
  const speciesIcons: Record<number, string> = {};

  for (const dex of new Set(forms.map((f) => f.dex))) {
    const own = forms.filter((f) => f.dex === dex && !f.costume);

    if (own.every((f) => f.icon === null) && index.has(ordinaryIcon(dex))) {
      speciesIcons[dex] = ordinaryIcon(dex);
    }
  }

  return speciesIcons;
}

const shinyOf = (index: ReadonlySet<string>, icon: string) => (index.has(shinyIcon(icon)) ? shinyIcon(icon) : null);

/** The listing's own spelling of each name by the name in lower case, since a few pictures of one look differ in it. */
const spellings = (index: ReadonlySet<string>) => new Map([...index].map((icon) => [icon.toLowerCase(), icon]));

/**
 * The game master's costumes and the ones only the artwork knows, as `CostumeIcon` describes. `_NOEVOLVE` is a second
 * icon for a costume the game also hands out unable to evolve, which the judge needs to tell `item`, `tradeevolve` and
 * `evolvequest` yes from no: a costume name with both icons has two entries here, one per icon. Form-costumes carry
 * their own `evolutions` on the Form, so their `evolves` is null — the judge reads the form's branches rather than the
 * base's.
 *
 * A name is matched and its shiny looked for whatever their capitals: Eevee's of May 2023 is `pm133.cMay_2023.icon.png`
 * beside `pm133.cMAY_2023.s.icon.png`.
 */
export function costumeIconsOf(forms: Form[], index: ReadonlySet<string>): CostumeIcon[] {
  const costumed: CostumeIcon[] = forms.flatMap((f) =>
    f.costume && f.form !== null && f.icon !== null
      ? [{ dex: f.dex, name: f.form, icon: f.icon, shiny: f.shiny, evolves: null }]
      : [],
  );

  const spelt = spellings(index);

  for (const icon of index) {
    const match = /^pm(\d+)(?:\.f([A-Z0-9_]+))?\.c([A-Z0-9_]+?)(_NOEVOLVE)?\.icon\.png$/i.exec(icon);

    if (match) {
      costumed.push({
        dex: Number(match[1]),
        name: titleise(match[3] ?? ''),
        ...(match[2] !== undefined && { form: titleise(match[2]) }),
        icon,
        shiny: spelt.get(shinyIcon(icon).toLowerCase()) ?? null,
        evolves: match[4] === undefined,
      });
    }
  }

  return costumed;
}

/** Gigantamax is no form in the game master, so the artwork is the only thing that says which species have it. */
export function gigantamaxIconsOf(index: ReadonlySet<string>): GameData['gigantamaxIcons'] {
  const gigantamaxIcons: GameData['gigantamaxIcons'] = {};

  for (const icon of index) {
    const match = /^pm(\d+)\.fGIGANTAMAX\.icon\.png$/.exec(icon);

    if (match) {
      gigantamaxIcons[Number(match[1])] = { icon, shiny: shinyOf(index, icon) };
    }
  }

  return gigantamaxIcons;
}

/**
 * The female's icon under the ordinary one's name, which is hers without the `.g2`. The ordinary one is looked for
 * whatever its capitals and named as the listing spells it, since Eevee's of May 2023 is `pm133.cMay_2023.icon.png`
 * beside the female's `pm133.cMAY_2023.g2.icon.png`.
 */
export function femaleIconsOf(index: ReadonlySet<string>): GameData['femaleIcons'] {
  const femaleIcons: GameData['femaleIcons'] = {};
  const spelt = spellings(index);

  for (const icon of index) {
    const ordinary = icon.endsWith('.g2.icon.png') ? spelt.get(icon.replace('.g2.', '.').toLowerCase()) : undefined;

    if (ordinary !== undefined) {
      femaleIcons[ordinary] = { icon, shiny: shinyOf(index, icon) };
    }
  }

  return femaleIcons;
}

/** The CP multiplier of every level and half level up to `MAX_LEVEL`. */
export function cpmOf(templates: Template[]): [number, number][] {
  const table = templates.find((t) => t.data.playerLevel)?.data.playerLevel?.cpMultiplier ?? [];
  const cpm: [number, number][] = [];

  for (let level = 1; level <= MAX_LEVEL; level++) {
    const here = table[level - 1];
    const next = table[level];

    if (here === undefined) {
      throw new Error(`the game master has no CP multiplier for level ${level}`);
    }

    cpm.push([level, here]);

    // A half level's multiplier is the root mean square of the two either side of it; the table only holds whole ones.
    if (level < MAX_LEVEL && next !== undefined) {
      cpm.push([level + 0.5, Math.sqrt((here * here + next * next) / 2)]);
    }
  }

  return cpm;
}

/** What powering up costs at each level, for a Pokémon of any species and for those with costs of their own. */
export function powerUpsOf(templates: Template[]): GameData['powerUps'] {
  const costs = new Map<string, Upgrades>();

  for (const { templateId, data } of templates) {
    if (data.pokemonUpgrades) {
      costs.set(templateId, data.pokemonUpgrades);
    }
  }

  const usual = costs.get('POKEMON_UPGRADE_SETTINGS');
  const lucky = templates.find((t) => t.data.luckyPokemonSettings)?.data.luckyPokemonSettings;

  if (!usual || !lucky) {
    throw new Error('the game master does not say what powering up costs');
  }

  return {
    ...costsOf(usual),
    species: Object.fromEntries(
      [...costs].flatMap(([templateId, own]) => {
        const dex = /^POKEMON_UPGRADE_OVERRIDE_SETTINGS_V(\d{4})_POKEMON_/.exec(templateId)?.[1];

        return dex === undefined ? [] : [[Number(dex), costsOf(own)]];
      }),
    ),
    shadow: { stardust: usual.shadowStardustMultiplier, candy: usual.shadowCandyMultiplier },
    purified: { stardust: usual.purifiedStardustMultiplier, candy: usual.purifiedCandyMultiplier },

    // What it takes off, for all that `Percent` says: 0.5 is half.
    lucky: 1 - lucky.powerUpStardustDiscountPercent,
  };
}

type Upgrades = NonNullable<Template['data']['pokemonUpgrades']>;

/** One template's costs, each by the whole level from 1 to the last a power-up can be made at. */
function costsOf({ stardustCost, candyCost, xlCandyCost, xlCandyMinPokemonLevel: xlFrom }: Upgrades): PowerUpCosts {
  const at = (cost: number | undefined, level: number, what: string) => {
    if (cost === undefined) {
      throw new Error(`the game master has no ${what} cost for level ${level}`);
    }

    return cost;
  };

  const levels = Array.from({ length: MAX_POWERED - 1 }, (_, index) => index + 1);

  return {
    stardust: levels.map((level) => at(stardustCost[level - 1], level, 'Stardust')),
    candy: levels.map((level) => at(candyCost[level - 1], level, 'Candy')),
    candyXl: levels.map((level) => (level < xlFrom ? 0 : at(xlCandyCost[level - xlFrom], level, 'Candy XL'))),
  };
}
