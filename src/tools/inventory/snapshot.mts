/**
 * PGSharp's `PGSStats.json` export turned into the rows the Search and Pokédex pages read, one per stored Pokémon. The
 * export is the account the game itself holds, decoded: every field is read straight off it, so the IVs, moves, form
 * and shininess are here exactly.
 *
 * Each row keeps the raw game IDs its fields were derived from beside it under `raw` — the species, form, move and
 * costume enums as the export states them — so a resolution that went wrong is visible and nothing from the export is
 * lost.
 *
 * This is a pure function of the export and the game master, whose `moveNumbers` name the moves: the loaders that read
 * the game master live apart, in `core/node/download.mts` and `core/browser/fetch.ts`, so the suite can hold the
 * conversion to a made-up export without a phone or a 23 MB game master. The export's 64-bit IDs — a Pokémon's own and
 * the IDs it names its tags by — arrive as strings, `JSON.parse` losing the low digits of a number that large, so
 * `parseSnapshot` below keeps them exact as strings, and taking them as strings is this function's contract.
 */

import {
  BANDS,
  bandOf,
  familyNames,
  type FamilyName,
  type Background,
  type Form,
  type GameData,
  type IVs,
  type Size,
} from '../../core/game-master.mts';
import { type Moves } from '../../core/moves.mts';
import { fold } from '../../core/ocr.mts';
import { fieldsOf } from '../../core/protobuf.mts';
import { validateSnapshot } from './schema.mts';

/** A Pokémon's `pokemonDisplay`, the enums the game draws it by. Null on an egg, which carries none. */
export interface Display {
  form: number;
  formName: string;
  costume: number;

  /** 1 male, 2 female, 3 genderless, 0 unset. */
  gender: number;

  shiny: boolean;

  /**
   * The game's `PokemonBadge` enum, which has one badge: 1 for a Best Buddy, which keeps it after another Pokémon takes
   * its place, and 0 for every other Pokémon. The user's export marks 10 of 13469 with it, the 10 Best Buddies its
   * `player.numBestBuddies` counts.
   */
  pokemonBadge: number;

  /** 0 none, 1 shadow, 2 purified. */
  alignment: number;

  /** 0 none, 1 Dynamax, 2 Gigantamax; 4 on the Crowned and Eternatus forms, which show no Max row. */
  breadModeEnum: number;

  /** How far it has levelled its Mega Evolution, null for one never Mega Evolved. */
  megaEvolutionLevel: { level: number } | null;

  /**
   * The Mega Evolution or Primal Reversion it took last, by the number a Mega's `tempEvolution` gives it, 0 for none.
   * The game leaves it set after the Mega Evolution ends: the user's export holds 81 Pokémon with one, a Beedrill's
   * from 2020 among them, and only the one its `account.tempEvolvedPokemonId` names was still Mega Evolved.
   */
  currentTempEvolution: number;

  /** When that Mega Evolution ends or ended, in milliseconds since 1970, which is what says whether it still holds. */
  temporaryEvolutionFinishMs: number;

  /** The background it shows, by its number in the game's `LocationCard` enum: null for none, as is 0, its unset. */
  locationCard: { locationCard: number } | null;
}

/** The fields this reads of one Pokémon in the export. `id` and `pokemonTagIds` are the 64-bit IDs kept as strings. */
export interface Mon {
  id: string;

  /** The species, which is its National Pokédex number. */
  pokemonId: number;

  nickname: string;
  cp: number;

  /**
   * The CP multiplier, in two parts: `additionalCpMultiplier` is what powering the Pokémon up has added, 0 for one
   * never powered up, and `cpMultiplier` is the rest. The level is the two together — the export stores a Pokémon the
   * user has tagged `Level 50` at `cpMultiplier` 0.597 (level 20 on its own) with the rest in `additionalCpMultiplier`,
   * and its CP comes out right only on the sum.
   */
  cpMultiplier: number;
  additionalCpMultiplier: number;

  /**
   * The IVs, with what Hyper Training has added already in them. The export also lists those points on their own,
   * under a `bonusStatLevel` this does not read: `bonusIndividualAttack`, `bonusIndividualDefense` and
   * `bonusIndividualStamina`, as the protocol package's `PokemonBonusStatLevelProto` names them. The user's export of
   * 2 December 2026 carries it on 439 Pokémon, all zero but a Rayquaza's Defence of 3, and that Rayquaza's IVs read
   * 15/15/15. A training raises a stat one point a task, to 15 at most, and cannot start on a Pokémon whose three are
   * all 15, so the Rayquaza's Defence was 12 and the 15 is the trained one. Its CP bears that out: 3835 at level 40 in
   * the export of 11 December 2026, which is what 15/15/15 gives, where 15/12/15 would give 3804 (#1481).
   */
  individualAttack: number;
  individualDefense: number;
  individualStamina: number;

  /** The maximum HP. */
  maxStamina: number;

  /** The fast move, then the first and second charged, a charged slot 0 where there is none. */
  move1: number;
  move2: number;
  move3: number;

  weightKg: number;
  heightM: number;

  /** 0 unset, 1 XXS, 2 XS, 3 normal, 4 XL, 5 XXL. */
  size: number;

  favorite: boolean;
  isLucky: boolean;
  isEgg: boolean;
  pokemonTagIds: string[];
  pokemonDisplay: Display | null;

  /** When it was caught, in milliseconds since 1970. */
  creationTimeMs: number;

  /** The ball it was caught in, by its number in the game's `Item` enum, as `BALLS` names them. */
  pokeball: number;

  /** When it was traded, 0 for one never traded. */
  tradedTimeMs: number;

  hatchedFromEgg: boolean;
  caughtInParty: boolean;

  /** The gym it is defending, empty when it is in none. */
  deployedFortId: string;

  /**
   * The Max moves it has unlocked, each by its kind and level 1 to 3, in no particular order, and empty for a Pokémon
   * that cannot Dynamax. Bread is Niantic's name for Dynamax. Two of the user's: an Eternatus with its attack at 3
   * carries `[{ moveType: 1, moveLevel: 3 }]` and nothing else, and a Blissey with its attack at 1 and the other two at
   * 3 lists types 1, 3 and 2 in that order.
   */
  breadMoves: readonly BreadMove[];

  /**
   * Whether it is in Hyper Training now, which is what the game's `hypertraining` search finds. The protocol package's
   * `PokemonProto` names it `is_actively_training`, and the account's `activeTrainingPokemon` is its list of the
   * Pokémon in training by id. Neither has been seen marking one: in the user's export of 2 December 2026 all 13,385
   * Pokémon are false and the list is empty, and starting a training takes a Bottle Cap.
   */
  isActivelyTraining: boolean;

  /**
   * Whether it carries the one tag the game makes itself, which Niantic's FAQ 5312 calls the Remote Trade tag. The
   * export keeps it apart from `pokemonTagIds`, but in-game search reads it as one more tag. Checked in the game on
   * 2026-12-11 (#1606), with 735 Pokémon marked and 1,251 carrying a tag of the reader's own, one of them both: `#`
   * found 1,985, and `#remote trade` and `#remote` each found the 735.
   */
  markedRemoteTradable: boolean;

  /**
   * The fields below are optional, and a row says null or empty for each one missing, or 0 for a count, rather than
   * guessing. The made-up exports the tests and the demo phone read leave them out on some Pokémon.
   */

  /**
   * How this Pokémon came into the account. `originDetailCase` is an enum the game stamps on every new catch, its inner
   * `originDetail` always null on the exports seen so far, and `ORIGINS` names its values. Null on a row the game left
   * blank — the schema check and the row converter both allow it.
   */
  originDetail?: { originDetailCase: number; originDetail?: unknown } | null;

  /**
   * Whether it was a reward for a stamp rally, `is_stamp_collection_reward` in the protocol package's `PokemonProto`.
   * The game sets no `originDetail` branch for one, so this is all that says how it was caught, as `ORIGINS` sets out.
   */
  isStampCollectionReward?: boolean;

  /**
   * The event badges a Pokémon was caught during, named by the game's own id — `community_day_snivy_event_name`,
   * `gofest2026`, `safari_city_2026_brisbane_title`. Empty for a Pokémon caught outside any event, and sits beside
   * `originDetailCase` rather than inside it: 2217 of the user's 13337 Pokémon carry an event here on top of whichever
   * case they are, a wild catch during GO Fest as much as a Community Day research reward.
   */
  originEvents?: readonly string[];

  /**
   * Where it was caught, by the id of an [S2 cell](https://s2geometry.io/devguide/s2cell_hierarchy), and where its Egg
   * was picked up for a hatched one: the six Eggs still unhatched in the user's export already have theirs. A traded
   * Pokémon keeps the cell its first trainer caught it in. The id is a 64-bit number, which the export writes signed,
   * so some are below 0. The cells are at level 10, about 9 km across, 20 or 30, and a Pokémon with no place, as 20 of
   * the user's 13,429, has a 0.
   */
  capturedS2CellId?: string | null;

  /**
   * The CP and the `additionalCpMultiplier` a Best Buddy has without its boost, filled in on the buddy alone while it
   * is out, and 0 on the rest. Out as the buddy, the user's Best Buddy Dialga at 40 read `cp` 4071 and an
   * `additionalCpMultiplier` that puts it at 41, beside a `preBoostedCp` of 4020 and a
   * `preBoostedAdditionalCpMultiplier` that puts it at 40, and no other of its 13,491 Pokémon had either field set.
   */
  preBoostedCp?: number;
  preBoostedAdditionalCpMultiplier?: number;

  /** Every Mega Evolution it has taken, by the number a Mega's `tempEvolution` gives it: `[3, 2]` for Y, then X. */
  megaEvolvedForms?: readonly number[];

  /**
   * The trainer a traded Pokémon came from, whom the game names under OBTAINED IN A TRADE. The export has an
   * `ownerName` too, which is empty.
   */
  originalOwnerNickname?: string | null;

  /**
   * How many half levels it has been raised by, one for each power-up. That is more than the reader's own power-ups: in
   * the user's export of 29 December 2026 it is exactly the half levels `additionalCpMultiplier` adds on 410 of the 413
   * Pokémon with any, among them all 19 purified ones, which purifying raises to level 25. The other three were traded,
   * and count a few more, from before the trade.
   */
  numUpgrades?: number;

  /** How far it has walked as the buddy, in kilometres, and how many Candy that has earned. */
  buddyKmWalked?: number;
  buddyCandyAwarded?: number;

  /**
   * The Trainer Battles it has been in, null for none. The protocol package's `PokemonProto` names the field
   * `pvp_combat_stats`, beside an `npc_combat_stats` for the ones against the game's own trainers, which 63 Pokémon in
   * the user's export have without this, and says no more. Over all the Pokémon there, the totals come to about three
   * for each battle the league medals count, so a battle seems to count for the whole team, a Pokémon that stayed on
   * the bench too. Whether one against a friend does is not known.
   */
  pvpCombatStats?: { numTotal: number; numWon: number } | null;
}

/**
 * One Max move. `moveType` is which of the three: 1 the attack, 2 Max Guard and 3 Max Spirit. The 2 and 3 follow the
 * game's own A, B and C order for the three, whose search keys are `maxmove`, `maxguard` and `maxspirit` in that order.
 * The exports seen so far cannot tell them apart, since the one Pokémon in them with either has both at level 3.
 */
export interface BreadMove {
  moveType: number;
  moveLevel: number;
}

/** A tag the account named, which a Pokémon points at by `id`. */
export interface Tag {
  id: string;
  name: string;
}

/**
 * The account block the export carries, with the fields this surfaces to the UI. Everything is optional because the
 * made-up fixtures predate it, and an older export that leaves `account` out still parses.
 */
export interface Account {
  name?: string;

  /** The settings the game keeps for the account, of which two are read. */
  playerPreferences?: {
    /** The battle teams, the name twice over being how the export nests the list of them. */
    battleParties?: { battleParties?: unknown };

    /**
     * A `SearchFilterPreferenceProto`, still encoded: the searches saved in Pokémon storage, and the recent ones, which
     * are not read.
     */
    searchFilterPreferenceBase64?: string;
  };
}

/**
 * A team of the reader's saved in the game, which calls it a battle party. `league` is null for one saved under no
 * league in `LEAGUES`, such as one the game has added since.
 */
export interface Team {
  league: string | null;
  name: string;
}

/** A search saved in the game, under the name the reader gave it, empty for one never named. */
export interface GameFavourite {
  name: string;
  query: string;
}

/** The parts of `PGSStats.json` this reads. */
export interface Snapshot {
  pokemons: Mon[];
  tags: Tag[];
  account?: Account;

  /** When PGSharp wrote the export, on the phone's clock, as `2026-12-04 10:15:00 AEDT`. */
  time?: string;
}

/** The trainer behind the export, as the phone panel shows them. Null where the export states no name. */
export interface Trainer {
  name: string;
}

/**
 * The trainer the export belongs to, or null where the export has no name — the made-up fixtures, or the first visit
 * after an export older than the `account` block. The name comes straight off `account.name`, which the export states
 * as a plain string.
 */
export function trainerOf(snapshot: Snapshot): Trainer | null {
  const name = snapshot.account?.name;

  return typeof name === 'string' && name !== '' ? { name } : null;
}

/** The name of every tag of the reader's own, one that no Pokémon has included. */
export const tagNamesOf = ({ tags }: Snapshot): string[] => tags.map(({ name }) => name);

/**
 * The searches saved in the game when PGSharp wrote the export, in the game's order, or null where the export has none
 * of this or it does not decode. One with no name or no search is kept, since it takes up a place in the game too.
 */
export function gameFavouritesOf(snapshot: Snapshot): GameFavourite[] | null {
  const encoded = snapshot.account?.playerPreferences?.searchFilterPreferenceBase64;

  if (typeof encoded !== 'string' || encoded === '') {
    return null;
  }

  const utf8 = new TextDecoder('utf-8', { fatal: true });

  try {
    const message = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));

    // Field 1 is the recent searches and 2 the favourite ones. In each search, 1 is its name and 2 its query.
    return [...fieldsOf(message)]
      .filter(([number]) => number === 2)
      .map(([, search]) => {
        const fields = new Map(fieldsOf(search));

        return { name: utf8.decode(fields.get(1)), query: utf8.decode(fields.get(2)) };
      });
  } catch {
    return null;
  }
}

/**
 * The day PGSharp wrote the export, as midnight in the reader's own time zone, or null where `time` is missing or does
 * not start with a date. The day is taken off the front rather than the whole handed to `Date`, which in Chromium knows
 * only the US zones by name and so answers an Invalid Date for `2026-12-04 10:15:00 AEDT`.
 */
export function exportedOn({ time }: Snapshot): Date | null {
  if (typeof time !== 'string' || !/^\d{4}-\d{2}-\d{2}\b/.test(time)) {
    return null;
  }

  const [year = 0, month = 0, day = 0] = time.slice(0, 10).split('-').map(Number);
  const date = new Date(year, month - 1, day);

  // The constructor rolls a day its month does not have into the next, and reads a year below 100 as the 1900s.
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/** The raw game IDs a row was derived from, kept beside it so a resolution gone wrong is visible. */
export interface Raw {
  id: string;
  pokemonId: number;
  form: number;
  formName: string;
  costume: number;
  gender: number;
  size: number;
  alignment: number;
  breadMode: number;
  move1: number;
  move2: number;
  move3: number;
  cpMultiplier: number;
  additionalCpMultiplier: number;

  /** The game's `originDetail.originDetailCase`, null for an export that leaves it out. */
  originDetailCase: number | null;

  /** The event badges `originEvents` gave, the empty list for a Pokémon caught outside any event. */
  originEvents: readonly string[];

  /** Where it was caught, as `Mon` has it, and null for an export that leaves it out. */
  capturedS2CellId: string | null;

  /** The background's number in the game's `LocationCard` enum, 0 for none. */
  locationCard: number;

  /** The ball's number in the game's `Item` enum. */
  pokeball: number;
}

/**
 * The balls a Pokémon is caught in, by their number in the game's `Item` enum, which is what `pokeball` holds, named
 * as the game's English strings name them. `snapshot.test.mts` holds the numbers to the enum in the protocol package,
 * which types `pokeball` as one. 7 and 8 are both the GO Safari Ball of the GO Wild Area events, 8 the one a raid or a
 * Max Battle hands out as it would a Premier Ball, and the game names the two alike.
 *
 * The user's export fits, as #1354 found it: its Master Ball catches are wild, its Premier Ball ones all came from a
 * raid, Team GO Rocket or a Max Battle, its 8s from a raid or a Max Battle, and none is in a Beast Ball.
 */
export const BALLS = {
  1: 'Poké Ball',
  2: 'Great Ball',
  3: 'Ultra Ball',
  4: 'Master Ball',
  5: 'Premier Ball',
  6: 'Beast Ball',
  7: 'GO Safari Ball',
  8: 'GO Safari Ball',
} as const satisfies Record<number, string>;

export type Ball = (typeof BALLS)[keyof typeof BALLS];

/**
 * How a Pokémon was caught, by the game's `originDetailCase`: which branch of the oneof in
 * `Holoholo.Rpc.PokemonCreateDetail` is set, numbered as the branch's field is and named after it, as `wild_detail` is
 * `wild`. Niantic does not document it. `snapshot.test.mts` holds the numbers to the protocol package's, a decompiled
 * 0.433.1 client gives `PokemonCreateDetail.OriginDetailOneofCase` the same names upper-cased, and the user's own
 * export of 13486 Pokémon agrees with every case it holds: the 752 in case 2 all have `hatchedFromEgg: true`, the 122
 * in case 6 are all Shadow or Purified, and the 341 in case 13 all have a `breadModeEnum` of 1 or 2. Bread is Niantic's
 * name for Dynamax.
 *
 * | Case | Name          | Count | Meaning                                      |
 * | ---- | ------------- | ----- | -------------------------------------------- |
 * |    0 | `none`        |   195 | No branch set: the game recorded no origin   |
 * |    1 | `wild`        |  5303 | Wild encounter                               |
 * |    2 | `egg`         |   752 | Hatched from an egg                          |
 * |    3 | `raid`        |  1993 | Raid boss catch (incl. Mega, Remote, Shadow) |
 * |    4 | `quest`       |  1923 | Field, Timed or Special Research reward      |
 * |    5 | `vsseeker`    |    91 | GO Battle League encounter reward            |
 * |    6 | `invasion`    |   122 | Team GO Rocket catch                         |
 * |    7 | `photobomb`   |    42 | Photobomb (snapshot)                         |
 * |    8 | `tutorial`    |     0 | The starter caught in the tutorial           |
 * |    9 | `postcard`    |    26 | Vivillon postcard unlock                     |
 * |   10 | `station`     |     5 | Caught at a Power Spot                       |
 * |   11 | `incense`     |     0 | Incense encounter                            |
 * |   12 | `disk`        |     0 | Lure Module encounter                        |
 * |   13 | `breadbattle` |   341 | Max Battle catch (Dynamax or Gigantamax)     |
 *
 * Case 0 and a missing `originDetail` both mean no origin was recorded here. The export's 195 case-0 Pokémon are 97
 * from before 2021, all evolved species, and 98 from 2026, all stamp rally rewards, which `isStampCollectionReward`
 * marks instead. Its 2684 rows with no `originDetail` were caught between 2016 and 2020, before the game wrote one. The
 * game's own origin search finds none of these, so the Search page's origin pills answer `no` on them, as `judge.ts`
 * sets out.
 */
export const ORIGINS = {
  1: 'wild',
  2: 'egg',
  3: 'raid',
  4: 'quest',
  5: 'vsseeker',
  6: 'invasion',
  7: 'photobomb',
  8: 'tutorial',
  9: 'postcard',
  10: 'station',
  11: 'incense',
  12: 'disk',
  13: 'breadbattle',
} as const satisfies Record<number, string>;

/** How a Pokémon was caught: a case of `ORIGINS`, or a stamp rally's reward, which has no case of its own. */
export type Origin = (typeof ORIGINS)[keyof typeof ORIGINS] | 'stampcollection';

/**
 * The move in one slot: its name, the game's number for a move the game master does not name — one Niantic added since
 * it was last vendored — or null for an empty slot.
 */
export type Slot = string | number | null;

/**
 * A Pokémon's gender in the terms of in-game search: `genderunknown` is what the game calls a species with no gender,
 * so each value but `none` is the search that finds the Pokémon it describes. `none` is a Pokémon none of the three
 * finds: in the game, none of them finds Eternatus, whose gender the export leaves unset.
 */
export type Gender = 'male' | 'female' | 'genderunknown' | 'none';

export type Max = 'dynamax' | 'gigantamax';

/** The level of each of the three Max moves, 0 for one the export does not list as unlocked. */
export interface MaxMoves {
  attack: number;
  guard: number;
  spirit: number;
}

/** How many battles a Pokémon has been in, and how many of them were won. */
export interface Battles {
  total: number;
  won: number;
}

/**
 * The row for one stored Pokémon. A field the schema check in `schema.mts` requires of every Pokémon is never null
 * here; one the export may leave out, or that the game master may not resolve, is.
 */
export interface Row {
  index: number;
  species: string | null;
  nickname: string | null;
  dex: number | null;

  /** The game's own id for it, which finds it again in a later export, where `index` is only its place in this one. */
  id: string;

  /**
   * The species' number in the National Pokédex as the export gives it, which `dex` is too wherever the game master
   * has the species. A species the game master lacks still has this one, and it settles what needs no more of a species
   * than its number: a dex span, a generation, and how many of the species there are.
   */
  number: number;

  form: string | null;

  /**
   * Whether the export names a form the game master lacks for a species it has. `form` is then the plainest the species
   * has and `costume` can be empty for a Pokémon that wears one, since a new form is most often a costume.
   */
  unknownForm: boolean;

  /**
   * The evolutionary family it is in, named after the species the game master's family id names, as `familyNames`
   * gives it: Pikachu for a Pichu, a Pikachu and a Raichu alike. Null for a species the game master does not know.
   */
  family: FamilyName | null;

  gender: Gender | null;
  favourite: boolean;
  tags: string[];
  shiny: boolean;
  lucky: boolean;
  bestBuddy: boolean;
  shadow: boolean;
  purified: boolean;
  max: Max | null;
  cp: number;
  hp: number;
  level: number;
  iv: IVs;
  moves: Moves;
  weight: number;
  height: number;
  types: string[];
  notes: string[];
  costume: string[] | null;

  /**
   * The level without a Best Buddy's boost, which is what the game's `candyxl` reads. `level` takes the boost in while
   * the Best Buddy is out as the buddy, as `cp` does, so the two differ on the buddy alone.
   */
  unboostedLevel: number;

  /**
   * Whether its costume lets it evolve, where the game's costume enum numbers the costume and so says: `_NOEVOLVE` at
   * the end of the enum's name is a costume that cannot. Null for no costume, one named by its form, whose own
   * evolutions say, and one numbered past the vended enum.
   */
  costumeEvolves: boolean | null;

  /** The fast move, then the first and second charged, each in the slot the game holds it in. */
  slots: [Slot, Slot, Slot];

  /**
   * The type of the move in each slot, its number for a move the game master gives no type, and null for an empty slot.
   * Read by the move's number, since a name can be several moves of several types: Weather Ball is five, Fire, Ice,
   * Rock, Water and Normal.
   */
  slotTypes: [Slot, Slot, Slot];

  /** Its size badge, `average` for the middle band, which draws none, and null for a size the export cannot settle. */
  size: Size | 'average' | null;

  /** When it was caught, in milliseconds since 1970. */
  caught: number;

  /** When it was traded, in milliseconds since 1970, and null for one never traded. */
  tradedAt: number | null;

  /** The trainer it was traded from, null for one never traded and where the export gives no name. */
  tradedFrom: string | null;

  hatched: boolean;

  /** Caught in Party Play. */
  party: boolean;

  /** Defending a gym. */
  defender: boolean;

  /** In Hyper Training now. One whose training is done is false. */
  training: boolean;

  /** What its background shows, `none` for no background, and null for a card too new for the game master to know. */
  background: Background | 'none' | null;

  /**
   * Which background it shows, by the name `backgroundNames` in the game master gives it: null for no background, and
   * for a card too new for the game master to name.
   */
  backgroundName: string | null;

  /** The picture its background shows, by the name `backgroundArt` finds it by, and null where there is none. */
  backgroundImage: string | null;

  /**
   * The effect its background plays over that picture, by the name `backgroundArt` finds a still of it by, and null
   * where there is none, as on every background but a special one.
   */
  backgroundEffect: string | null;

  /**
   * Whether a trainer's profile can show its background, which the game master marks card by card: false for no
   * background, and null for a card too new for the game master to know.
   */
  profileBackground: boolean | null;

  /**
   * The one level the export gives its Mega Evolution, however many Megas `megaEvolved` holds, and null for none: the
   * user's export of 11 December 2026 gives none on 59 of its 171 Pokémon that have been Mega Evolved, every one a
   * Raichu, Charizard or Mewtwo, the species with a Mega X and Y.
   */
  megaLevel: number | null;

  /**
   * The Mega Evolution it took last, by its `tempEvolution` number, and when that ends, in milliseconds since 1970;
   * null for a Pokémon that names none. One that has ended keeps its number, so whether it still holds is `until`
   * against the clock, which the export does not carry and `judge.ts` is handed.
   */
  tempEvolution: { kind: number; until: number } | null;

  /** Every Mega Evolution it has taken, by `tempEvolution` number, empty for none. */
  megaEvolved: readonly number[];

  /**
   * The ball it was caught in, `none` for the enum's unset 0, which names no ball, and null for a number past `BALLS`,
   * which a ball newer than this table would have.
   */
  ball: Ball | 'none' | null;

  /**
   * How it was caught, `none` where the game recorded no origin — case 0 on one that is no stamp rally's reward, or an
   * export that leaves `originDetail` out — and null for a case past `ORIGINS`, a kind of catch newer than the table.
   */
  origin: Origin | 'none' | null;

  /**
   * The country it was caught in, or its Egg was picked up in for a hatched one, and null where the export gives no
   * place or the place is in no country, as far out at sea. `rowsOf` leaves it null, and `placed` in `country.mts`
   * fills it in for the Search page, the only one to load the borders. It is all the site shows of the place, which can
   * be the reader's home.
   */
  country: string | null;

  /** The event badges it was caught under, by the game's own ids, as `Mon`'s `originEvents` gives them. */
  events: readonly string[];

  /** Its Max move levels, all 0 for a Pokémon with none. */
  maxMoves: MaxMoves;

  /** How many times it has been powered up, purifying and an earlier trainer's included, as `numUpgrades` says. */
  powerUps: number;

  /** How far it has walked as the buddy, in whole kilometres, a part of one left off. */
  walkedKm: number;

  /** The Candy that walking has earned. */
  buddyCandy: number;

  /** The Trainer Battles it has been in. */
  battles: Battles;

  /** The battle teams it is on, empty for none. */
  teams: readonly Team[];

  raw: Raw;
}

/**
 * Drop everything two form names differ by but the letters and digits: the spaces, case, punctuation and the accents
 * `fold` folds, so `AdventureHat2020` meets `Adventure Hat 2020` and the export's ASCII `Flabebe` meets the game
 * master's `Flabébé`, whose prefix would otherwise never strip. Exported for the Pokédex's owned-form reconciliation,
 * which squashes a resolved form name the same way to match it against the dex's own spelling.
 */
export const squash = (text: string): string => fold(text).replace(/[^a-z0-9]/g, '');

/** A suffix the export spells for the ordinary form, which the game master gives a null `form`. */
const ORDINARY = new Set(['', 'normal', 'unset']);

/**
 * What a row calls the tag the game makes itself, as `#remote trade` finds it. The export marks it apart from the
 * reader's own tags, as `Mon` says of `markedRemoteTradable`.
 */
export const REMOTE_TRADE = 'Remote Trade';

/** `POKEMON_BADGE_BEST_BUDDY` in the game's `PokemonBadge` enum. */
const BEST_BUDDY = 1;

/** What `formName` resolved to: the Pokédex form, the costume worn over it, and a note where a form went unmatched. */
interface Resolved {
  form: Form | null;
  costume: string | null;
  note: string | null;
}

/**
 * The plainest form among a dex's that is not a costume: the ordinary form where there is one, the shortest-named
 * otherwise. Exported for the Search box, which gives each costume of the game master the form a Pokémon wearing it is
 * read as having here.
 *
 * Where a costume is given, only the forms it could sit on count. The game master does not say which those are, but it
 * gives a costume the types and stats of its base: Corsola's `Spring 2026` is Ghost with 116/182/155, as Galarian
 * Corsola is. The types come first, and settle it alone for a costume with stats of its own, as Armored Mewtwo's `A`
 * has. Sinistea and Polteageist have no ordinary form, only `Antique` and `Phony`, whose types and stats are the same,
 * and their costumes are named for the base they sit on — `A Halloween 2026 01`, `P Halloween 2026 01` — so there the
 * base is the form whose name shares the costume's first letter.
 */
export function baseForm(candidates: readonly Form[], costume: Form | null): Form | null {
  const plain = candidates.filter((form) => !form.costume);
  const typed = plain.filter((form) => form.types.join() === costume?.types.join());
  const alike = typed.filter(
    ({ attack, defense, stamina }) =>
      attack === costume?.attack && defense === costume.defense && stamina === costume.stamina,
  );
  const bases = [alike, typed, plain].find((forms) => forms.length > 0) ?? [];
  const ordinary = bases.find((form) => form.form === null);

  if (ordinary) {
    return ordinary;
  }

  const letter = costume === null ? null : squash(costume.form ?? '').charAt(0);
  const shared = letter === null ? undefined : bases.find((form) => squash(form.form ?? '').charAt(0) === letter);

  return shared ?? [...bases].sort((a, b) => (a.form?.length ?? 0) - (b.form?.length ?? 0))[0] ?? null;
}

/**
 * The form and costume the export's `formName` names. The species prefix is dropped — `UnownR` to `R`, `MarowakAlola`
 * to `Alola` — and what is left is matched against the dex's forms with the spaces and case squashed out.
 *
 * A costume is a form in the game master but not in the Pokédex, so it is written under `costume` and `form` is left
 * the base form: `PikachuGofest2026CapRed` is `form: null, costume: ['Gofest 2026 Cap Red']`.
 * The base is the one `baseForm` picks.
 *
 * `Unset` and `Normal` are the export's ordinary form; a suffix that matches nothing and is neither is a form the game
 * master does not have, noted rather than filed silently under the base. Megas are left out: a Pokémon sits in storage
 * as its base form.
 */
function resolveForm(data: GameData, mon: Mon, display: Display): Resolved {
  const candidates = data.forms.filter((form) => form.dex === mon.pokemonId);

  if (candidates.length === 0) {
    return { form: null, costume: null, note: `The game data here doesn’t know species ${mon.pokemonId} yet` };
  }

  const species = squash(candidates[0]?.species ?? '');
  const spelt = squash(display.formName);
  const suffix = spelt.startsWith(species) ? spelt.slice(species.length) : spelt;

  const match = candidates.find((form) => squash(form.form ?? '') === suffix);

  if (match?.costume) {
    return { form: baseForm(candidates, match), costume: match.form, note: null };
  }

  if (match) {
    return { form: match, costume: null, note: null };
  }

  return ORDINARY.has(suffix)
    ? { form: baseForm(candidates, null), costume: null, note: null }
    : {
        form: baseForm(candidates, null),
        costume: null,
        note: `The game data here doesn’t know form ${display.formName} yet`,
      };
}

/**
 * The size in-game search finds: the height band, over the `size` enum the export records. The two disagreed on one
 * Pokémon of the 9,626 in a real export that carried an enum, the one on a band's edge, and the game went by the
 * height: a Pikachu recorded XXL (`size` 5) at XL's ceiling of 0.6 m is among the 387 `xl` finds and not the 69 `xxl`
 * does (checked in the game on 2026-12-11, #1606). The middle band is `average`.
 *
 * Where no band holds the height — a form with no bounds, as the Minior Meteor forms have none, a height outside them
 * or a species the game master lacks — the enum, 1 to 5, stands in, and 0, which the export writes for a Pokémon caught
 * before the game recorded one, leaves the size unknown. So does an enum past 5, a size newer than this reader.
 */
function sizeOf(form: Form | null, mon: Mon): Row['size'] {
  if (mon.size > 5) {
    return null;
  }

  const measured = form === null ? -1 : bandOf(form, mon.heightM);
  const band = measured === -1 && mon.size >= 1 ? mon.size - 1 : measured;

  return band === -1 ? null : (BANDS[band] ?? 'average');
}

/**
 * The level a CP multiplier puts the Pokémon at: the nearest the game master has, which for any real CPM is exact. The
 * caller passes the whole multiplier — `cpMultiplier` plus `additionalCpMultiplier` — since the export keeps what
 * powering a Pokémon up has added apart from the rest, and the level is the two together. A game master with no
 * multipliers at all is malformed, and throws, as `cpmOf` in `templates.mts` throws over one missing a level.
 */
function levelOf(data: GameData, multiplier: number): number {
  let nearest: number | null = null;
  let closest = Infinity;

  for (const [level, cpm] of data.cpm) {
    const gap = Math.abs(cpm - multiplier);

    if (gap < closest) {
      closest = gap;
      nearest = level;
    }
  }

  if (nearest === null) {
    throw new Error('the game master has no CP multipliers');
  }

  return nearest;
}

/**
 * The gender the game draws, or null where neither the export nor the game master can say. The export leaves the
 * gender unset (0) on Eternatus, which the game master marks genderless and the game finds under none of the three,
 * so an unset gender on a genderless form is `none`. One on a form with genders stays unknown.
 */
function genderOf(code: number, form: Form | null): Gender | null {
  const stated = code === 1 ? 'male' : code === 2 ? 'female' : code === 3 ? 'genderunknown' : null;

  return stated ?? (code === 0 && form?.genderless === true ? 'none' : null);
}

/**
 * The move in each slot as `table` has it, by name in `moveNumbers` and by type in `moveTypes`, and by its number where
 * the table does not have it. Exported for the tests, whose hand-made rows hold moves as an export's do.
 */
export function slotsOf(
  table: Readonly<Record<number, string>>,
  mon: Pick<Mon, 'move1' | 'move2' | 'move3'>,
): Row['slots'] {
  const slot = (number: number): Slot => (number === 0 ? null : (table[number] ?? number));

  return [slot(mon.move1), slot(mon.move2), slot(mon.move3)];
}

/** The fast move and the charged moves, by name, a move the game master does not number left out. */
function movesOf([fast, ...charged]: Row['slots']): Moves {
  return {
    fast: typeof fast === 'string' ? fast : null,
    charged: charged.filter((move) => typeof move === 'string'),
  };
}

/** The Max move levels `breadMoves` lists, by `BreadMove`'s numbering. A kind past the three is left out. */
function maxMovesOf(slots: readonly BreadMove[]): MaxMoves {
  const level = (kind: number) =>
    Math.max(0, ...slots.filter((slot) => slot.moveType === kind).map((s) => s.moveLevel));

  return { attack: level(1), guard: level(2), spirit: level(3) };
}

/**
 * The costumes a dex could be wearing when the export gives one by a number the vended `costumes` does not have,
 * one newer than the protocol package: the game master's costumes for the dex, minus the ones that are costume forms,
 * since `formName` would have named those. Null where that leaves nothing, the schema's "nothing answered" — not the
 * empty list, which says a costume was worn and none of them fit — or one alone, which would read as a costume the
 * export settled on.
 */
function enumCostumes(data: GameData, dex: number | null): string[] | null {
  if (dex === null) {
    return null;
  }

  const forms = new Set(data.forms.filter((form) => form.dex === dex && form.costume).map((form) => form.form));
  const names = [
    ...new Set(
      data.costumeIcons.filter((costume) => costume.dex === dex && !forms.has(costume.name)).map((c) => c.name),
    ),
  ];

  return names.length > 1 ? names : null;
}

/**
 * What each `combatLeagueId` a battle team is saved under is called, in the game's words. Bread is Niantic's name for
 * Max.
 */
const LEAGUES: ReadonlyMap<unknown, string> = new Map([
  ['COMBAT_LEAGUE_DEFAULT_GREAT', 'Great League'],
  ['COMBAT_LEAGUE_DEFAULT_ULTRA', 'Ultra League'],
  ['COMBAT_LEAGUE_DEFAULT_MASTER', 'Master League'],
  ['BREAD_LEAGUE_DEFAULT_MASTER', 'Max Battle'],
]);

/**
 * The battle teams each Pokémon is on, by its id. `account` is not pinned by the schema check, so nothing in it is
 * taken for granted: teams missing or in another shape put no Pokémon on one, and a team with no name is `Unnamed`.
 */
function teamsById({ account }: Snapshot): ReadonlyMap<string, readonly Team[]> {
  const parties = account?.playerPreferences?.battleParties?.battleParties;
  const teams = new Map<string, Team[]>();

  for (const party of (Array.isArray(parties) ? parties : []) as (Record<string, unknown> | null)[]) {
    const name = typeof party?.name === 'string' && party.name !== '' ? party.name : 'Unnamed';
    const team = { league: LEAGUES.get(party?.combatLeagueId) ?? null, name };

    for (const id of (Array.isArray(party?.ids) ? party.ids : []).map(String)) {
      teams.set(id, [...(teams.get(id) ?? []), team]);
    }
  }

  return teams;
}

/** What a background card shows, by its number: 0 is the enum's unset, and a number the game master lacks is null. */
function backgroundOf(data: GameData, card: number): Row['background'] {
  return card === 0 ? 'none' : (data.backgrounds[card] ?? null);
}

/** A number in one of the game's enums by its name in `table`: `none` for the enum's unset 0, null for one it lacks. */
function named<Name extends string>(table: Readonly<Record<number, Name>>, number: number): Name | 'none' | null {
  return number === 0 ? 'none' : (table[number] ?? null);
}

/** The row for one stored Pokémon. */
function rowOf(
  mon: Mon,
  display: Display,
  index: number,
  data: GameData,
  tags: ReadonlyMap<string, string>,
  families: ReadonlyMap<string, FamilyName>,
  teams: readonly Team[],
): Row {
  const { form, costume: worn, note } = resolveForm(data, mon, display);
  const card = display.locationCard?.locationCard ?? 0;
  const temporary = display.currentTempEvolution;

  // A form-named costume (`worn`) is exact, and so is one the game's costume enum numbers. One numbered past the vended
  // enum is every costume the dex could be wearing, and the empty list is a Pokémon wearing none, or one whose form the
  // game master lacks, as `unknownForm` says.
  const number = display.costume;
  const numbered = worn === null && number !== 0 ? data.costumes[number] : undefined;
  const costume =
    worn !== null
      ? [worn]
      : number === 0
        ? []
        : numbered !== undefined
          ? [numbered.name]
          : enumCostumes(data, form?.dex ?? null);

  const slots = slotsOf(data.moveNumbers, mon);
  const background = backgroundOf(data, card);
  const level = levelOf(data, mon.cpMultiplier + mon.additionalCpMultiplier);

  // `preBoostedCp` says whether the export filled the pre-boosted fields in, as a CP is never 0, where a Best Buddy
  // never powered up could carry a `preBoostedAdditionalCpMultiplier` of 0 either way. The fields are trusted only
  // where they fit a boost that is still on: a Best Buddy, one level below the level `additionalCpMultiplier` gives.
  // The game clears them once the Best Buddy is swapped out, as far as the exports show: the user's Best Buddy Dialga,
  // out for 1,275 km before, read 0 in both while swapped out from 2 to 10 December 2026 (#1598).
  const preBoosted =
    (mon.preBoostedCp ?? 0) > 0 && display.pokemonBadge === BEST_BUDDY
      ? levelOf(data, mon.cpMultiplier + (mon.preBoostedAdditionalCpMultiplier ?? 0))
      : null;
  const unboostedLevel = preBoosted !== null && preBoosted + 1 === level ? preBoosted : level;

  return {
    index,
    id: mon.id,
    species: form?.species ?? null,
    nickname: mon.nickname === '' ? null : mon.nickname,
    dex: form?.dex ?? null,
    number: mon.pokemonId,
    form: form?.form ?? null,

    // The only note on a species the game master has is of a form it lacks.
    unknownForm: form !== null && note !== null,

    family: form === null ? null : (families.get(form.family) ?? null),
    gender: genderOf(display.gender, form),
    favourite: mon.favorite,

    // In-game search reads its own Remote Trade tag as one more tag, as `Mon` says, so it joins the reader's under
    // the name `#remote trade` finds.
    tags: [
      ...mon.pokemonTagIds.flatMap((id) => {
        const name = tags.get(id);

        return name === undefined ? [] : [name];
      }),
      ...(mon.markedRemoteTradable ? [REMOTE_TRADE] : []),
    ],

    costume,
    costumeEvolves: numbered?.evolves ?? null,
    shiny: display.shiny,
    lucky: mon.isLucky,
    bestBuddy: display.pokemonBadge === BEST_BUDDY,
    size: sizeOf(form, mon),
    shadow: display.alignment === 1,
    purified: display.alignment === 2,
    max: display.breadModeEnum === 1 ? 'dynamax' : display.breadModeEnum === 2 ? 'gigantamax' : null,
    cp: mon.cp,
    hp: mon.maxStamina,
    level,
    unboostedLevel,
    iv: { attack: mon.individualAttack, defense: mon.individualDefense, stamina: mon.individualStamina },
    moves: movesOf(slots),
    slots,
    slotTypes: slotsOf(data.moveTypes, mon),
    weight: mon.weightKg,
    height: mon.heightM,
    types: form?.types ?? [],
    notes: note === null ? [] : [note],
    caught: mon.creationTimeMs,
    tradedAt: mon.tradedTimeMs > 0 ? mon.tradedTimeMs : null,
    tradedFrom: mon.tradedTimeMs > 0 ? mon.originalOwnerNickname || null : null,
    hatched: mon.hatchedFromEgg,
    party: mon.caughtInParty,
    defender: mon.deployedFortId !== '',
    training: mon.isActivelyTraining,
    background,
    backgroundName: card === 0 ? null : (data.backgroundNames[card] ?? null),
    backgroundImage: card === 0 ? null : (data.backgroundImages[card] ?? null),
    backgroundEffect: card === 0 ? null : (data.backgroundEffects[card] ?? null),
    profileBackground:
      background === 'none' ? false : background === null ? null : data.profileBackgrounds.includes(card),
    megaLevel: display.megaEvolutionLevel?.level ?? null,
    tempEvolution: temporary === 0 ? null : { kind: temporary, until: display.temporaryEvolutionFinishMs },
    megaEvolved: mon.megaEvolvedForms ?? [],
    ball: named(BALLS, mon.pokeball),
    origin: mon.isStampCollectionReward ? 'stampcollection' : named(ORIGINS, mon.originDetail?.originDetailCase ?? 0),
    country: null,
    events: mon.originEvents ?? [],
    maxMoves: maxMovesOf(mon.breadMoves),
    powerUps: mon.numUpgrades ?? 0,
    walkedKm: Math.floor(mon.buddyKmWalked ?? 0),
    buddyCandy: mon.buddyCandyAwarded ?? 0,
    battles: { total: mon.pvpCombatStats?.numTotal ?? 0, won: mon.pvpCombatStats?.numWon ?? 0 },
    teams,
    raw: {
      id: mon.id,
      pokemonId: mon.pokemonId,
      form: display.form,
      formName: display.formName,
      costume: display.costume,
      gender: display.gender,
      size: mon.size,
      alignment: display.alignment,
      breadMode: display.breadModeEnum,
      move1: mon.move1,
      move2: mon.move2,
      move3: mon.move3,
      cpMultiplier: mon.cpMultiplier,
      additionalCpMultiplier: mon.additionalCpMultiplier,
      originDetailCase: mon.originDetail?.originDetailCase ?? null,
      originEvents: mon.originEvents ?? [],
      capturedS2CellId: mon.capturedS2CellId ?? null,
      locationCard: card,
      pokeball: mon.pokeball,
    },
  };
}

/**
 * Every stored Pokémon in the export as a row, in the order the export lists them, numbered from 1. Eggs are left out:
 * they are not Pokémon in storage, and the export gives them no `pokemonDisplay` to read.
 *
 * These rows are the Pokémon that the game's own storage search runs over, so a search and its negation together find
 * every row, as they do in the game. The Pokémon count over the box is higher, because it counts the eggs in incubators
 * too, though not the other eggs: with 9 eggs, 6 of them incubating, the game's `151` found 2 and `!151` 13,481, and
 * the box showed 13,489, the 13,483 found and the 6 incubating (#1596).
 */
export function rowsOf(snapshot: Snapshot, data: GameData): Row[] {
  const tags = new Map(snapshot.tags.map((tag) => [tag.id, tag.name]));
  const families = familyNames(data.forms);
  const teams = teamsById(snapshot);
  const rows: Row[] = [];

  for (const mon of snapshot.pokemons) {
    const display = mon.pokemonDisplay;

    if (mon.isEgg || display === null) {
      continue;
    }

    rows.push(rowOf(mon, display, rows.length + 1, data, tags, families, teams.get(mon.id) ?? []));
  }

  return rows;
}

/**
 * The export's text as a `Snapshot`, with its IDs kept as the strings `Mon` and `Tag` declare. A Pokémon's `id` and the
 * IDs it names its tags by are 64-bit, past what a double holds, which `JSON.parse` rounds to the nearest it can —
 * enough to break the match between a Pokémon and its tag. So an `id` and a `pokemonTagIds` entry are read back as
 * strings whatever their length, since a short one looked up in a `Map` of strings would miss its tag just the same.
 * So is a `capturedS2CellId`, whose 0 for no place is short, and any other number too long for a double is taken from
 * its exact source text, which the reviver is handed in `context.source` on the pinned runtime. Only a real JSON number
 * is read this way; a digit run inside a string is a string value, never a number, so it is never touched.
 *
 * On an older runtime that hands the reviver no `context`, the same fields are still returned as strings — a lossy
 * `String(value)` of the number `JSON.parse` has rounded. The guarantee is that the schema check `validateSnapshot`
 * sees `id: string` either way, so an older browser without `context.source` reads the export with rounded IDs rather
 * than failing at the validator.
 *
 * `validateSnapshot` runs once the reviver is done, so a PGSharp release that renames or retypes a field `rowOf`
 * depends on fails here with a `SchemaError` naming the first path that broke, rather than at a null row the Search
 * or Pokédex page then surfaces as something nebulous. `schema.mts` says what is pinned and what is left alone.
 */
export function parseSnapshot(text: string): Snapshot {
  const parsed = JSON.parse(text, (key, value, context?: { source: string }) => {
    if (key === 'pokemonTagIds' && Array.isArray(value)) {
      return (value as unknown[]).map(String);
    }

    if (typeof value !== 'number') {
      return value;
    }

    if (key === 'id' || key === 'capturedS2CellId') {
      return context?.source ?? String(value);
    }

    if (context !== undefined && /^-?\d{16,}$/.test(context.source)) {
      return context.source;
    }

    return value;
  }) as unknown;

  validateSnapshot(parsed);

  return parsed;
}
