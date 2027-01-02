/**
 * Which charged move to throw: the one worth the most for the energy it costs, its worth being power × STAB × type
 * effectiveness, adjusted for the stat stages it may move. Attack, defense, level and the trainer-battle bonus are the
 * same for both of one Pokémon's moves against one opponent, so they cancel out of the comparison and nothing here
 * needs a stat.
 *
 * Whatever is not known counts as neutral rather than holding anything up: an opponent whose name was not read is hit
 * for 1×, and a Pokémon of ours whose species is not known gets no STAB. A name its forms give different types — a
 * Galarian Moltres is Dark and Flying where a Kantonian one is Fire and Flying — is the form its type icons show, and
 * counts as whichever of them a move does worst against where the icons were not read. A move whose name covers several
 * types is of the type the form has it in, a Politoed's Weather Ball Water and an Abomasnow's Ice. Where that leaves
 * more than one, as for a Genesect's Techno Blast, ours counts as whichever of them does worst and theirs as any.
 *
 * And whom to switch to and send in: ours is threatened unless every charged move the opponent's species can have is
 * known to be no better than neutral against it. Which moves it can have is narrowed, in a league PvPoke ranks, to
 * those its players run, and by those it has thrown. Whether to take a shield is `wouldShield`'s, in `damage.mts`,
 * which weighs the hit rather than only its type.
 */

import { type CombatMove, effectiveness, fielded, type Form, type GameData } from '../../core/game-master.mts';
import type { Stages } from './damage.mts';
import type { Meta, Moveset } from './meta.mts';
import type { Card } from './party.mts';
import { layoutsOf } from './recognise.mts';

/** What a move sharing a type with the Pokémon using it multiplies its damage by. */
export const STAB = 1.2;

/** How many charged moves a Pokémon holds at most: its own and one unlocked with a second. A Mega has a third. */
const MOVES_HELD = 2;

/**
 * The charged moves only a shadow (Frustration) or a purified (Return) Pokémon holds, which every species with a shadow
 * form lists. By name, as `GameData` keys every move: the vended copy keeps no template ids.
 */
const SHADOW_AND_PURIFIED = new Set(['Frustration', 'Return']);

/** The types of one form, the one or two of them. */
export type Typing = readonly string[];

/** A Pokémon as the HUD shows it: its species where named, and its types where the icons above its panel were read. */
export interface Shown {
  species: string | null;
  types?: Typing | null;
}

/** Whether `move` is a Mega's mega move, which it holds beside its two charged moves rather than as one of them. */
export const isMegaMove = (data: GameData, move: string) => data.megas.some((form) => form.megaMove === move);

/**
 * Every charged move `form` holds, where those `seen` say: once it has thrown `MOVES_HELD` besides a Mega's mega move,
 * they are all it has but that mega move, which a Mega always holds. Undefined until then, `seen` saying nothing of
 * what else it holds.
 */
function heldOf(form: Form, seen: ReadonlySet<string>): string[] | undefined {
  const taught = [...seen].filter((move) => move !== form.megaMove);

  return taught.length < MOVES_HELD ? undefined : [...taught, ...(form.megaMove === undefined ? [] : [form.megaMove])];
}

/**
 * Every form `shown` could be: those of its species with the types shown, or every one of its species where the types
 * were not read or no form has them, as a misread or a species read wrong leaves them.
 */
export function formsOf(data: GameData, { species, types }: Shown): Form[] {
  const forms = fielded(data).forms.filter((form) => form.species === species);
  const shown = forms.filter(
    (form) => types && form.types.length === types.length && form.types.every((type) => types.includes(type)),
  );

  return shown.length > 0 ? shown : forms;
}

/** Every typing `shown`'s forms have, one where they agree, and none where nothing is called that. */
export function typesOf(data: GameData, shown: Shown): readonly Typing[] {
  const forms = formsOf(data, shown).filter((form) => !form.costume);

  return [...new Set(forms.map((form) => [...form.types].sort().join('/')))].map((types) => types.split('/'));
}

/**
 * The numbers of the move called `name` as a Pokémon that could be any of `forms` throws it: once for each type their
 * pools give it, where its name covers moves of several, and otherwise as `combat` has it. None where no move is called
 * that.
 */
export function thrownBy(data: GameData, name: string, forms: readonly Form[]): CombatMove[] {
  const combat = data.combat[name];

  if (!combat) {
    return [];
  }

  const types = new Set(
    forms.flatMap((form) => form.moves.flatMap((move) => (move.name === name && move.type ? [move.type] : []))),
  );

  return types.size > 0 ? [...types].map((type) => ({ ...combat, type })) : [combat];
}

/**
 * How hard a move hits, relative to the other moves of the same Pokémon against the same opponent: from whichever form
 * of ours, and against whichever typing of theirs, it does worst. A side not known is neutral, ours without STAB.
 */
export function damage(data: GameData, move: string, own: readonly Form[], opponent: readonly Typing[]): number {
  const hits = (own.length > 0 ? own : [undefined]).flatMap((form) =>
    thrownBy(data, move, form ? [form] : []).flatMap(({ type, power }) =>
      (opponent.length > 0 ? opponent : [[]]).map(
        (types) => power * (form?.types.includes(type) ? STAB : 1) * effectiveness(data, type, types),
      ),
    ),
  );

  return hits.length > 0 ? Math.min(...hits) : 0;
}

/**
 * What a move's damage is worth once the stat stages it may move on our hits are counted, our attack and their defense:
 * each stage priced as if it touched one more hit the size of this one, by the share that hit grows or shrinks, and
 * weighted by the chance the stages move at all. So Ancient Power's tenth of a chance at +1 attack makes 60 worth 61.5.
 *
 * Not those on the opponent's hits, our defense or their attack, up or down: what they come to is the opponent's hits
 * for as long as both stay out, which this hit is no measure of. Priced against it, a Close Combat super effective on a
 * Regigigas, 160 to Moonblast's 108, would lose half its damage however little Regigigas hits for, and an Icy Wind's −1
 * to their attack would gain 19.2 into a Dragon type but 7.5 into a Steel type, however hard either hits back. PvPoke's
 * battle AI prices only the stages on our hits too (pvpoke/pvpoke@d98f521, a move's DPE in `src/js/pokemon/Pokemon.js`
 * and its plan in `src/js/battle/actions/ActionLogic.js`). `bestButton` weighs a move that always lowers our defense
 * instead; High Jump Kick's tenth of a chance at −4, Ancient Power's at +1 and Rock Tomb's −1 to their attack go
 * uncounted.
 *
 * On our `lastHit`, the stages it moves on our attack count for nothing either way: there is no next throw for Ancient
 * Power's attack to help. Those it moves on their defense still count, lasting on the opponent into whichever of ours
 * goes in next.
 */
export function worth(
  data: GameData,
  move: string,
  own: readonly Form[],
  opponent: readonly Typing[],
  { lastHit = false } = {},
): number {
  const hit = damage(data, move, own, opponent);
  const buffs = data.combat[move]?.buffs;

  if (!buffs) {
    return hit;
  }

  const ours = lastHit ? 0 : stage(buffs.ownAttack) - 1;
  const dealt = 1 / stage(buffs.theirDefense) - 1;

  return hit * (1 + buffs.chance * (ours + dealt));
}

/** What `stages` up or down multiply an attack or defense stat by in a trainer battle: ×1.25 for +1, ×0.8 for −1. */
export function stage(stages = 0): number {
  return stages >= 0 ? (4 + stages) / 4 : 4 / (4 - stages);
}

/** Every charged move a form can hold, by name. */
export const chargedPool = (form: Form): string[] => form.moves.filter((move) => !move.fast).map((move) => move.name);

/**
 * Those of `forms` that can hold every charged move `named`, as only White Kyurem can Fusion Flare. All of `forms`
 * where none can hold them all, as with a banner misread or a Mega's mega move.
 */
export function formsWith(forms: readonly Form[], named: ReadonlySet<string>): readonly Form[] {
  const able = forms.filter((form) => [...named].every((move) => chargedPool(form).includes(move)));

  return able.length > 0 ? able : forms;
}

/**
 * The charged moves an opponent's form is allowed for having: all `heldOf` says it holds, once it has been `seen` to
 * throw both of its own, and otherwise any seen, however few run it, and those it may hold. Given its species' moveset
 * out of PvPoke's meta, those are the ones of its pool the meta finds plausible, Return among them where players run
 * it. Without one — in Training, or for a species or a league PvPoke does not rank — every one of its pool bar
 * Frustration and Return, which only a shadow or a purified one holds. A form holding none of the plausible moves, as
 * one whose builds PvPoke never ranks can, is allowed for the same as having none.
 */
export function chargedOf(form: Form, moveset?: Moveset, seen: ReadonlySet<string> = new Set()): string[] {
  const pool = chargedPool(form);
  const plausible = moveset ? pool.filter((name) => moveset.chargedMoves.includes(name)) : [];
  const allowed = plausible.length > 0 ? plausible : pool.filter((name) => !SHADOW_AND_PURIFIED.has(name));

  return heldOf(form, seen) ?? [...new Set([...seen, ...allowed])];
}

/**
 * The charged moves an opponent most likely holds, for a fight against it to be worked out: those `seen`, then those
 * its players run, most used first, until it has as many as it can hold, and a Mega's mega move beside them. None where
 * that leaves it short of two, as in Training, where any of its pool is as likely as another.
 */
export function likeliest(
  data: GameData,
  opponent: Shown,
  meta?: Meta | null,
  seen: ReadonlySet<string> = new Set(),
): string[] {
  const forms = formsWith(formsOf(data, opponent), seen);
  const pool = new Set(forms.flatMap(chargedPool));
  const used = meta?.movesets.get(opponent.species ?? '')?.chargedMoves ?? [];
  const mega = forms.flatMap((form) => form.megaMove ?? []);
  const taught = [...new Set([...seen, ...used.filter((move) => pool.has(move))])].filter(
    (move) => !mega.includes(move),
  );

  return taught.length < MOVES_HELD ? [] : [...taught.slice(0, MOVES_HELD), ...mega];
}

/**
 * Every charged move a card has, where the panel the selection screen shows for it held read them all: its two, or its
 * one where the panel shows the second locked, and beside them a Mega's mega move, which is neither of the two and
 * which a Mega always holds, so its row need not have been read. One read alone of a card not `locked` is no surer than
 * its species, OCR having missed the other.
 */
export function ownMoves(data: GameData, { species, moves }: Card): string[] | undefined {
  if (!moves) {
    return undefined;
  }

  const taught = moves.charged.filter((move) => !isMegaMove(data, move));

  if (!moves.locked && taught.length < MOVES_HELD) {
    return undefined;
  }

  const mega = formsOf(data, { species }).flatMap((form) => form.megaMove ?? []);

  return [...new Set([...moves.charged, ...mega])];
}

/**
 * Every charged move a party card can hold, by name: its own, where all were read, and otherwise every one any form of
 * its species can hold, with any one read among them.
 */
function chargedMoves(data: GameData, card: Card): Set<string> {
  const own = ownMoves(data, card);

  if (own) {
    return new Set(own);
  }

  const forms = formsOf(data, { species: card.species });
  const pool = forms.flatMap(chargedPool);

  return new Set([...pool, ...(card.moves?.charged ?? [])]);
}

/**
 * The charged moves a benched card is judged by: its own where all were read, Frustration or Return among them if it
 * has one; otherwise every one its species can hold and the one read, bar Frustration and Return unless read, whose 130
 * power for Return would tie every species with a shadow form, few of ours being purified.
 */
const judgedBy = (data: GameData, card: Card): string[] =>
  [...(ownMoves(data, card) ?? chargedMoves(data, card))].filter(
    (move) => !SHADOW_AND_PURIFIED.has(move) || card.moves?.charged.includes(move),
  );

/**
 * Whether too little was read of a card to judge it by: no species, and not all its charged moves, which alone would
 * leave it judged by the one move read where a species would add the rest it can hold.
 */
const unread = (data: GameData, card: Card) => card.species === null && !ownMoves(data, card);

/**
 * Which slot of the party is out: `sent`, the slot last sent in, or before any faint the lead, a battle opening with
 * it. Passed over for the next not fainted, in party order, where its card cannot hold every charged move read under
 * the buttons, which a misread card would show; a card with no species read and not all its charged moves cannot be
 * checked, and stands. Undefined where no slot is left that fits.
 */
export function activeOf(
  data: GameData,
  party: readonly Card[],
  fainted: ReadonlySet<number>,
  moves: Iterable<string>,
  sent = 0,
): number | undefined {
  const read = [...moves];

  const fits = (slot: number) => {
    const card = party[slot];

    return (
      card !== undefined &&
      !fainted.has(slot) &&
      (unread(data, card) || read.every((move) => chargedMoves(data, card).has(move)))
    );
  };

  return [sent, ...party.keys()].find(fits);
}

/**
 * Which slot to send in after a faint, of those not fainted, and why it over the next best: first one whose energy
 * banked on the bench finishes the opponent the moment it lands, by `finishing`'s move for it, then one a shield was
 * `keptFor`, to beat the opponent with, then one the opponent cannot hit super effectively, then one it cannot with any
 * move it has been `seen` to throw, then the one with the hardest hit on it, then the first. A banked finish comes
 * before safety, the opponent gone before it can land what we would be unsafe from: live, a Galarian Moltres at a tenth
 * of its HP went back in with Fly banked and finished a Buzzwole before it could fast-move again. A move seen counts
 * for more than one the opponent only might have: in a recorded GO Battle League battle, a Kyogre sent in to a Mega
 * Mewtwo Y that had thrown two Thunderbolt fainted to the third 13s later, a Zacian that Thunderbolt hits neutrally
 * left on the bench. Hardest out of the moves `judgedBy` gives it. A card whose species was not read is never safe, its
 * types unknown, from the moves seen or the rest, and hits for what its charged moves land without STAB where all were
 * read. Otherwise it is not known to hit either, so it goes in only where its banked energy finishes, where nothing
 * named is left, or where it is first and nothing named hits at all or is safe, if only from the moves seen.
 */
export function nextOut(
  data: GameData,
  party: readonly Card[],
  fainted: ReadonlySet<number>,
  opponent: Shown,
  meta?: Meta | null,
  finishing: ReadonlyMap<number, string> = new Map(),
  seen: ReadonlySet<string> = new Set(),
  keptFor: readonly number[] = [],
): { slot: number; why: string } | undefined {
  const theirs = formsWith(formsOf(data, opponent), seen);
  const scored = benched(data, party, undefined, fainted, opponent, meta, seen).map((candidate) => {
    const typings = typesOf(data, { species: candidate.card.species });

    return {
      ...candidate,
      finishes: finishing.get(candidate.slot),
      kept: keptFor.includes(candidate.slot),

      // The moves seen that it is not safe from.
      hitBy: [...seen].filter(
        (name) => typings.length === 0 || thrownBy(data, name, theirs).some((move) => hitsHard(data, move, typings)),
      ),
    };
  });

  scored.sort(
    (a, b) =>
      Number(b.finishes !== undefined) - Number(a.finishes !== undefined) ||
      Number(b.kept) - Number(a.kept) ||
      Number(b.safe) - Number(a.safe) ||
      Number(a.hitBy.length > 0) - Number(b.hitBy.length > 0) ||
      b.hardest - a.hardest ||
      a.slot - b.slot,
  );

  const [best, next] = scored;

  if (!best) {
    return undefined;
  }

  // What set it before the next best, which the order of the sort says.
  const safety = `safe from ${opponent.species ?? 'the opponent'}'s moves`;
  const thrown = [...new Set(scored.flatMap(({ hitBy }) => hitBy))].join(' and ');
  const why = !next
    ? 'the last left'
    : best.finishes !== undefined && next.finishes === undefined
      ? `its banked ${best.finishes} finishes ${opponent.species ?? 'the opponent'}`
      : best.kept !== next.kept
        ? `beats ${opponent.species ?? 'the opponent'} with the shield kept for the bench`
        : best.safe !== next.safe
          ? `the only one ${safety}`
          : best.hitBy.length === 0 && next.hitBy.length > 0
            ? `none ${safety}; the only one safe from the ${thrown} it has thrown`
            : best.hardest !== next.hardest
              ? `${best.safe ? `${safety}, and` : `none ${safety};`} hits hardest (${best.move})`
              : 'first card, nothing to choose between them';

  return { slot: best.slot, why };
}

/**
 * The hardest hit any charged move a card is judged by lands on `opponent`, as `nextOut` ranks by; nothing for a card
 * with no species and not all its charged moves read.
 */
function hardestHit(data: GameData, card: Card, opponent: Shown): { hardest: number; move: string | undefined } {
  const own = formsOf(data, { species: card.species });
  const types = typesOf(data, opponent);
  const moves = unread(data, card) ? [] : judgedBy(data, card);
  let best = { hardest: 0, move: undefined as string | undefined };

  for (const move of moves) {
    const hit = damage(data, move, own, types);

    if (hit > best.hardest) {
      best = { hardest: hit, move };
    }
  }

  return best;
}

/** A card not fainted nor out, as `benched` lists it. */
interface Benched {
  slot: number;
  card: Card;
  safe: boolean;
  hardest: number;
  move: string | undefined;
}

/**
 * The cards not fainted nor `out`, each with whether it is safe from every charged move the opponent is allowed for, as
 * `threatened` judges by those `seen`, and how hard it hits, as `hardestHit` does. A card whose species is not known is
 * never safe, its types unknown.
 */
function benched(
  data: GameData,
  party: readonly Card[],
  out: number | undefined,
  fainted: ReadonlySet<number>,
  opponent: Shown,
  meta?: Meta | null,
  seen?: ReadonlySet<string>,
): Benched[] {
  return party.flatMap((card, slot) =>
    slot === out || fainted.has(slot)
      ? []
      : [
          {
            slot,
            card,
            safe: card.species !== null && !threatened(data, { species: card.species }, opponent, meta, seen),
            ...hardestHit(data, card, opponent),
          },
        ],
  );
}

/**
 * Which slot to switch to, of the bench, once the opponent has switched in a Pokémon that threatens ours: only where
 * one benched counters it outright, safe from every charged move it is allowed for and holding one that hits it super
 * effectively, against whichever typing its forms have that takes it worst. The hardest-hitting of those, and between
 * equals the first card. Undefined where ours is not `threatened`, or where either species is not known: a switch
 * spends the switch timer, so it is made only where it is clearly better.
 *
 * Super effective out of the moves `judgedBy` gives it, as `nextOut` judges: its own where all were read, and otherwise
 * every one its species can hold bar Frustration and Return, unless one of those was read.
 */
export function counterOf(
  data: GameData,
  party: readonly Card[],
  out: number,
  own: Shown,
  fainted: ReadonlySet<number>,
  opponent: Shown,
  meta?: Meta | null,
  seen?: ReadonlySet<string>,
): { slot: number; why: string } | undefined {
  if (own.species === null || opponent.species === null || !threatened(data, own, opponent, meta, seen)) {
    return undefined;
  }

  const types = typesOf(data, opponent);
  const counters = benched(data, party, out, fainted, opponent, meta, seen).flatMap((candidate) => {
    const beats = candidate.safe
      ? judgedBy(data, candidate.card).find((name) => {
          const thrown = thrownBy(data, name, formsOf(data, { species: candidate.card.species }));

          return (
            thrown.length > 0 &&
            thrown.every(({ type }) => types.every((typing) => effectiveness(data, type, typing) > 1))
          );
        })
      : undefined;

    return beats === undefined ? [] : [{ ...candidate, beats }];
  });

  const [best] = counters.sort((a, b) => b.hardest - a.hardest || a.slot - b.slot);

  return (
    best && {
      slot: best.slot,
      why: `${own.species} is hit super effectively; ${best.beats} is, and nothing of ${opponent.species}'s is`,
    }
  );
}

/** A benched slot to switch to, and why. */
export interface Switch {
  slot: number;
  why: string;
}

/**
 * Which slot to switch to, of the bench, for ours threatened by the opponent just switched in: one safe from every
 * charged move the opponent is allowed for, so that ours keeps a move it has ready on the bench rather than spend it
 * into a shield or faint with it. The hardest-hitting of those, and between equals the first card. Undefined where ours
 * is not `threatened`, or where either species is not known. Whether a counter is benched instead, and whether ours
 * has a move ready, are the caller's to say, what is lit being read off the frame.
 *
 * Live, a Galarian Moltres facing a Granbull switched in, Fly ready and nothing benched hitting Granbull super
 * effectively, gave way to a Snorlax, which drew both its shields; Moltres came back to finish a Milotic with the
 * energy it had kept.
 */
export function refugeOf(
  data: GameData,
  party: readonly Card[],
  out: number,
  own: Shown,
  fainted: ReadonlySet<number>,
  opponent: Shown,
  meta?: Meta | null,
  seen?: ReadonlySet<string>,
): Switch | undefined {
  if (own.species === null || opponent.species === null || !threatened(data, own, opponent, meta, seen)) {
    return undefined;
  }

  const best = safest(data, party, out, fainted, opponent, meta, seen);

  return (
    best && {
      slot: best.slot,
      why: `${own.species} is hit super effectively and banks its energy; ${best.species} is safe from ${opponent.species}'s moves`,
    }
  );
}

/**
 * The benched slot safe from every charged move the opponent is allowed for, as `threatened` judges, that hits it
 * hardest, and between equals the first card; undefined where none is. A card whose species is not known is never safe,
 * its types unknown.
 */
function safest(
  data: GameData,
  party: readonly Card[],
  out: number,
  fainted: ReadonlySet<number>,
  opponent: Shown,
  meta?: Meta | null,
  seen?: ReadonlySet<string>,
): { slot: number; species: string } | undefined {
  const [best] = benched(data, party, out, fainted, opponent, meta, seen)
    .flatMap(({ slot, card, safe, hardest }) =>
      safe && card.species !== null ? [{ slot, species: card.species, hardest }] : [],
    )
    .sort((a, b) => b.hardest - a.hardest || a.slot - b.slot);

  return best;
}

/**
 * Which slot to switch to, of the bench, to clear a drop in the attack or defense of ours: the stages reset as a
 * Pokémon leaves the field, so ours comes back whole, and keeps on the bench whatever it has lit. Only to one
 * `refugeOf` would choose, safe from every charged move the opponent is allowed for, so that the switch hands the
 * opponent nothing to farm energy off; with none, ours stays in, as it does where nothing has dropped or where either
 * species is not known. Whether a lit move would finish the opponent first, whether ours is doomed or on its last hit,
 * and whether our switch timer is free, are the caller's to say.
 *
 * Players in three of four championship finals studied switched out to clear a drop, banking energy as they went:
 * Deoxys Defense left at once after its own Psycho Boost, twice, at Worlds 2023; Stunfisk went to Galarian Corsola
 * after Chilling Water at Baltimore 2027 "to get rid of that debuff while saving the energy"; and a Galarian Moltres
 * that two Rock Tomb had dropped went out at Worlds 2025, keeping Brave Bird for later. At Baltimore, too, Corsola
 * stayed in because the switch "would just give the Sableye potentially more energy": the farm the refuge rule keeps
 * out of.
 */
export function clearerOf(
  data: GameData,
  party: readonly Card[],
  out: number,
  own: Shown,
  stages: Stages,
  fainted: ReadonlySet<number>,
  opponent: Shown,
  meta?: Meta | null,
  seen?: ReadonlySet<string>,
): Switch | undefined {
  const drops = (['attack', 'defense'] as const).flatMap((stat) =>
    stages[stat] < 0 ? [`−${-stages[stat]} ${stat}`] : [],
  );

  if (drops.length === 0 || own.species === null || opponent.species === null) {
    return undefined;
  }

  const best = safest(data, party, out, fainted, opponent, meta, seen);

  return (
    best && {
      slot: best.slot,
      why: `clearing ${drops.join(' and ')}; ${best.species} is safe from ${opponent.species}'s moves`,
    }
  );
}

/**
 * Which slot to switch to, of the bench, to draw the shield the opponent would take against a finish ours has ready:
 * one with energy banked, which throws as it lands, by the moves `banked` says were ready as each left the field. One
 * the opponent cannot hit super effectively first, then the one with the hardest hit on it, then the first card.
 * Undefined where none has energy banked, or where the opponent's species is not known. Ours keeps its finish on the
 * bench, to throw once the shields are gone: where the one sent takes the last, ours is sent back in by `nextOut` after
 * it faints.
 *
 * Live, a Melmetal with Dynamic Punch ready to finish a shielded Hisuian Samurott gave way to a Galarian Moltres, whose
 * two banked Fly drew both shields; Melmetal came back in after Moltres fainted and finished Samurott.
 */
export function stripperOf(
  data: GameData,
  party: readonly Card[],
  out: number,
  fainted: ReadonlySet<number>,
  banked: ReadonlyMap<number, readonly string[]>,
  opponent: Shown,
  meta?: Meta | null,
  seen?: ReadonlySet<string>,
): Switch | undefined {
  if (opponent.species === null) {
    return undefined;
  }

  const [best] = benched(data, party, out, fainted, opponent, meta, seen)
    .flatMap((candidate) => {
      const moves = banked.get(candidate.slot) ?? [];

      return moves.length === 0 ? [] : [{ ...candidate, moves }];
    })
    .sort((a, b) => Number(b.safe) - Number(a.safe) || b.hardest - a.hardest || a.slot - b.slot);

  return (
    best && {
      slot: best.slot,
      why: `${best.card.species ?? '?'} has ${best.moves.join(' and ')} banked to draw ${opponent.species}'s shield`,
    }
  );
}

/**
 * The charged moves the opponent may hold, as `resisterOf` fears them: all `heldOf` says it holds, once the banner has
 * named both of a form's; otherwise any it has named and those of the pools of its forms, `formsWith` any named, that
 * its players run, by PvPoke's moveset for its species. Never every move its forms can hold, as `chargedOf` falls back
 * on, a switch for a move nobody runs costing the switch timer for nothing; so nothing at all where the banner has
 * named nothing and PvPoke does not rank it, as in Training.
 */
function heldBy(data: GameData, opponent: Shown, seen: ReadonlySet<string>, meta?: Meta | null): string[] {
  const moveset = opponent.species === null ? undefined : meta?.movesets.get(opponent.species);

  return [
    ...new Set([
      ...seen,
      ...formsWith(formsOf(data, opponent), seen).flatMap((form) => {
        const pool = chargedPool(form);

        return heldOf(form, seen) ?? (moveset ? pool.filter((name) => moveset.chargedMoves.includes(name)) : []);
      }),
    ]),
  ];
}

/** A switch of our lead ahead of a charged move it fears, which is `move`, costing `cost` energy. */
export interface Resister extends Switch {
  move: string;
  cost: number;
}

/**
 * Which slot to switch ours to, of the bench, before the opponent throws a charged move that hits ours super
 * effectively, against whichever typing ours could have that takes it worst: one that resists every such move, less
 * than neutral against each typing its forms have, and that no other move the opponent may hold hits super effectively.
 * The throw lands on it instead, the energy spent on a resisted hit, and ours keeps its HP and whatever it has lit on
 * the bench. The hardest-hitting of those, as `refugeOf` ranks them, and between equals the first card. With it, the
 * cheapest of the moves feared, which sets when to switch: the caller's to say, by the opponent's energy as `Energy`
 * counts it, and only while that count is anchored, by the zero a battle starts at or a banner since, and our switch
 * timer is free.
 *
 * The moves feared and allowed for are `heldBy`'s. Undefined where none is feared, where no benched card resists them
 * all, or where our species or the opponent's is not known; a benched card whose species is not known, or names no
 * form, is never sent, its types unknown.
 */
export function resisterOf(
  data: GameData,
  party: readonly Card[],
  out: number,
  own: Shown,
  fainted: ReadonlySet<number>,
  opponent: Shown,
  seen: ReadonlySet<string> = new Set(),
  meta?: Meta | null,
): Resister | undefined {
  if (own.species === null || opponent.species === null) {
    return undefined;
  }

  const ours = typesOf(data, own);
  const theirs = formsWith(formsOf(data, opponent), seen);
  const moves = heldBy(data, opponent, seen, meta).flatMap((name) =>
    thrownBy(data, name, theirs).flatMap((move) => (move.energy < 0 ? [{ name, ...move }] : [])),
  );
  const feared = moves.filter((move) => hitsHard(data, move, ours));
  const [cheapest] = [...feared].sort((a, b) => b.energy - a.energy);

  if (!cheapest) {
    return undefined;
  }

  const [best] = benched(data, party, out, fainted, opponent, meta)
    .flatMap((candidate) => {
      const { species } = candidate.card;

      if (species === null) {
        return [];
      }

      const typings = typesOf(data, { species });
      const resists =
        typings.length > 0 &&
        feared.every((move) => typings.every((types) => effectiveness(data, move.type, types) < 1));
      const hit = moves.some((move) => hitsHard(data, move, typings));

      return resists && !hit ? [{ ...candidate, species }] : [];
    })
    .sort((a, b) => b.hardest - a.hardest || a.slot - b.slot);

  const others = [...new Set(feared.map((move) => move.name))]
    .filter((name) => name !== cheapest.name)
    .map((name) => ` and ${name}`);

  return (
    best && {
      slot: best.slot,
      move: cheapest.name,
      cost: -cheapest.energy,
      why: `${best.species} resists it${others.join('')}, and nothing of ${opponent.species}'s is super effective`,
    }
  );
}

/** Whether `move` is super effective against any of `typings`, the typings one Pokémon could have. */
const hitsHard = (data: GameData, move: CombatMove, typings: readonly Typing[]): boolean =>
  typings.some((types) => effectiveness(data, move.type, types) > 1);

/**
 * Whether `opponent` threatens `own`: unless both species are known and none of the opponent's charged moves would be
 * super effective against any typing ours could have. Every move its forms, `formsWith` any `seen`, are allowed for by
 * `chargedOf`, since which two this one has is shown only as it throws them, which is what `seen` holds: legacy and
 * elite ones among them, or in a league PvPoke ranks, those its players run. Which switch to make and who to send in
 * turn on it; whether to shield does not, being `wouldShield`'s.
 */
export function threatened(
  data: GameData,
  own: Shown,
  opponent: Shown,
  meta?: Meta | null,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  const typings = typesOf(data, own);

  if (typings.length === 0 || opponent.species === null) {
    return true;
  }

  const moveset = meta?.movesets.get(opponent.species);
  const theirs = formsWith(formsOf(data, opponent), seen);
  const moves = [...new Set(theirs.flatMap((form) => chargedOf(form, moveset, seen)))].flatMap((name) =>
    thrownBy(data, name, theirs),
  );

  return moves.length === 0 || moves.some((move) => hitsHard(data, move, typings));
}

/**
 * How much cheaper than the move worth the most per energy a bait must be to be thrown in its place. A bait saves only
 * the energy between the two, and ten is a fast move or two — Scizor's Bullet Punch gains 7 — where the shield it draws
 * may never come. Togekiss baited a Scizor with Ancient Power, 45 energy, rather than throw Flamethrower, 55, which
 * hits Scizor 2.56×: Scizor shielded the one Ancient Power, and Togekiss fainted seven seconds later without having
 * thrown again.
 */
export const BAIT_SAVES = 10;

/**
 * How near a move that leaves our defense alone must come to one that lowers it, the move worth the most per energy,
 * to be held for in its place: costing within 10 energy of it either way, and worth more than 0.7 of it per energy.
 * What Close Combat's −2 costs is the opponent's hits for as long as its user stays out, which nothing here models, so
 * this takes PvPoke's numbers, whose simulations rank the meta (pvpoke/pvpoke@d98f521,
 * `src/js/battle/actions/ActionLogic.js`). Its battle AI makes the trade only for a move costing up to 10 more, and
 * only while the opponent has a shield; with none, a self-debuffing move costing over 50 gives way to the cheapest
 * while ours has over half its HP and the move would take under 80% of what the opponent has left. One rule, both
 * ways, stands in for the two: a Xerneas throws Close Combat at a Regigigas, 3.56 per energy to Moonblast's 2.16, as
 * PvPoke's first would, and a Galarian Moltres holds for Fly, 2.13, rather than Brave Bird, 2.84 and −3 to its
 * defense, as its second would with Moltres healthy.
 *
 * Otherwise unlike PvPoke's: a move that only may lower our defense, as High Jump Kick's tenth of a chance at −4, goes
 * unpriced, as PvPoke's leaves one under half a chance; Overheat's −2 to our attack is `worth`'s to price, not this
 * rule's; and a move that would finish the opponent is `finisher`'s to throw whatever this rule holds for.
 */
const SPARES_DEFENSE = { energy: 10, perEnergy: 0.7 } as const;

/**
 * The button to throw, by its x, and whether it is thrown as a bait. `why` says why not, where a bait was asked for and
 * the bait was not thrown, its saving being too small for it or the bait held in a mirror, or where the move worth the
 * most per energy was passed over for lowering our defense; and why a bait held in a mirror goes once it does.
 */
export interface Pick {
  x: number;
  bait: boolean;
  why?: string;

  /** The bait held, by its x, in a mirror, until the move at `x` that it stands in for has lit beside it. */
  held?: number;
}

/** A button's move as `bestButton` weighs it: what it costs, as a positive energy, and what it is worth. */
interface Weighed {
  x: number;
  move: string;
  cost: number;
  worth: number;
}

const weigh = (
  data: GameData,
  x: number,
  move: string,
  own: readonly Form[],
  opponent: readonly Typing[],
  lastHit: boolean,
): Weighed => ({
  x,
  move,
  cost: -(data.combat[move]?.energy ?? 0),
  worth: worth(data, move, own, opponent, { lastHit }),
});

/** What a weighed move is worth for each point of energy it costs: nothing where what it costs is not known. */
const perEnergy = ({ cost, worth: value }: Weighed): number => (cost > 0 ? value / cost : 0);

/**
 * Whether `a` is to be held for rather than `b`: worth more per energy, or as much and cheaper, which fires sooner. As
 * much to within a billionth, a true tie being split only by the last bit of the multipliers its two moves take: a
 * Cryogonal's Water Pulse into a Great Tusk, 128 for 50 energy, and Aurora Beam, 153.6 for 60, come to 2.56 and
 * 2.5600000000000005.
 */
const better = (a: Weighed, b: Weighed): boolean => {
  const more = perEnergy(a) - perEnergy(b);

  return more > 1e-9 || (more > -1e-9 && a.cost < b.cost);
};

/** Whether a move always lowers its user's defense, as Close Combat does. */
export const lowersDefense = (data: GameData, move: string): boolean => {
  const buffs = data.combat[move]?.buffs;

  return buffs?.chance === 1 && (buffs.ownDefense ?? 0) < 0;
};

/**
 * Which of `weighed` to hold for in place of `best`, where that one lowers our defense: one that leaves it alone and
 * comes within `SPARES_DEFENSE` of it. Undefined where none does.
 */
function spared(data: GameData, weighed: readonly Weighed[], best: Weighed): Weighed | undefined {
  if (!lowersDefense(data, best.move)) {
    return undefined;
  }

  return weighed.find(
    (hit) =>
      !lowersDefense(data, hit.move) &&
      Math.abs(hit.cost - best.cost) <= SPARES_DEFENSE.energy &&
      perEnergy(hit) > SPARES_DEFENSE.perEnergy * perEnergy(best),
  );
}

/**
 * Which button to throw, given the move read under each button: the one worth the most per energy, or undefined where a
 * button of the layout the others say has no move read under it yet and so could be any. Once the opponent's shields
 * are gone, energy is all that limits the damage dealt, which over a fight comes to the energy gained times what each
 * point of it is worth. A bigger move worth no more per energy gains nothing by being held for, and risks fainting with
 * the energy stored or the opponent switching out: a player's Snorlax threw Body Slam, 78 for 40 energy, at an
 * unshielded Garchomp each time it lit rather than hold for Earthquake, 120 for 65, and Garchomp fainted to the second
 * without having thrown a charged move in its 29s out. Of two worth the same per energy, the cheaper, which fires
 * sooner. One that lowers our defense gives way to one that does not by `SPARES_DEFENSE`, short of our `lastHit`, after
 * which there is no hit for our defense to cost.
 *
 * While `bait`, the cheapest instead, and the one worth more of two that cost the same, to draw a shield the one worth
 * the most per energy would otherwise be thrown into; but only where it costs more than `BAIT_SAVES` less than that
 * one, which is thrown instead as if there were no shields to bait. Worth as `worth` prices it on our `lastHit` or
 * otherwise.
 *
 * In a `mirror`, the opponent the species ours is, the bait is held until the move it stands in for has lit too, among
 * the `lit` buttons, and goes then: held for by that move's button, as the move worth the most is held for, the bait's
 * lit alone being left lit. The opponent's fast moves being ours, it counts our energy as surely as we can, and a bait
 * thrown before the bigger move could be lit is plainly a bait, let through unshielded; thrown once both are lit, the
 * two look the same, and it has to shield or risk the bigger hit. PvPoke's battle AI holds every bait so
 * (pvpoke/pvpoke@d98f521, `src/js/battle/actions/ActionLogic.js` lines 869–886), which leaves our energy the same at
 * every point, energy gained less energy spent whenever the bait goes: what it changes is what the opponent can tell,
 * which only a mirror's can tell for sure.
 */
export function bestButton(
  data: GameData,
  moves: ReadonlyMap<number, string>,
  own: readonly Form[],
  opponent: readonly Typing[],
  {
    bait = false,
    lastHit = false,
    mirror,
    lit = [],
  }: { bait?: boolean; lastHit?: boolean; mirror?: string; lit?: readonly number[] } = {},
): Pick | undefined {
  const [buttons = []] = layoutsOf(moves.keys());
  const weighed: Weighed[] = [];
  let best: Weighed | undefined;
  let cheapest: Weighed | undefined;

  for (const x of buttons) {
    const move = moves.get(x);

    if (move === undefined) {
      return undefined;
    }

    const hit = weigh(data, x, move, own, opponent, lastHit);
    weighed.push(hit);

    if (!best || better(hit, best)) {
      best = hit;
    }

    if (!cheapest || hit.cost < cheapest.cost || (hit.cost === cheapest.cost && hit.worth > cheapest.worth)) {
      cheapest = hit;
    }
  }

  if (!best || !cheapest) {
    return undefined;
  }

  const instead = lastHit ? undefined : spared(data, weighed, best);
  const share = instead && Math.round((perEnergy(instead) / perEnergy(best)) * 100);
  const spares = instead && `${best.move} lowers our defense; ${instead.move} is worth ${share}% of it per energy`;
  best = instead ?? best;

  if (!bait || cheapest === best) {
    return { x: best.x, bait, ...(spares && { why: spares }) };
  }

  const saves = best.cost - cheapest.cost;
  const unbaited = `not baiting: ${cheapest.move} costs only ${saves} less than ${best.move}`;

  if (saves <= BAIT_SAVES) {
    return { x: best.x, bait: false, why: spares ? `${spares}; ${unbaited}` : unbaited };
  }

  if (mirror === undefined) {
    return { x: cheapest.x, bait };
  }

  return lit.includes(best.x)
    ? { x: cheapest.x, bait, why: `bait, ${best.move} lit beside it` }
    : {
        x: best.x,
        bait: false,
        held: cheapest.x,
        why: `${/^[AEIOU]/.test(mirror) ? 'an' : 'a'} ${mirror} mirror counts our energy`,
      };
}

/**
 * Which of the `lit` buttons is worth the most to throw now, by its x, rather than hold for the one chosen: of those
 * with a move read under them, a lit button whose move is not known having nothing to weigh. Undefined where none is.
 * Worth as `worth` prices it on our `lastHit` or otherwise, with no bait and whatever it costs, unlike `bestButton`: a
 * throw that may be our last is worth what it hits for. Of two worth as much, the cheaper, which leaves the more energy
 * should we live, and is the one `bestButton` holds for.
 */
export function bestLit(
  data: GameData,
  moves: ReadonlyMap<number, string>,
  lit: Iterable<number>,
  own: readonly Form[],
  opponent: readonly Typing[],
  { lastHit = false } = {},
): number | undefined {
  let best: Weighed | undefined;

  for (const x of lit) {
    const move = moves.get(x);
    const hit = move === undefined ? undefined : weigh(data, x, move, own, opponent, lastHit);

    if (hit && (!best || hit.worth > best.worth || (hit.worth === best.worth && hit.cost < best.cost))) {
      best = hit;
    }
  }

  return best?.x;
}

/**
 * What to throw instead of `pick`, the move chosen, where a hit the opponent has coming would faint us and there may be
 * no time left to hold energy for it: the lit button `bestLit` finds worth the most. Undefined where that is the move
 * chosen, or where no lit button has a move to weigh. `why` says what would faint us, `fear`, and what becomes of the
 * move chosen: not held for where it is not lit, and passed over where it is, chosen as the bait or for its worth per
 * energy where the one thrown is worth more outright.
 */
export function beforeFainting(
  data: GameData,
  moves: ReadonlyMap<number, string>,
  lit: readonly number[],
  own: readonly Form[],
  opponent: readonly Typing[],
  pick: Pick,
  fear: string,
  { lastHit = false } = {},
): Pick | undefined {
  const x = bestLit(data, moves, lit, own, opponent, { lastHit });

  if (x === undefined || x === pick.x) {
    return undefined;
  }

  const chosen = moves.get(pick.x);
  const passed = lit.includes(pick.x) ? `worth more than ${chosen}` : `not holding for ${chosen}`;

  return { x, bait: false, why: `${fear}; ${passed}` };
}
