/**
 * A query asked of the reader's own Pokémon, read off PGSharp's export rather than typed into the game.
 *
 * **Three answers, not two.** The export and the bundled game data know most of what a search asks but not all of it:
 * nothing here knows whether a raid was remote or an ordinary Mega Raid, a Pokémon's buddy level short of Best Buddy,
 * or the weather where the reader is. A pill asked one of those is `unsure`, and it
 * stays unsure only where it could change the answer — Kleene's logic, so a `no` anywhere in an `all` is a `no` and a
 * `yes` anywhere in an `any` is a `yes` whatever sits beside it. Turning a pill round swaps `yes` and `no` and leaves
 * `unsure` as it is, which is why a pill that cannot be judged is not simply dropped: `!evolve` dropped would match
 * everything, where every Pokémon it touches is one this cannot answer for.
 *
 * Where the game's own matching is not written down this takes the reading that is likeliest and says so beside it: a
 * name matches the start of a species, a nickname or a tag, `@move` the start of a move's name, and `>type` counts
 * the fast move and the first charged move only, as the community phrase list reports.
 */

import { effectiveness, type Form, type GameData } from '../core/game-master.mts';
import { GENERATIONS, regionOf as homeRegionOf } from '../pokemon/generations.js';
import { fold, titleise } from '../pokemon/names.js';
import POKEMON from '../pokemon/pokedex.js';
import { type MaxMoves, type Row } from '../tools/inventory/snapshot.mts';
import { ATOMS, tagged, type Answer } from './atoms.js';
import { starts } from './kinds.js';
import { IDS_BY_TERM, RANGES_BY_ID } from './terms.js';
import { isGroup, leafText, whole, type Leaf, type Node } from './tree.js';

export type Verdict = 'yes' | 'no' | 'unsure';

/** What a search is judged against: every Pokémon the reader has, the game data and the time it is asked at. */
export interface Collection {
  rows: readonly Row[];
  data: Pick<
    GameData,
    | 'adventure'
    | 'combat'
    | 'costumeIcons'
    | 'costumes'
    | 'effectiveness'
    | 'forms'
    | 'megas'
    | 'moveNumbers'
    | 'profileBackgrounds'
  >;
  now: number;
}

const verdict = (answer: Answer): Verdict => (answer === null ? 'unsure' : answer ? 'yes' : 'no');

type OriginTerm = 'raid' | 'rocket' | 'gbl' | 'snapshot' | 'hatched' | 'wild' | 'postcard' | 'research';

/**
 * Each `originDetailCase` mapped to the Search page's origin term that answers `yes` on it, or to `null` where no
 * Search pill names the case: no origin recorded, the tutorial starter, a Power Spot, an Incense or Lure encounter, a
 * Max Battle. See `snapshot.mts` `Raw` for the game's own name of each.
 *
 * No origin recorded is `no` because the game's own search says so. A shiny Lugia caught in March 2018, when Lugia
 * came only from raids, has no `originDetail`, and `lugia&cp2089&raid,research,rocket,gbl,snapshot` finds nothing
 * in the game. The same query finds nothing for an Altaria and a Squirtle in case 0, while a 2020 Lugia in case 3
 * still turns up under `raid`.
 */
const ORIGIN_TERM_BY_CASE: Record<number, OriginTerm | null> = {
  0: null,
  1: 'wild',
  2: 'hatched',
  3: 'raid',
  4: 'research',
  5: 'gbl',
  6: 'rocket',
  7: 'snapshot',
  8: null,
  9: 'postcard',
  10: null,
  11: null,
  12: null,
  13: null,
};

/** The `tempEvolution` numbers of a Mega, a Mega X and a Mega Y, as against 4, a Primal Reversion. */
const MEGA_FORMS = new Set([1, 2, 3]);

/**
 * Whether a raid catch came from a Mega Raid. The export keeps no kind of raid, but a Super Mega Raid leaves a mark:
 * Niantic has a Pokémon "caught from Super Mega Raids" come with Mega Level 1 unlocked, and the export lists the boss's
 * Mega form in its `megaEvolvedForms` without the `hasMegaEvolved` that Mega Evolving it sets. In the user's export of
 * 10 December 2026, the 95 raid catches with a Mega form all came on Super Mega Raid days — GO Fest's Mega Mewtwo, X on
 * the Saturday of the Mega Finale and Y on the Sunday, then Mega Raichu, Starmie, Staraptor, Chandelure and Clefable —
 * and no Pokémon outside them had a form without having Mega Evolved. That the game's `megaraid` finds them is inferred
 * from Niantic calling these "a brand-new type of Mega Raid", not checked.
 *
 * An ordinary Mega Raid leaves no mark: in the same export the two Gengar caught in Mega Gengar's raid week list no
 * form, and nor does any other raid catch of the Mega Finale weekend, though its Gyms without Mega Mewtwo held only Mega
 * Raids. So the rest of a species with a Mega stays unsure, as does a Super Mega Raid catch that has since Mega Evolved
 * or been traded, which might have set or cleared the flag. A species with no Mega is a settled `no`: a Mega Raid's
 * catch is the boss's own species, and no species with a Mega evolves any further.
 */
function megaRaid(row: Row, megas: ReadonlySet<number>): Answer {
  if (
    row.raw.hasMegaEvolved === false &&
    !row.traded &&
    row.raw.megaEvolvedForms.some((form) => MEGA_FORMS.has(form))
  ) {
    return true;
  }

  return row.dex === null || megas.has(row.dex) ? null : false;
}

/**
 * The answer an origin term reads off `originDetailCase`. `raid`, `rocket`, `gbl`, `snapshot` and `research` fall
 * straight out of the mapping — the case names one of them, or none of them for a case no pill names, which is `no`
 * either way. The case does not say which kind of raid, so the kinds of raid read `no` where the Pokémon is not from a
 * raid at all and part ways on a raid catch:
 *
 * - `remote` stays unsure, since nothing in the export tells a remote raid from one done in person.
 * - `megaraid` is settled where `megaRaid` can settle it.
 * - `exraid` and `primalraid` are `no` for every Pokémon, as the game answers them. The game has kept the kind of raid
 *   only since 8 October 2020 and Niantic stopped inviting anyone to EX Raids in March 2020, so the community phrase
 *   list has `exraid` finding nothing. It has `primalraid` finding nothing too, as a bug, even for a Pokémon whose
 *   detail screen reads "Caught at a Primal Raid".
 *
 * A missing `originDetail` reads as case 0, since both record no origin. A case past the table is a kind of catch
 * newer than it, which might be one the game counts under a pill, so it stays unsure but for those two.
 *
 * The id for Remote raid is `remote` rather than `remoteraid`, which is the typed term the parser folds into it —
 * `terms.ts` reads `id: 'remote', term: 'remoteraid'` for the pill.
 */
function originAnswer(
  id: 'raid' | 'remote' | 'exraid' | 'megaraid' | 'primalraid' | 'research' | 'rocket' | 'gbl' | 'snapshot',
  row: Row,
  megas: ReadonlySet<number>,
): Answer {
  if (id === 'exraid' || id === 'primalraid') {
    return false;
  }

  const c = row.raw.originDetailCase ?? 0;

  if (!Object.hasOwn(ORIGIN_TERM_BY_CASE, c)) {
    return null;
  }

  const term = ORIGIN_TERM_BY_CASE[c];

  if (id === 'remote') {
    return term === 'raid' ? null : false;
  }

  if (id === 'megaraid') {
    return term === 'raid' ? megaRaid(row, megas) : false;
  }

  return term === id;
}

/** Each species by its dex number, for the categories the game data does not carry. */
const SPECIES = new Map(Object.values(POKEMON).map((pokemon) => [pokemon.dex, pokemon]));

const REGIONS = ['alola', 'galar', 'hisui', 'paldea'];

/** The generation Alola is, the first whose species a regional form leaves in their own region. */
const ALOLA = 7;

/** A regional form's region, from a form name such as `Galarian Zen` or `Paldea Aqua`. */
export const regionOf = (form: string | null) => REGIONS.find((region) => fold(form ?? '').startsWith(region)) ?? null;

/**
 * The region a species comes from, as a region term reads it, or null where its regional form takes that away. The
 * community phrase list, quoted in `terms.ts`, has the early generations "permanently exclude regional forms", so an
 * Alolan Vulpix is not Kantonian, and makes Hisuian Decidueye, an Alola species, the one Pokémon two regions find. So
 * the home region holds for a species from Alola on whatever form it is in, and before that only in no regional form.
 */
function homeOf(dex: number, region: string | null) {
  const generation = GENERATIONS.find(({ first, last }) => dex >= first && dex <= last);
  const home = homeRegionOf(dex)?.toLowerCase() ?? null;

  return region === null || (generation?.number ?? 0) >= ALOLA ? home : null;
}

/** The appraisal's star rating: 4 ★ is 45 points in all, 3 ★ is 37 or more, 2 ★ 30, 1 ★ 23, and 0 ★ the rest. */
const STARS = [0, 23, 30, 37, 45];

const starsOf = (total: number) => STARS.findLastIndex((floor) => total >= floor);

/** Best Buddy as `buddylevel` numbers it, the top of its range. */
const BEST_BUDDY = 5;

/** An IV as the appraisal's bar draws it: empty at 0, then a segment for each 5 points, and full only at 15. */
const barOf = (iv: number) => (iv === 0 ? 0 : iv === 15 ? 4 : Math.min(Math.ceil(iv / 5), 3));

/** The calendar day a moment falls on where the reader is, so a Pokémon caught yesterday evening is a day old. */
const dayOf = (time: number) => Math.floor((time - new Date(time).getTimezoneOffset() * 60_000) / 86_400_000);

/**
 * The fast move and the two charged moves by slot, from the export's own numbers: null for an empty slot, and
 * `undefined` for a move the game data has no name for, which is a move all the same — one Niantic added since the
 * game master was last vendored.
 */
function slotsOf(data: Collection['data'], row: Row): (string | null | undefined)[] {
  return [row.raw.move1, row.raw.move2, row.raw.move3].map((id) => (id === 0 ? null : data.moveNumbers[id]));
}

/**
 * Whether any of these moves is one `test` holds of, by its type. A move the game data has no type for is unknown, so
 * it leaves the answer unsure unless another move settles it.
 */
function anyMove(
  data: Collection['data'],
  moves: readonly (string | null | undefined)[],
  test: (type: string) => boolean,
): Answer {
  let unknown = false;

  for (const move of moves) {
    const type = move == null ? undefined : data.combat[move]?.type;

    if (move !== null && type === undefined) {
      unknown = true;
    } else if (type !== undefined && test(type)) {
      return true;
    }
  }

  return unknown ? null : false;
}

/**
 * The value a range reads of one Pokémon, as the lowest and highest it could be: one number where the export settles
 * it, a span where it only narrows it, and null where the Pokémon holds no value at all on a `sparse` range: a species
 * that cannot hold one, a Pokémon with no Max moves, or a Max move still locked.
 */
type Value = readonly [number, number] | null;

/**
 * A Pokémon's Max move levels, or `none` for one with no Max moves.
 *
 * Every Max Pokémon has its attack from the start, as the community phrase list says, so an attack the export leaves
 * out is level 1 all the same. The export does not mark a Crowned Zacian, Crowned Zamazenta or Eternatus as able to
 * Dynamax but does list its Max moves, which is how `maxmove1-` finds them, as the list says it does.
 */
function maxMovesOf(row: Row): MaxMoves | 'none' {
  const moves = row.maxMoves;

  if (row.max === null && moves.attack === 0 && moves.guard === 0 && moves.spirit === 0) {
    return 'none';
  }

  return { ...moves, attack: Math.max(moves.attack, 1) };
}

/**
 * The level of one Max move, or null while it is still locked: a level runs from 1, as its range does, so a locked move
 * holds none and no span finds it, `maxguard-1` no more than the `maxguard1` it is written as.
 */
function maxLevel(row: Row, kind: keyof MaxMoves): Value {
  const moves = maxMovesOf(row);
  const level = moves === 'none' ? 0 : moves[kind];

  return level === 0 ? null : [level, level];
}

/** How many of the three Max moves are unlocked, which `dynamax{N}` and `gigantamax{N}` count. */
function unlocked(row: Row): Value {
  const moves = maxMovesOf(row);
  const count = moves === 'none' ? 0 : [moves.attack, moves.guard, moves.spirit].filter((level) => level > 0).length;

  return [count, count];
}

/** Every Pokémon judged against one collection. */
export function judging({ rows, data, now }: Collection) {
  const counts = new Map<number, number>();

  for (const row of rows) {
    if (row.dex !== null) {
      counts.set(row.dex, (counts.get(row.dex) ?? 0) + 1);
    }
  }

  const megas = new Set(data.megas.map((mega) => mega.dex));

  // Each Mega by its species and kind, which is how a stored Pokémon names the one it took last.
  const megaByKind = new Map(data.megas.map((mega) => [`${mega.dex}|${mega.tempEvolution}`, mega]));

  /*
   * The move in a Pokémon's fourth slot, which `@4` reads: its Mega's mega move while the Mega Evolution lasts. Null
   * once it ends, for a Pokémon never Mega Evolved and for a Mega the game master gives no mega move; undefined for a
   * Mega the game master does not know, which may hold one.
   *
   * That the slot empties as the Mega Evolution ends is inferred rather than checked against the game. The user's
   * export holds two Mewtwo last Mega Evolved into Mega Mewtwo Y, and the user reported a fourth move on the one still
   * Mega Evolved; the other's ended in July 2026, and nothing says whether the game still finds Future Sight+ on it.
   */
  const megaMoveOf = (row: Row): string | null | undefined => {
    const last = row.tempEvolution;

    if (last === null || last.until <= now) {
      return null;
    }

    const mega = row.dex === null ? undefined : megaByKind.get(`${row.dex}|${last.kind}`);

    return mega === undefined ? undefined : (mega.megaMove ?? null);
  };

  // One form of a Pokémon's dex is enough to settle its family: every form of a species shares it. Evolution branches
  // live on each form, since the costumed and regional forms carry their own — mostly empty, as a costumed Pikachu
  // evolves nowhere.
  const formByKey = new Map<string, Form>();

  for (const form of data.forms) {
    formByKey.set(`${form.dex}|${form.form ?? ''}`, form);
  }

  // A known costume names its own form in the game master, which carries the costume's own branches; prefer that over
  // the row's `form`. A costume with more than one candidate, as one numbered past the vended `costumes` table has, or
  // with a name the game master has no form for falls back to the base form, which `evolvesBy` then weighs against the
  // non-form costume variants it could be wearing.
  const formOf = (row: Row): Form | null => {
    if (row.dex === null) {
      return null;
    }

    if (row.costume !== null && row.costume.length === 1) {
      const byCostume = formByKey.get(`${row.dex}|${row.costume[0]}`);

      if (byCostume !== undefined) {
        return byCostume;
      }
    }

    return formByKey.get(`${row.dex}|${row.form ?? ''}`) ?? null;
  };

  // Whether a move in one of these slots is one no TM teaches the Pokémon's form, which is what `@special` asks:
  // Niantic's help gives "a Mewtwo with Shadowball or a Purified Pokémon with Return", and the community phrase list
  // Elite TM moves, legacy moves, Frustration and Return. A move missing from the form's pool altogether is legacy, as
  // an Altered Forme Dialga's Roar of Time is.
  //
  // That every move no TM teaches is special, however the Pokémon came by it, is inferred rather than checked against
  // the game: the game master marks nothing else a legacy move could be found by, and the Special moves preset rules
  // out Smeargle, which no TM teaches anything, as though every one turned up. So this takes in Rayquaza's Dragon
  // Ascent and what a change of form hands over, as Black Kyurem's Freeze Shock, as well.
  const special = (row: Row, moves: readonly (string | null | undefined)[]): Answer => {
    const form = formOf(row);
    let unread = false;

    for (const move of moves) {
      if (move === null) {
        continue;
      }

      if (move === undefined || form === null) {
        unread = true;
        continue;
      }

      const pooled = form.moves.find((one) => one.name === move);

      if (pooled === undefined || pooled.special === true) {
        return true;
      }
    }

    return unread ? null : false;
  };

  // Every move with an Adventure Effect, by name.
  const adventure = new Set(data.adventure);

  // Every background a trainer's profile can show, by number.
  const profiles = new Set(data.profileBackgrounds);

  // Every non-form costume for each dex, by the name it is listed under: a costume with both an evolvable icon and a
  // `_NOEVOLVE` one has two entries, one per variant. Form-costumes are left out (their `evolves` is null), since
  // their own `evolutions` on the Form settle the chip without weighing variants.
  const nonFormCostumesByDex = new Map<number, { name: string; evolves: boolean }[]>();

  for (const costume of data.costumeIcons) {
    if (costume.evolves === null) {
      continue;
    }

    const entry = { name: costume.name, evolves: costume.evolves };
    const bucket = nonFormCostumesByDex.get(costume.dex);

    if (bucket === undefined) {
      nonFormCostumesByDex.set(costume.dex, [entry]);
    } else {
      bucket.push(entry);
    }
  }

  // Each evolution kind read off the branches the form carries: `item`'s a King's Rock or a Metal Coat, `trade`'s the
  // free-after-trade line Haunter to Gengar is on, `quest`'s a buddy task — hearts for Mantyke, kilometres and
  // buddy-time for Espeon. A form the game master records no branch for — a terminal evolution, as Vaporeon — is `no`
  // for every kind, which is the right answer.
  //
  // Costumes split two ways. A form-costume (the game master's own `isCostume` form) carries its own `evolutions`:
  // the Mtiara Eevee has none, the Halloween 2026 01 Zubat evolves to Golbat. A non-form costume — one
  // `pogo_assets` draws as `pm25.cHOLIDAY_2016.icon.png` — is either evolvable (the costume follows the base form's
  // chain) or `_NOEVOLVE` (nothing evolves at all), and a dex can have both variants of one costume name.
  //
  // A non-form costume the export numbers is exact, since the game's enum numbers each variant apart:
  // `JAN_2020_NOEVOLVE` cannot evolve, and `HOLIDAY_2016` follows the base form's chain. One numbered past the vended
  // enum leaves a list of candidates, or a single name the game master has no form for. Each non-form candidate gives
  // either `false` (if `_NOEVOLVE`) or the base form's answer (if evolvable), and the chip settles whenever every
  // candidate agrees. A null `row.costume`, where `formName` named no form-costume and `enumCostumes` found no non-form
  // candidate, is a costume the game master does not know, and nothing here can say what the game would do with it.
  const evolvesBy = (row: Row, kind: 'item' | 'trade' | 'quest'): Answer => {
    if (row.dex === null) {
      return null;
    }

    // A single known form-costume, or no costume at all: the form's own branches settle it.
    const settled =
      row.costume !== null &&
      (row.costume.length === 0 || (row.costume.length === 1 && formByKey.has(`${row.dex}|${row.costume[0]}`)));

    if (settled) {
      const form = formOf(row);

      return form === null ? null : form.evolutions.some((evolution) => evolution[kind]);
    }

    const base = formByKey.get(`${row.dex}|${row.form ?? ''}`);
    const baseAnswer = base === undefined ? null : base.evolutions.some((evolution) => evolution[kind]);
    const numbered = data.costumes[row.raw.costume];

    if (numbered !== undefined && row.costume?.length === 1 && row.costume[0] === numbered.name) {
      return numbered.evolves ? baseAnswer : false;
    }

    // Enum-only: the costume is one the game master has no form for and no non-form name to enumerate. Nothing to
    // weigh, so the chip stays unsure.
    if (row.costume === null) {
      return null;
    }

    // Non-form variants: aggregate those matching any of the row's names.
    const variants = nonFormCostumesByDex.get(row.dex) ?? [];
    const candidates = variants.filter((variant) => row.costume?.includes(variant.name));

    if (candidates.length === 0) {
      return null;
    }

    const hasNoEvolve = candidates.some((variant) => !variant.evolves);
    const hasEvolvable = candidates.some((variant) => variant.evolves);

    if (!hasEvolvable) {
      return false;
    }

    if (!hasNoEvolve) {
      return baseAnswer;
    }

    // Both variants are possible: `_NOEVOLVE` says no, evolvable says baseAnswer, so the chip settles iff baseAnswer
    // is also no.
    return baseAnswer === false ? false : null;
  };

  // Every family a vended species' folded name starts with — Eevee's as `eevee`, `eeve`, `eev`, `ee`, `e` — so `+eev`
  // can read the family it marks by taking the species whose folded name starts with `eev`. A family is listed once
  // per starting text, since every form of one shares it; one that reads the row's family out of the many answers
  // `+<name>` holds on it.
  const familiesByStart = new Map<string, Set<string>>();

  for (const form of data.forms) {
    const folded = fold(form.species);

    for (let length = 1; length <= folded.length; length++) {
      const prefix = folded.slice(0, length);
      let families = familiesByStart.get(prefix);

      if (families === undefined) {
        families = new Set();
        familiesByStart.set(prefix, families);
      }

      families.add(form.family);
    }
  }

  const known = (exact: number | null | undefined): Value => (exact == null ? unknown : [exact, exact]);
  const unknown: Value = [-Infinity, Infinity];

  function value(id: string, row: Row): Value {
    switch (id) {
      case 'cp':
        return known(row.cp);
      case 'hp':
        return known(row.hp);
      case 'dex':
        return known(row.dex);
      case 'ivattack':
        return known(barOf(row.iv.attack));
      case 'ivdefense':
        return known(barOf(row.iv.defense));
      case 'ivhp':
        return known(barOf(row.iv.stamina));
      case 'buddylevel':
        // The export marks a Best Buddy, and a Pokémon that has walked as a buddy has been one. Nothing tells a Good
        // Buddy from an Ultra one, and one that never walked could still have been fed.
        return row.bestBuddy
          ? known(BEST_BUDDY)
          : row.buddyKm !== null && row.buddyKm > 0
            ? [1, BEST_BUDDY - 1]
            : [0, BEST_BUDDY - 1];
      case 'megalevel':
        return row.dex === null ? unknown : megas.has(row.dex) ? known(row.megaLevel) : null;

      // The export marks every Pokémon that can Dynamax, so one it does not mark holds no count of Max moves at all.
      case 'dynamaxmoves':
        // The community phrase list has `dynamax1-` as "only dynamax species", so a Gigantamax Pokémon is a hard
        // `no` here even though the game lets its species Dynamax too. `maxmove1-` is what finds everything useable
        // in a Max Battle, and stays with its two siblings below.
        return row.max === 'dynamax' ? unlocked(row) : null;
      case 'gigantamaxmoves':
        return row.max === 'gigantamax' ? unlocked(row) : null;
      case 'maxmove':
        return maxLevel(row, 'attack');
      case 'maxguard':
        return maxLevel(row, 'guard');
      case 'maxspirit':
        return maxLevel(row, 'spirit');
      case 'count':
        return row.dex === null ? unknown : known(counts.get(row.dex));
      case 'age':
        return known(dayOf(now) - dayOf(row.caught));
      case 'year':
        return known(new Date(row.caught).getFullYear());
      default:
        return unknown;
    }
  }

  function term(id: string, row: Row): Answer {
    const types = row.dex === null ? null : row.types.map((one) => one.toLowerCase());
    const stars = starsOf(row.iv.attack + row.iv.defense + row.iv.stamina);
    const region = row.dex === null ? null : regionOf(row.form);
    const species = row.dex === null ? undefined : SPECIES.get(row.dex);
    const generation = GENERATIONS.find(({ number }) => `gen${number}` === id);

    if (generation) {
      return row.dex === null ? null : row.dex >= generation.first && row.dex <= generation.last;
    }

    const typed = /^(weak|strong|move)?([a-z]+)$/.exec(id);
    const type = typed?.[2] !== undefined && data.effectiveness[titleise(typed[2])] ? titleise(typed[2]) : null;

    if (type !== null) {
      const slots = slotsOf(data, row);

      switch (typed?.[1]) {
        case 'weak':
          return types === null ? null : effectiveness(data, type, row.types) > 1;
        case 'strong':
          return anyMove(data, slots.slice(0, 2), (move) => effectiveness(data, move, [type]) > 1);
        case 'move':
          return anyMove(data, slots, (move) => move === type);
        default:
          return types === null ? null : types.includes(type.toLowerCase());
      }
    }

    switch (id) {
      case 'shiny':
        return row.shiny;
      case 'lucky':
        return row.lucky;
      case 'costume':
        // Null is a costume the export names by its enum alone, which is still a costume.
        return row.costume === null || row.costume.length > 0;
      case 'candyxl':
        // Past 40 on the level the page draws, power-ups and all, which the export keeps in `additionalCpMultiplier`.
        return ATOMS.get('level')?.judge('40.5-', row) ?? null;
      case 'legendary':
        return species?.legendary ?? null;
      case 'mythical':
        return species?.mythical ?? null;
      case 'ultrabeast':
        return species?.ultraBeast ?? null;
      case 'eggsonly':
        return species?.baby ?? null;
      case 'shadow':
        return row.shadow;
      case 'purified':
        return row.purified;
      case 'megaevolve':
        // The game asks whether there is the Mega Energy to evolve this one now, which the export does not carry, so
        // only a species with no Mega is a settled no.
        return row.dex === null || megas.has(row.dex) ? null : false;
      case 'item':
        return evolvesBy(row, 'item');
      case 'tradeevolve':
        return evolvesBy(row, 'trade');
      case 'evolvequest':
        return evolvesBy(row, 'quest');

      case 'fusion': {
        const form = formOf(row);

        return form === null ? null : form.fusion === true;
      }

      // The game reads these two as the shortcuts for `dynamax1-` and `gigantamax1-`, which the export settles.
      case 'dynamax':
        // Only pure-Dynamax Pokémon, per the community phrase list — `gigantamax` is the chip for the other kind.
        return row.max === 'dynamax';
      case 'gigantamax':
        return row.max === 'gigantamax';

      case 'star0':
      case 'star1':
      case 'star2':
      case 'star3':
      case 'star4':
        return `star${stars}` === id;
      case 'secondmove':
        return row.raw.move3 === 0;
      case 'special':
        return special(row, slotsOf(data, row));

      // The three moves the Pokémon holds, as `@special` and a type behind `@` read them. Mega Mewtwo X and Y's mega
      // moves have an Adventure Effect too, but the community phrase list has `@4` working for a move's name and not
      // for a type or `special`, so the game's own checks of a moveset look like they leave the mega move out. Inferred
      // rather than checked, as is whether an Altered Forme Dialga's legacy Roar of Time counts as an Origin Forme's.
      case 'adventureeffect': {
        const slots = slotsOf(data, row);

        return slots.some((move) => move != null && adventure.has(move)) || (slots.includes(undefined) ? null : false);
      }

      case 'traded':
        return row.traded;
      case 'hatched':
        return row.hatched;
      case 'party':
        return row.party;
      case 'defender':
        return row.defender;
      case 'hypertraining':
        // Off the export's `isActivelyTraining`, which no export seen yet has true: `Mon` says why it is read so.
        return row.training;
      case 'background':
        return row.background !== 'none';

      // A card's kind and whether the profile can show it come from the game master, so only a card newer than it is
      // unsure.
      case 'locationbackground':
        return row.background === null ? null : row.background === 'location';
      case 'specialbackground':
        return row.background === null ? null : row.background === 'special';
      case 'profilebackground':
        return row.background === 'none' ? false : row.background === null ? null : profiles.has(row.raw.locationCard);
      case 'favorite':
        return row.favourite;
      case 'tagged':
        return row.tags.length > 0;
      case 'remotetrade':
        // The game completes a tag name, as `#keep` finds `keepers` below, so a tag of the reader's own called
        // `Remote Trades` answers too.
        return tagged('remote trade', row);
      case 'male':
      case 'female':
      case 'genderunknown':
        // `none`, the Eternatus the export leaves without a gender, is none of the three.
        return row.gender === null ? null : row.gender === id;
      case 'xxs':
      case 'xs':
      case 'xl':
      case 'xxl':
        return row.size === null ? null : row.size === id.toUpperCase();
      case 'kanto':
      case 'johto':
      case 'hoenn':
      case 'sinnoh':
      case 'unova':
      case 'kalos':
      case 'alola':
      case 'galar':
      case 'hisui':
      case 'paldea':
        return row.dex === null ? null : region === id || homeOf(row.dex, region) === id;
      case 'raid':
      case 'remote':
      case 'exraid':
      case 'megaraid':
      case 'primalraid':
      case 'research':
      case 'rocket':
      case 'gbl':
      case 'snapshot':
        return originAnswer(id, row, megas);
      default:
        return null;
    }
  }

  function byName(text: string, row: Row): Answer {
    if (text.startsWith('+')) {
      // `+<name>` picks out a family — every form in an evolutionary line shares one, so `+eevee` finds Eevee and
      // every Eeveelution — and the game reads a prefix as the name itself: `+char` the three species the `+` on
      // `charmander` would, every family ending in a species starting with `char`. Fall to unsure where the row's
      // family cannot be looked up (an unknown species) or where no vended species starts with the typed text (an
      // unreleased species the game may know of).
      const form = formOf(row);
      const asked = fold(text.slice(1));

      if (form === null) {
        return null;
      }

      const families = familiesByStart.get(asked);

      return families === undefined ? null : families.has(form.family);
    }

    /*
     * `IDS_BY_TERM`'s doc comment has it: the game tells no chip from the same word typed, so a name pill holding
     * `dark` is the Dark type, and `@fire`, `@special`, `@weather` and `@3move` are the chips the Move box stands
     * in for. Read the pill the way `parse.ts`'s `pill` reads the same text — otherwise the grid disagrees with the
     * typed query that writes it. The slotted `@3fire` form and `#tag` lookup are not in the catalogue, so they
     * fall through to the `@` and `#` branches below.
     */
    const asTerm = IDS_BY_TERM.get(text.toLowerCase());

    if (asTerm !== undefined) {
      return term(asTerm, row);
    }

    if (text.startsWith('#')) {
      return tagged(text.slice(1), row);
    }

    if (text.startsWith('@')) {
      const [, digit, rest = ''] = /^@([1-4])?(.*)$/s.exec(text) ?? [];
      const slot = digit === undefined ? null : Number(digit);

      /*
       * A type, `special` or `weather` wins over a move of the same name, per the Move panel's help: `@3fire`
       * asks for a Fire-type move in slot 3, not a move whose name starts with Fire. A type (id `move<type>`) and
       * `special` narrow to the picked slot; `weather` cannot be judged in any slot, so it goes to the term.
       */
      const typeTerm = IDS_BY_TERM.get(`@${rest.toLowerCase()}`);

      /*
       * Slot 4 is the mega move, and the Move panel's help has it taking a move's name and nothing else: the community
       * phrase list has `@4` not working with a type, `special` or `weather`, without saying what the game finds
       * instead, so those stay unsure.
       */
      if (slot === 4) {
        const move = megaMoveOf(row);

        return typeTerm !== undefined || move === undefined ? null : move !== null && starts(move, rest);
      }

      if (typeTerm !== undefined) {
        if (slot !== null && typeTerm === 'special') {
          return special(row, [slotsOf(data, row)[slot - 1]]);
        }

        if (slot === null || !typeTerm.startsWith('move')) {
          return term(typeTerm, row);
        }

        const type = titleise(typeTerm.slice('move'.length));

        return anyMove(data, [slotsOf(data, row)[slot - 1]], (m) => m === type);
      }

      const slots = slotsOf(data, row);
      const asked = slot === null ? slots : [slots[slot - 1]];

      return asked.some((move) => move != null && starts(move, rest)) || (asked.includes(undefined) ? null : false);
    }

    /*
     * A bare word is a tag's name as much as a species' or a nickname's: the community phrase list's `{tag}` row is
     * "Pokemon tagged with {tag} tag", the tag `#` finds. That list notes the game completing a tag's name on its
     * `#{tag}` row alone, so whether `keep` finds a tag called `Keepers` is inferred rather than written down, and
     * taken the way a bare word already matches the start of a name. The export names every tag, so a tag only ever
     * adds a yes.
     */
    const named = [row.species, row.nickname].some((one) => one !== null && starts(one, text)) || tagged(text, row);

    return named || (row.species === null ? null : false);
  }

  function leaf(node: Leaf, row: Row): Answer {
    if (node.kind === 'term') {
      return term(node.id, row);
    }

    if (node.kind === 'name') {
      return byName(node.text.trim(), row);
    }

    if (node.kind === 'atom') {
      // Local-only atom: the registered judge decides, or unsure where the name is unknown — an atom reaches here only
      // through the parser's registered-name rule, so this is the internal-inconsistency path rather than a reader's
      // error.
      return ATOMS.get(node.name)?.judge(node.value, row) ?? null;
    }

    if (whole(node)) {
      return true;
    }

    const read = RANGES_BY_ID.has(node.id) ? value(node.id, row) : unknown;

    if (read === null) {
      return false;
    }

    // Either end left open is open, and two ends filled the wrong way round are the span `tree.js` swaps them into.
    const { from, to } = node;
    const [low, high] =
      from == null
        ? [-Infinity, to ?? Infinity]
        : to == null
          ? [from, Infinity]
          : [Math.min(from, to), Math.max(from, to)];
    const [least, most] = read;

    return least >= low && most <= high ? true : most < low || least > high ? false : null;
  }

  return function judge(node: Node, row: Row): Verdict {
    if (!isGroup(node)) {
      // A pill that writes nothing asks nothing, which is the search for everything.
      if (leafText(node) === null) {
        return 'yes';
      }

      const answer = leaf(node, row);

      return verdict(answer === null ? null : answer !== node.negated);
    }

    const verdicts = node.parts.map((part) => judge(part, row));
    const settles = node.junction === 'all' ? 'no' : 'yes';

    if (verdicts.includes(settles)) {
      return settles;
    }

    // An empty group asks nothing, so an `any` of nothing is the search for everything as much as an `all` is.
    return verdicts.includes('unsure') ? 'unsure' : settles === 'no' || verdicts.length === 0 ? 'yes' : 'no';
  };
}
