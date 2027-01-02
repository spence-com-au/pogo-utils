/**
 * A query asked of the reader's own Pokémon, read off PGSharp's export rather than typed into the game.
 *
 * **Three answers, not two.** The export and the bundled game data know most of what a search asks but not all of it:
 * nothing here knows which kind of raid a Pokémon came from, its buddy level short of Best Buddy, or the weather
 * where the reader is. `terms.ts` marks each pill that asks one with `leftToGame` and says why. A pill asked one of
 * those is `unsure`, and it stays unsure only where it could change the answer — Kleene's logic, so a `no` anywhere in
 * an `all` is a `no` and a `yes` anywhere in an `any` is a `yes` whatever sits beside it. Turning a pill round swaps
 * `yes` and `no`, except on a Mega level (`holdsNone`), and leaves `unsure` as it is, which is why a pill that cannot
 * be judged is not simply dropped: `!evolve` dropped would match everything, where every Pokémon it touches is one this
 * cannot answer for.
 *
 * Where the game's own matching is not written down this takes the reading that is likeliest and says so beside it: a
 * name matches the start of a species, of a later word in one or of a nickname, `@move` the start of a move's name, and
 * `>type` counts the fast move and the first charged move only, as the community phrase list reports.
 */

import { effectiveness, type Form, type GameData } from '../core/game-master.mts';
import { maybeCostumed } from '../pokemon/costumes.js';
import { GENERATIONS, regionIn } from '../pokemon/generations.js';
import { fold, titleise } from '../pokemon/names.js';
import POKEMON from '../pokemon/pokedex.js';
import { regionOf, VARIANT_REGIONS } from '../pokemon/regions.js';
import { remembered } from '../remembered.js';
import { type MaxMoves, type Origin, type Row, type Slot } from '../inventory/snapshot.mts';
import { ATOMS, inLine, ivTotal, quoted, tagged, type Answer } from './atoms.js';
import { EARLY_REGIONS, excludedFrom, swallowing } from './clauses.js';
import { same, starts, startsAsWritten, startsWord } from './kinds.js';
import { dexOf } from './species.js';
import { IDS_BY_TERM, NO_SECOND_MOVE, RANGES_BY_ID, readsAsTag, TERMS_BY_ID } from './terms.js';
import { isGroup, leafText, whole, type Leaf, type Node } from './tree.js';

export type Verdict = 'yes' | 'no' | 'unsure';

/** What a search is judged against: every Pokémon the reader has, the game data and the time it is asked at. */
export interface Collection {
  rows: readonly Row[];
  data: Pick<GameData, 'adventure' | 'costumeIcons' | 'effectiveness' | 'forms' | 'megas'>;
  now: number;
}

/** `text` folded as `fold` has it but for a plus, which stays. */
const plussed = (text: string) => text.split('+').map(fold).join('+');

/**
 * Whether a move's name starts with what was typed. `starts` drops a plus with the rest of the punctuation, and here it
 * is all that tells Aeroblast, Aeroblast+ and Aeroblast++ apart.
 */
const moveStarts = (move: string, typed: string) => starts(move, typed) && plussed(move).startsWith(plussed(typed));

const verdict = (answer: Answer): Verdict => (answer === null ? 'unsure' : answer ? 'yes' : 'no');

type OriginTerm = 'raid' | 'rocket' | 'gbl' | 'snapshot' | 'hatched' | 'wild' | 'postcard' | 'research';

/**
 * Each origin mapped to the Search page's origin term that answers `yes` on it, or to `null` where no Search pill names
 * it: no origin recorded, the tutorial starter, a Power Spot, an Incense or Lure encounter, a Max Battle, a stamp
 * rally's reward. `ORIGINS` in `snapshot.mts` says what each is.
 *
 * No origin recorded is `no` because in-game search says so. A Pokémon caught when its species came only from raids can
 * have no `originDetail`, and a search that finds it in the game no longer does with
 * `&raid,research,rocket,gbl,snapshot` added. The same goes for one in case 0 and for a stamp rally's reward, while a
 * later catch of that species in case 3 still turns up under `raid`.
 */
const ORIGIN_TERMS: Record<Origin | 'none', OriginTerm | null> = {
  none: null,
  wild: 'wild',
  egg: 'hatched',
  raid: 'raid',
  quest: 'research',
  vsseeker: 'gbl',
  invasion: 'rocket',
  photobomb: 'snapshot',
  tutorial: null,
  postcard: 'postcard',
  station: null,
  incense: null,
  disk: null,
  breadbattle: null,
  stampcollection: null,
};

/**
 * The answer an origin term reads off how the Pokémon was caught. `raid`, `rocket`, `gbl`, `snapshot` and `research`
 * fall straight out of the mapping — the origin is one of them, or none of them for one no pill names, which is `no`
 * either way. The sub-raid terms (`remote`, `exraid`, `megaraid`, `primalraid`) stay unsure on a raid catch, since
 * the export does not say which kind of raid, and read `no` where the Pokémon is not from a raid at all.
 *
 * An origin past `ORIGINS` is a kind of catch newer than it, which might be one the game counts under a pill, so it
 * stays unsure.
 *
 * The id for Remote raid is `remote` rather than `remoteraid`, which is the typed term the parser folds into it —
 * `terms.ts` reads `id: 'remote', term: 'remoteraid'` for the pill.
 */
function originAnswer(
  id: 'raid' | 'remote' | 'exraid' | 'megaraid' | 'primalraid' | 'research' | 'rocket' | 'gbl' | 'snapshot',
  row: Row,
): Answer {
  if (row.origin === null) {
    return null;
  }

  const term = ORIGIN_TERMS[row.origin];

  if (id === 'remote' || id === 'exraid' || id === 'megaraid' || id === 'primalraid') {
    return term === 'raid' ? null : false;
  }

  return term === id;
}

/** Each species by its dex number, for the categories the game data does not carry. */
const SPECIES = new Map(Object.values(POKEMON).map((pokemon) => [pokemon.dex, pokemon]));

const REGIONS = Object.keys(VARIANT_REGIONS);

/** Each generation by the term that finds it, `gen1` for Kanto's. */
const GENERATION_BY_TERM = new Map(GENERATIONS.map((generation) => [`gen${generation.number}`, generation]));

/**
 * The region the game files a species under, as a region term reads it, or null where its regional form takes that
 * away. The community phrase list, quoted in `terms.ts`, has the early generations "permanently exclude regional
 * forms", so an Alolan Vulpix is not Kantonian, and makes Hisuian Decidueye, an Alola species, the one Pokémon two
 * regions find. So the home region holds for a species from Alola on whatever form it is in, and before that only in no
 * regional form.
 */
function homeOf(dex: number, region: string | null) {
  const home = regionIn(dex)?.toLowerCase() ?? null;

  return region !== null && home !== null && EARLY_REGIONS.includes(home) ? null : home;
}

/**
 * Whether a region term finds a Pokémon: the region of its regional form, or the one `homeOf` files it under. A form
 * the game data does not know may be a costume or a regional form of any region with variants, so null where those
 * differ: a Tyranitar in one is not in Kanto, and may be in Johto or in Paldea, while a Decidueye in one is in Alola
 * either way.
 */
function inRegion(dex: number, { form, unknownForm }: Row, id: string): Answer {
  const finds = (region: string | null) => region === id || homeOf(dex, region) === id;

  if (!unknownForm) {
    return finds(regionOf(form));
  }

  const ordinary = finds(null);

  return REGIONS.every((region) => finds(region) === ordinary) ? ordinary : null;
}

/**
 * Whether a Pokémon is in the form of one of `regions`, or null where its form is one the game data does not know,
 * which may be of any of them.
 */
export const formedIn = (regions: readonly string[], { form, unknownForm }: Row): Answer =>
  regions.length > 0 && (unknownForm ? null : regions.includes(regionOf(form) ?? ''));

/** The regions whose forms each search keeps out, worked out once for each as `DROPPED` is. */
const EXCLUDED = new WeakMap<Node, readonly string[]>();

function excluded(search: Node): readonly string[] {
  let regions = EXCLUDED.get(search);

  if (regions === undefined) {
    regions = excludedFrom(search);
    EXCLUDED.set(search, regions);
  }

  return regions;
}

/** The appraisal's star rating: 4 ★ is 45 points in all, 3 ★ is 37 or more, 2 ★ 30, 1 ★ 23, and 0 ★ the rest. */
const STARS = [0, 23, 30, 37, 45];

export const starsOf = (row: Row) => STARS.findLastIndex((floor) => ivTotal(row) >= floor);

/**
 * The year a Pokémon was caught, in UTC wherever the reader is. Checked in the game on 2026-12-11 at 09:50 AEDT
 * (#1606), `year2020` found 917, UTC's count, where Sydney's calendar gives 916.
 */
export const yearOf = (row: Row) => new Date(row.caught).getUTCFullYear();

/** Best Buddy as `buddylevel` numbers it, the top of its range. */
const BEST_BUDDY = 5;

/** An IV as the appraisal's bar draws it: empty at 0, then a segment for each 5 points, and full only at 15. */
const barOf = (iv: number) => (iv === 0 ? 0 : iv === 15 ? 4 : Math.min(Math.ceil(iv / 5), 3));

/**
 * A Pokémon's dex number: the game master's, or the one the export gives a species the game master lacks. That one
 * settles a dex span, a generation and `count`, none of which asks more of a species than its number, where every pill
 * that reads its types, its forms or its family stays unsure until the game master is vended again.
 */
const numberOf = (row: Row) => row.dex ?? row.number;

/** Whether any of these slots holds a move the game data has no name for, which is a move all the same. */
export const unnamed = (moves: readonly Slot[]) => moves.some((move) => typeof move === 'number');

/**
 * Whether a Pokémon carries a tag named `word`, the whole of the name in any case, which is how the game reads a word
 * with no `#` in front of it. In the game on 2026-12-11 (#1606), a tag's name typed bare found the 492 that carry it
 * and a letter short of it found none, and another word found the 35 with a nickname starting with it but none of the
 * 41 whose tag starts with it, which it finds behind a `#`. The name is not folded as a species' is: two of the game's
 * own words found the 260 and the 224 they are for, though 10 other Pokémon and 1 carry a tag spelling the word with a
 * symbol after it.
 */
const taggedAs = (word: string, row: Row) => {
  const lower = word.toLowerCase();

  return row.tags.some((tag) => tag.toLowerCase() === lower);
};

/** Whether each word a term or name is written as reads as a tag too, worked out the first time it is asked. */
const READS_AS_TAG = new Map<string, boolean>();

function asTag(written: string): boolean {
  let reads = READS_AS_TAG.get(written);

  if (reads === undefined) {
    reads = readsAsTag(written);
    READS_AS_TAG.set(written, reads);
  }

  return reads;
}

/**
 * Whether the game leaves this pill out of its search: an `@` with nothing after it but a digit, which needs no slot
 * of that number. `@3`, `!@3` and `@5` alone each find every Pokémon, yet `4,@3` and `4&!@3` both find the 164
 * Charmander alone, and so do `4,@`, `4,@1` and `4,@4` (#1588). No answer stands for that in both junctions, a `yes`
 * filling an `any` and a `no` emptying an `all`, so the pill is passed over in the group it sits in, as is a group of
 * nothing else. That group is the clause the game leaves it out of in a search's own shape, an `all` of `any`s, which
 * every typed search is read into.
 */
const drops = (node: Node): boolean =>
  isGroup(node)
    ? node.parts.length > 0 && node.parts.every(drops)
    : node.kind === 'name' && /^@\d?$/.test(node.text.trim());

/**
 * Whether the game drops a part of a search, and whether a pill asks nothing, one that writes nothing or one the game
 * drops, worked out once for each: a search is judged against every Pokémon, and writing out a span to see whether it
 * writes anything costs more than judging it.
 */
const DROPPED = new WeakMap<Node, boolean>();
const ASKS_NOTHING = new WeakMap<Leaf, boolean>();

function dropped(node: Node): boolean {
  let gone = DROPPED.get(node);

  if (gone === undefined) {
    gone = drops(node);
    DROPPED.set(node, gone);
  }

  return gone;
}

function asksNothing(node: Leaf): boolean {
  let nothing = ASKS_NOTHING.get(node);

  if (nothing === undefined) {
    nothing = leafText(node) === null || dropped(node);
    ASKS_NOTHING.set(node, nothing);
  }

  return nothing;
}

/**
 * Hidden Power, whose type is the Pokémon's own and not the Normal the game master gives it, and the types it never
 * takes. The export holds every one as move 281 with nothing to say which type, and no formula tried reproduces the
 * game's: Generation 2's from the attack and defence IVs, Generation 3's from the IVs' low bits, nor bits of the
 * Pokémon's `id`. Checked in the game on 2026-12-11 (#1606) over an export holding 483, `@normal` finds the 4,216 and
 * `@fairy` the 597 with another move of the type, and each other type finds from 20 to 37 more than its other moves,
 * 476 in all.
 */
const HIDDEN_POWER = 'Hidden Power';
const NEVER_HIDDEN_POWER = new Set(['Normal', 'Fairy']);

/**
 * A Pokémon with its Hidden Power, always a fast move, taken out, or null for one without it. A pill unsure of the
 * Pokémon that settles without the move had nothing but the move's type in doubt.
 */
export function withoutHiddenPower(row: Row): Row | null {
  const [fast, ...charged] = row.slots;
  const [, ...chargedTypes] = row.slotTypes;

  return fast === HIDDEN_POWER ? { ...row, slots: [null, ...charged], slotTypes: [null, ...chargedTypes] } : null;
}

/**
 * Whether the move in any of these slots, counted from 0, is one `test` holds of, by its type as `Row.slotTypes` gives
 * it. A move the game data has no type for is unknown, and so is Hidden Power wherever `test` holds of a type it can
 * take, so either leaves the answer unsure unless another move settles it.
 */
function anyMove(
  data: Collection['data'],
  row: Row,
  slots: readonly number[],
  test: (type: string) => boolean,
): Answer {
  let unknown = false;

  for (const slot of slots) {
    const type = row.slotTypes[slot] ?? null;

    if (row.slots[slot] === HIDDEN_POWER) {
      unknown ||= Object.keys(data.effectiveness).some((one) => !NEVER_HIDDEN_POWER.has(one) && test(one));
    } else if (typeof type === 'number') {
      unknown = true;
    } else if (type !== null && test(type)) {
      return true;
    }
  }

  return unknown ? null : false;
}

/**
 * The value a range reads of one Pokémon, as the lowest and highest it could be: one number where the export settles
 * it, a span where it only narrows it, and null where the Pokémon holds no value at all on a `sparse` range: one that
 * cannot Dynamax, one with no Max moves, or a Max move still locked. A Mega level is read once for each Mega.
 */
type Value = readonly [number, number] | null;

/**
 * A Pokémon's Max move levels, or `none` for one with no Max moves.
 *
 * Every Max Pokémon has its attack from the start, as the community phrase list says, so an attack the export leaves
 * out is level 1 all the same. The export does not mark a Crowned Zacian, Crowned Zamazenta or Eternatus as able to
 * Dynamax but does list its Max moves, which is how `maxmove1-` finds them, as the list says it does.
 */
export function maxMovesOf(row: Row): MaxMoves | 'none' {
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

/** The game data's forms, each by its dex number and its name, for `formIn` to find a Pokémon's in. */
export const formsByKey = ({ forms }: Pick<GameData, 'forms'>): ReadonlyMap<string, Form> =>
  new Map(forms.map((form) => [`${form.dex}|${form.form ?? ''}`, form]));

/**
 * The form of `row` as the game master has it, or null for a species it lacks.
 *
 * A known costume names its own form there, which carries the costume's own evolutions and, on an Armored Mewtwo, its
 * own stats, so that is preferred over the row's `form`. A costume with more than one candidate, as one numbered past
 * the vended `costumes` table has, or with a name the game master has no form for falls back to the base form.
 */
export function formIn(byKey: ReadonlyMap<string, Form>, { dex, form, costume }: Row): Form | null {
  if (dex === null) {
    return null;
  }

  const worn = costume?.length === 1 ? byKey.get(`${dex}|${costume[0]}`) : undefined;

  return worn ?? byKey.get(`${dex}|${form ?? ''}`) ?? null;
}

/** The Mega Evolution a Pokémon is in at `now`, null for none. The export goes on naming the last one after it ends. */
export const megaAt = ({ tempEvolution }: Row, now: number) =>
  tempEvolution !== null && tempEvolution.until > now ? tempEvolution : null;

/** Every Pokémon judged against one collection. */
export function judging({ rows, data, now }: Collection) {
  const counts = new Map<number, number>();

  for (const row of rows) {
    const number = numberOf(row);

    counts.set(number, (counts.get(number) ?? 0) + 1);
  }

  // Each Mega by its species and kind, which is how a stored Pokémon names the ones it has taken.
  const megaByKind = new Map(data.megas.map((mega) => [`${mega.dex}|${mega.tempEvolution}`, mega]));

  // The mega move of one of a Pokémon's Megas: null for a Mega the game master gives none, and undefined for one it
  // does not know, which may hold one.
  const megaMoveBy = (row: Row, kind: number): string | null | undefined => {
    const mega = row.dex === null ? undefined : megaByKind.get(`${row.dex}|${kind}`);

    return mega === undefined ? undefined : (mega.megaMove ?? null);
  };

  /*
   * The move in a Pokémon's fourth slot, which `@4` and a bare `@` read: its Mega's mega move while the Mega Evolution
   * lasts, and null once it ends and for a Pokémon never Mega Evolved. With two Mewtwo last Mega Evolved into Mega
   * Mewtwo Y and neither still Mega Evolved, `@4future` finds nothing in the game (#1483).
   */
  const megaMoveOf = (row: Row): string | null | undefined => {
    const mega = megaAt(row, now);

    return mega && megaMoveBy(row, mega.kind);
  };

  // One form of a Pokémon's dex is enough to settle its family: every form of a species shares it. Evolution branches
  // live on each form, since the costumed and regional forms carry their own — mostly empty, as a costumed Pikachu
  // evolves nowhere.
  const formByKey = formsByKey(data);

  // Where a costume leaves it at the base form, `evolvesBy` weighs that against the non-form costumes it could be.
  const formOf = (row: Row): Form | null => formIn(formByKey, row);

  /*
   * The Megas a Pokémon can take, by `tempEvolution` number: those its form's game master entry names, none on a
   * shadow, and null where the game data does not know the form.
   *
   * Checked in the game on 2026-12-11 (#1606): `mega0-`, which finds every Pokémon holding a Mega level, found 1,079
   * where the species alone made 1,110. The 31 it passed over were 7 shadows, 4 Alolan Raichu, 1 Galarian Slowbro and
   * 19 Armored Mewtwo, and it kept the 5 purified ones and the 9 Goggles 2026 Charizard.
   */
  const megasOf = (row: Row): readonly number[] | null => {
    const form = formOf(row);

    return form === null ? null : row.shadow ? [] : (form.tempEvolutions ?? []);
  };

  // Whether a move in one of these slots is one no TM teaches the Pokémon's form, which is what `@special` asks:
  // Niantic's help gives "a Mewtwo with Shadowball or a Purified Pokémon with Return", and the community phrase list
  // Elite TM moves, legacy moves, Frustration and Return. A move missing from the form's pool altogether is one no TM
  // teaches, as a Pikachu's Grass Knot is.
  //
  // Every move no TM teaches is special, however the Pokémon came by it, which takes in Rayquaza's Dragon Ascent and
  // what a change of form hands over. Checked in the game on 2026-12-11 (#1338): `@special&rayquaza` found both
  // Rayquaza holding Dragon Ascent, `@special&kyurem` Black and White Kyurem, `@special&dialga` and `@special&palkia`
  // every Origin Forme holding Roar of Time or Spacial Rend, and `@special` the Crowned Zacian and Zamazenta and the
  // Resolute Keldeo. Dusk Mane and Dawn Wings Necrozma went unchecked, since the account holds neither.
  const special = (row: Row, moves: readonly Slot[]): Answer => {
    const form = formOf(row);
    let unread = false;

    for (const move of moves) {
      if (move === null) {
        continue;
      }

      if (typeof move === 'number' || form === null) {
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

  // Every non-form costume for each dex, by the name it is listed under: a costume with both an evolvable icon and a
  // `_NOEVOLVE` one has two entries, one per variant. Form-costumes are left out (their `evolves` is null), since
  // their own `evolutions` on the Form settle the term without weighing variants.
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
  // Costumes split two ways. A form-costume (a form flagged `isCostume` or named for a year) carries its own
  // `evolutions`: the Mtiara Eevee has none, the Halloween 2026 01 Zubat evolves to Golbat. A non-form costume — one
  // `pogo_assets` draws as `pm25.cHOLIDAY_2016.icon.png` — is either evolvable (the costume follows the base form's
  // chain) or `_NOEVOLVE` (nothing evolves at all), and a dex can have both variants of one costume name.
  //
  // A non-form costume the export numbers is exact, since the game's enum numbers each variant apart:
  // `JAN_2020_NOEVOLVE` cannot evolve, and `HOLIDAY_2016` follows the base form's chain. One numbered past the vended
  // enum leaves a list of candidates. Each non-form candidate gives either `false` (if `_NOEVOLVE`) or the base form's
  // answer (if evolvable), and the term settles whenever every candidate agrees. A null `row.costume`, where `formName`
  // named no form-costume and `enumCostumes` found fewer than two non-form candidates, is a costume the game master
  // does not know, and nothing here can say what the game would do with it. Nor can it of a form the game master does
  // not know, which may be one.
  //
  // A branch the game keeps to one gender is one only that gender takes: `item&361` finds the 18 female Snorunt that
  // can become Froslass and not the 10 male ones, checked in the game on 2026-12-11 (#1606). A `_NOEVOLVE` costume the
  // form's `allowNoEvolve` names evolves as the ordinary form does: `item&176&costume` finds the one Togetic in April
  // 2020, which Togetic's names, where `item&281` finds 2 and so passes over the male Kirlia in Fall 2020, which
  // Kirlia's does not. A Pokémon whose gender the export leaves unset could go either way on a branch kept to one.
  //
  // The game's `item` asks for the candy the evolution costs too, which the export does not carry, so only a branch
  // costing none settles it. On a second account on 2026-12-11 (#1606), `item&513` found none of the 4 Pansear, which
  // `513&!countcandy50-` found all of, while `item&515` found both Panpour on the same Unova Stone and 50 candy, and
  // `item&!countcandy50-` found one Pokémon, a Zygarde, whose evolution costs Zygarde Cells alone. The first account
  // held the candy for every item evolver, so it matched there either way.
  const evolvesBy = (row: Row, kind: 'item' | 'trade' | 'quest'): Answer => {
    if (row.dex === null) {
      return null;
    }

    const branches = (form: Form): Answer => {
      const open = form.evolutions.filter((evolution) => evolution[kind]);
      const taken = open.filter((evolution) => evolution.gender === undefined || evolution.gender === row.gender);

      if (taken.length > 0) {
        return kind !== 'item' || taken.some((evolution) => evolution.noCandy) ? true : null;
      }

      return open.length > 0 && row.gender === null ? null : false;
    };

    if (maybeCostumed(row)) {
      return null;
    }

    // A single known form-costume, or no costume at all: the form's own branches settle it.
    const settled =
      row.costume !== null &&
      (row.costume.length === 0 || (row.costume.length === 1 && formByKey.has(`${row.dex}|${row.costume[0]}`)));

    if (settled) {
      const form = formOf(row);

      return form === null ? null : branches(form);
    }

    const base = formByKey.get(`${row.dex}|${row.form ?? ''}`);
    const baseAnswer = base === undefined ? null : branches(base);
    const allowed = new Set(base?.allowNoEvolve);

    if (row.costumeEvolves !== null) {
      return row.costumeEvolves || row.costume?.some((name) => allowed.has(name)) ? baseAnswer : false;
    }

    // Enum-only: the costume is one the game master does not know, on a species that has had fewer than two non-form
    // costumes to weigh in its place, so the term stays unsure.
    if (row.costume === null) {
      return null;
    }

    // Non-form variants: aggregate those matching any of the row's names.
    const variants = nonFormCostumesByDex.get(row.dex) ?? [];
    const candidates = variants
      .filter((variant) => row.costume?.includes(variant.name))
      .map((variant) => ({ ...variant, evolves: variant.evolves || allowed.has(variant.name) }));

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

    // Both variants are possible: `_NOEVOLVE` says no, evolvable says baseAnswer, so the term settles iff baseAnswer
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

  // The families of the species named so, for `family("pikachu")`, which wants the whole name.
  const familiesCalled = remembered(
    (name) => new Set(data.forms.flatMap(({ species, family }) => (same(species, name) ? [family] : []))),
  );

  /**
   * The species a name finds, by dex number, and their families, or null where `dexOf` leaves it to the folded name.
   * Compact writes the same numbers, and the signs `fold` drops are all that tell `nidoran♀` from Nidoran♂. Kept for
   * each name, as `dexOf` walks the whole dex.
   */
  const reached = new Map<string, { species: Set<number>; families: Set<string> } | null>();

  function reaching(name: string) {
    let found = reached.get(name);

    if (found === undefined) {
      const numbers = name === '' ? null : dexOf(name);
      const species = new Set(numbers);
      const families = data.forms.filter(({ dex }) => species.has(dex)).map(({ family }) => family);

      found = numbers === null ? null : { species, families: new Set(families) };
      reached.set(name, found);
    }

    return found;
  }

  /** Whether a Pokémon is in the family of the species named `name`, unsure as `+<name>` is where nothing says. */
  function familyNamed(name: string, row: Row): Answer {
    const form = formOf(row);
    const families = familiesCalled(name);

    return form === null || families.size === 0 ? null : families.has(form.family);
  }

  const known = (exact: number | null | undefined): Value => (exact == null ? unknown : [exact, exact]);
  const unknown: Value = [-Infinity, Infinity];

  /*
   * A Pokémon's Mega levels, one for each Mega it can take, which a `mega{N}` span finds it by when any one of them is
   * in it: 0 for a Mega it has never taken, and for one it has, the level the export gives where it has taken no other,
   * and anything from 1 up where it gives none or does not say which Mega its one level is of.
   *
   * Checked in the game on 2026-12-11 (#1606), where the export names a Mega taken on 171 Pokémon and gives a level on
   * 112 of them: `mega1-` found the 171. Of the 74 Mewtwo that can Mega Evolve, `mega1-&150` found the 48 that have
   * been Mega Mewtwo X or Y and `mega0&150` 73, taking in the 47 of those that have not been the other. `mega4` found
   * a Mewtwo the export gives no level.
   */
  const megaLevelsOf = (row: Row): Value[] => {
    const megas = megasOf(row);

    if (megas === null) {
      return [unknown];
    }

    const taken = row.megaEvolved;
    const level = taken.length === 1 ? row.megaLevel : null;
    const top = RANGES_BY_ID.get('megalevel')?.max ?? Infinity;

    return megas.map((kind) => (!taken.includes(kind) ? [0, 0] : level === null ? [1, top] : [level, level]));
  };

  function value(id: string, row: Row): Value {
    switch (id) {
      case 'cp':
        // The Mega's while a Mega Evolution lasts. With a Mewtwo of CP 4724 out as a Mega Mewtwo Y, the game listed it
        // at CP 7441 and found nothing for `adventureeffect&mewtwo&cp4724` (#1593), and `cp7441` found it (#3388).
        return known((megaAt(row, now) ?? row).cp);
      case 'hp':
        return known(row.hp);
      case 'dex':
        return known(numberOf(row));
      case 'ivattack':
        return known(barOf(row.iv.attack));
      case 'ivdefense':
        return known(barOf(row.iv.defense));
      case 'ivhp':
        return known(barOf(row.iv.stamina));
      case 'buddylevel':
        // The export marks a Best Buddy and no level below it. How far a Pokémon walked as a buddy says nothing either
        // way, checked in the game on 2026-12-11 (#1606): of 182 that had walked, `buddy1-` found 124, so at least 58
        // that walked are level 0, and `buddy1-&650-721` found 25 where 20 had walked, so some that never walked have
        // a level.
        return row.bestBuddy ? known(BEST_BUDDY) : [0, BEST_BUDDY - 1];
      case 'candykm':
        // The game master's distance for the form, which an Excited buddy keeps: with an Excited Rayquaza out,
        // `384&candykm20` finds every Rayquaza in the game and `384&!candykm20` none (#1491). The community phrase list
        // says an event that shortens the walk leaves it be too.
        return known(formOf(row)?.candyKm);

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
        return known(counts.get(numberOf(row)));

      // Whole 24-hour periods since the catch, wherever the reader is. Checked in the game on 2026-12-11 at 09:50 AEDT
      // (#1606), `age0` found 37 and `age0-7` 213, as periods do over the export, where calendar days in Sydney give 5
      // and 196 and calendar days in UTC 37 and 212.
      case 'age':
        return known(Math.floor((now - row.caught) / 86_400_000));

      case 'year':
        return known(yearOf(row));

      // Left to the game, for the reasons `terms.ts` gives them.
      default:
        return unknown;
    }
  }

  // What each term says of a type, read off its id the first time it is asked: `weakfire` a weakness to Fire, `fire`
  // the type itself, and null for a term that names no type.
  const typeTerms = new Map<string, { asks: string | undefined; type: string } | null>();

  const typeTermOf = (id: string) => {
    if (!typeTerms.has(id)) {
      const [, asks, name] = /^(weak|strong|move)?([a-z]+)$/.exec(id) ?? [];
      const type = name === undefined ? null : titleise(name);

      typeTerms.set(id, type !== null && data.effectiveness[type] ? { asks, type } : null);
    }

    return typeTerms.get(id) ?? null;
  };

  function term(id: string, row: Row): Answer {
    const species = row.dex === null ? undefined : SPECIES.get(row.dex);
    const generation = GENERATION_BY_TERM.get(id);

    if (generation) {
      return numberOf(row) >= generation.first && numberOf(row) <= generation.last;
    }

    const typed = typeTermOf(id);

    if (typed !== null) {
      const { asks, type } = typed;

      switch (asks) {
        case 'weak':
          return row.dex === null ? null : effectiveness(data, type, row.types) > 1;
        case 'strong':
          return anyMove(data, row, [0, 1], (move) => effectiveness(data, move, [type]) > 1);

        // The taught moves alone, though a bare `@` reads the mega move's name: with a Mega Clefable out, `@4moon`
        // finds it, but `@fairy&clefable` finds only the 6 taught a Fairy move, not it and its Moonblast+ (#1588).
        case 'move':
          return anyMove(data, row, [0, 1, 2], (move) => move === type);
        default:
          return row.dex === null ? null : row.types.some((one) => one.toLowerCase() === type.toLowerCase());
      }
    }

    switch (id) {
      case 'shiny':
        return row.shiny;
      case 'lucky':
        return row.lucky;
      case 'costume':
        // Null is a costume the export names by its enum alone, which is still a costume.
        return row.costume === null || row.costume.length > 0 || (maybeCostumed(row) ? null : false);
      case 'candyxl':
        return row.unboostedLevel > 40;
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
        // only a Pokémon with no Mega to take is a settled no.
        return megasOf(row)?.length === 0 ? false : null;
      case 'item':
        return evolvesBy(row, 'item');
      case 'evolvequest':
        return evolvesBy(row, 'quest');

      // A Pokémon already traded is left out, though its evolution is free by then. In the game on 2026-12-11 (#1606),
      // `tradeevolve` found 120 to the 121 the branches give and `tradeevolve&traded` none, the one left out a traded
      // Graveler. That was the only traded trade-evolver the account held, so that every traded one is left out is
      // inferred, and the likely reading: the term picks those a trade would make free, and a traded Pokémon cannot be
      // traded again.
      case 'tradeevolve':
        return row.tradedAt === null && evolvesBy(row, 'trade');

      case 'fusion': {
        const form = formOf(row);

        return form === null ? null : form.fusion === true;
      }

      // The game reads these two as the shortcuts for `dynamax1-` and `gigantamax1-`, which the export settles.
      case 'dynamax':
        // Only pure-Dynamax Pokémon, per the community phrase list — `gigantamax` is the term for the other kind.
        return row.max === 'dynamax';
      case 'gigantamax':
        return row.max === 'gigantamax';

      case 'star0':
      case 'star1':
      case 'star2':
      case 'star3':
      case 'star4':
        return `star${starsOf(row)}` === id;
      case 'secondmove':
        return row.slots[2] === null;
      case 'special':
        return special(row, row.slots);

      // A move it holds with an Adventure Effect, or a Mega it has ever taken whose mega move has one. In the game on
      // 2026-12-11 (#1338), `adventureeffect&mewtwo` found the 48 Mewtwo that have been Mega Mewtwo X or Y, whether or
      // not one is now, and none of the rest, Psystrike or not. Whether an Altered Forme Dialga's Roar of Time counts
      // as an Origin Forme's is unchecked, since the account holds none.
      case 'adventureeffect': {
        const megaMoves = row.megaEvolved.map((kind) => megaMoveBy(row, kind));

        return (
          [...row.slots, ...megaMoves].some((move) => typeof move === 'string' && adventure.has(move)) ||
          (unnamed(row.slots) || megaMoves.includes(undefined) ? null : false)
        );
      }

      case 'traded':
        return row.tradedAt !== null;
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
      // unsure. All three were checked in the game on 2026-12-10, as `profileBackgroundsOf` in `protocol.mts` says.
      case 'locationbackground':
        return row.background === null ? null : row.background === 'location';
      case 'specialbackground':
        return row.background === null ? null : row.background === 'special';
      case 'profilebackground':
        return row.profileBackground;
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
        return row.dex === null ? null : inRegion(row.dex, row, id);
      case 'raid':
      case 'remote':
      case 'exraid':
      case 'megaraid':
      case 'primalraid':
      case 'research':
      case 'rocket':
      case 'gbl':
      case 'snapshot':
        return originAnswer(id, row);

      // Left to the game, for the reasons `terms.ts` gives them.
      default:
        return null;
    }
  }

  /** A term, or where it is written as a word, a tag of that name, which the export always settles. */
  function termOrTag(id: string, written: string, row: Row): Answer {
    return (asTag(written) && taggedAs(written, row)) || term(id, row);
  }

  // What answers for each text read before as a name or a move's name and nothing else, which keeps whether it starts
  // each species and move: a list of a hundred is asked about every Pokémon in the export, and finding that out folds
  // both.
  const names = new Map<string, (row: Row) => Answer>();

  function naming(text: string) {
    const species = reaching(text)?.species;
    const beginsSpecies = remembered((name) => startsWord(name, text));

    // The start of a species' name, of a later word in it or of a nickname, or the whole of a tag's, where `#`
    // completes one. The export names every tag, so a tag only ever adds a yes.
    return (row: Row): Answer =>
      (species?.has(numberOf(row)) ?? (row.species !== null && beginsSpecies(row.species))) ||
      (row.nickname !== null && startsAsWritten(row.nickname, text)) ||
      (row.tags.length > 0 && taggedAs(text, row)) ||
      (row.species === null ? null : false);
  }

  /** What answers for a move asked for by its name, in the slot it is asked of or, for null, in any. */
  function moveNaming(slot: number | null, text: string) {
    const begins = remembered((move) => moveStarts(move, text));

    return (row: Row): Answer => {
      const asked = slot === null ? row.slots : row.slots.slice(slot - 1, slot);

      // With no slot, the mega move is asked as well: with a Mega Mewtwo Y out, `@future&mewtwo` finds it beside the
      // six taught Future Sight (#1483).
      const mega = slot === null || slot === 4 ? megaMoveOf(row) : null;

      return (
        (typeof mega === 'string' && begins(mega)) ||
        asked.some((move) => typeof move === 'string' && begins(move)) ||
        (slot === 3 && row.slots[2] === null && begins(NO_SECOND_MOVE)) ||
        (unnamed(asked) || mega === undefined ? null : false)
      );
    };
  }

  function byName(text: string, row: Row): Answer {
    const named = names.get(text);

    if (named !== undefined) {
      return named(row);
    }

    if (text.startsWith('+')) {
      // `+<name>` picks out a family — every form in an evolutionary line shares one, so `+eevee` finds Eevee and
      // every Eeveelution — and the game reads a prefix as the name itself: `+char` the three species the `+` on
      // `charmander` would, every family ending in a species starting with `char`. Fall to unsure where the row's
      // family cannot be looked up (an unknown species) or where no vended species starts with the typed text (an
      // unreleased species the game may know of).
      const form = formOf(row);
      const name = text.slice(1);

      if (form === null) {
        return null;
      }

      const families = reaching(name)?.families ?? familiesByStart.get(fold(name));

      return families === undefined || families.size === 0 ? null : families.has(form.family);
    }

    /*
     * `IDS_BY_TERM`'s doc comment has it: the game tells no term from the same word typed, so a name pill holding
     * `dark` is the Dark type, and `@fire`, `@special`, `@weather` and `@3move` are terms too. Read the pill the way
     * `parse.ts`'s `pill` reads the same text — otherwise the grid disagrees with the typed query that writes it. The
     * slotted `@3fire` form and `#tag` lookup are not in the catalogue, so they fall through to the `@` and `#`
     * branches below.
     */
    const asTerm = IDS_BY_TERM.get(text.toLowerCase());

    if (asTerm !== undefined) {
      return termOrTag(asTerm, text, row);
    }

    /*
     * `counter` and `@counter` are `count2-`, as the community phrase list has it and the note under the box says
     * (`swallowed` in `clauses.ts`), whatever Pokémon, tag or move has that name. It was not tried in the game.
     */
    const shortcut = swallowing(text);

    if (shortcut !== undefined) {
      const span: Leaf = { kind: 'range', id: shortcut.range, from: shortcut.from, to: null, negated: false };
      const spanned = (one: Row) => leaf(span, one);

      names.set(text, spanned);

      return spanned(row);
    }

    if (text.startsWith('#')) {
      return tagged(text.slice(1), row);
    }

    if (text.startsWith('@')) {
      // Digits after the first are a dex number, whichever slot the first names: `@14`, `@34`, `@44` and `@54`, there
      // being no fifth slot, each find the 164 Charmander (#1588), and `@444` the 2 Gloom (#1483).
      const dex = /^@\d(\d+)$/.exec(text);

      if (dex) {
        return numberOf(row) === Number(dex[1]);
      }

      const [, digit, rest = ''] = /^@([1-4])?(.*)$/s.exec(text) ?? [];
      const slot = digit === undefined ? null : Number(digit);

      /*
       * Slot 4 is the mega move, and the game reads what follows as a move's name and nothing else: with a Mega Mewtwo
       * Y out, `@4future` finds it alone, and `@4psychic`, `@4special` and, in the Windy weather that boosts its Future
       * Sight+, `@4weather` find nothing, not even it (#1483).
       *
       * In any other, a type, `special` or `weather` wins over a move of the same name, as the move slots' help
       * (`SLOT_HELP` in `complete.ts`) says of a type: `@3fire` asks for a Fire-type move in slot 3, not a move whose
       * name starts with Fire. A type (id `move<type>`) and `special` narrow to the picked slot; `weather` cannot be
       * judged in any slot, so it goes to the term. None of them starts with a digit, so `@33move` asks for a move
       * called `3move` and not for the term `@3move`.
       */
      const typeTerm = slot === 4 || /^\d/.test(rest) ? undefined : IDS_BY_TERM.get(`@${rest.toLowerCase()}`);

      if (typeTerm !== undefined) {
        if (slot !== null && typeTerm === 'special') {
          return special(row, row.slots.slice(slot - 1, slot));
        }

        if (slot === null || !typeTerm.startsWith('move')) {
          return term(typeTerm, row);
        }

        const type = titleise(typeTerm.slice('move'.length));

        return anyMove(data, row, [slot - 1], (m) => m === type);
      }

      const byMove = moveNaming(slot, rest);

      names.set(text, byMove);

      return byMove(row);
    }

    // A `<` or `>` in front of a whole type is a term, answered above, so what is left is a type half typed, such as
    // `>wat`. No species' name starts with either mark, but `starts` folds it off and would find Watchog.
    if (/^[<>]/u.test(text)) {
      return startsAsWritten(row.nickname ?? '', text) || taggedAs(text, row);
    }

    // What a text is read as goes by the text alone, so one that gets here for one Pokémon does for them all.
    const answers = naming(text);

    names.set(text, answers);

    return answers(row);
  }

  function leaf(node: Leaf, row: Row): Answer {
    if (node.kind === 'term') {
      return termOrTag(node.id, TERMS_BY_ID.get(node.id)?.term ?? '', row);
    }

    if (node.kind === 'name') {
      return byName(node.text.trim(), row);
    }

    if (node.kind === 'atom') {
      // Local-only atom: the registered judge decides, or unsure where the name is unknown — an atom reaches here only
      // through the parser's registered-name rule, so this is the internal-inconsistency path rather than a reader's
      // error.
      const atom = ATOMS.get(node.name);

      // An atom the game has a name for is judged as that name, which Copy writes for it, so the two cannot disagree:
      // `tag(keep)` as `#keep`, and `family(pika)` as `+pika`, whose family only the game master here can read.
      const written = atom?.native?.(node.value) ?? null;

      if (written !== null) {
        return byName(written, row);
      }

      // A `family(…)` the game has no name for finds the game's family, less any line of it that the value names no
      // species in.
      if (node.name === 'family') {
        const exact = quoted(node.value);
        const form = formOf(row);
        const kin = exact === null ? byName(`+${node.value}`, row) : familyNamed(exact, row);

        return form === null ? null : kin && inLine(node.value, form);
      }

      return atom?.judge(node.value, row) ?? null;
    }

    if (whole(node)) {
      return true;
    }

    // Either end left open is open, and two ends filled the wrong way round are the span `tree.js` swaps them into.
    const { from, to } = node;
    const [low, high] =
      from == null
        ? [-Infinity, to ?? Infinity]
        : to == null
          ? [from, Infinity]
          : [Math.min(from, to), Math.max(from, to)];

    const within = (read: Value): Answer => {
      if (read === null) {
        return false;
      }

      const [least, most] = read;

      return least >= low && most <= high ? true : most < low || least > high ? false : null;
    };

    if (node.id === 'megalevel') {
      const answers = megaLevelsOf(row).map(within);

      return answers.includes(true) || (answers.includes(null) ? null : false);
    }

    return within(reading(node.id, row));
  }

  /** What a range reads of one Pokémon, as a span asks it: `value`'s, and nothing known of a range not in the table. */
  function reading(id: string, row: Row): Value {
    return RANGES_BY_ID.has(id) ? value(id, row) : unknown;
  }

  /**
   * Whether a pill asks for a Mega level of a Pokémon with no Mega to take, which it is a `no` on ruled out as well. In
   * the community phrase list's words, "negated 'mega{N}' only returns pokemon capable of mega evolution, instead of
   * all pokemon", and `MISHANDLED` in `clauses.ts` tells the reader so. Checked in the game on 2027-01-02 (#3786):
   * `!mega1-` found 896 Pokémon, the 1,087 under `mega0-` less the 191 under `mega1-`.
   */
  const holdsNone = (pill: Leaf, row: Row) =>
    pill.kind === 'range' && pill.id === 'megalevel' && megasOf(row)?.length === 0;

  function verdictOn(node: Node, row: Row): Verdict {
    if (!isGroup(node)) {
      // A pill that writes nothing asks nothing, which is the search for everything, and so does one the game drops.
      if (asksNothing(node)) {
        return 'yes';
      }

      const answer = leaf(node, row);

      return verdict(answer === null ? null : answer !== node.negated && !holdsNone(node, row));
    }

    // The first part that settles the group settles it, whatever the parts after it say.
    const settles = node.junction === 'all' ? 'no' : 'yes';
    let asked = 0;
    let unsure = false;

    for (const part of node.parts) {
      if (dropped(part)) {
        continue;
      }

      const said = verdictOn(part, row);

      if (said === settles) {
        return settles;
      }

      asked++;
      unsure ||= said === 'unsure';
    }

    // An empty group asks nothing, so an `any` of nothing is the search for everything as much as an `all` is.
    return unsure ? 'unsure' : settles === 'no' || asked === 0 ? 'yes' : 'no';
  }

  /** What a search finds of a Pokémon, less the regional forms its region terms keep out of the whole of it. */
  function judge(search: Node, row: Row): Verdict {
    const said = verdictOn(search, row);

    if (said === 'no' || !isGroup(search)) {
      return said;
    }

    const out = formedIn(excluded(search), row);

    return out === false ? said : out === null ? 'unsure' : 'no';
  }

  /**
   * The judge, carrying what a range reads of a Pokémon, which `stand-in.ts` builds its spans from and judges them by:
   * the lowest and highest it could be, one number where the export settles it, and null where it holds none, as on a
   * sparse range. A Mega level, read once for each Mega a Pokémon can take, is left unknown.
   */
  return Object.assign(judge, {
    reading: (id: string, row: Row): Value => (id === 'megalevel' ? unknown : reading(id, row)),
  });
}
