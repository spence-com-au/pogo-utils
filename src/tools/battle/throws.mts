/**
 * Whether to take a shield and which of our charged moves to throw, decided on each frame of the battle under way once
 * what it shows is counted into the `Battle`: what the opponent threatens, whether the throw tapped has played, the
 * move chosen, and what holds it back.
 */

import type { GameData } from '../../core/game-master.mts';
import type { Point } from '../../core/layout.mts';
import type { Battle } from './battle.mts';
import {
  afterThrow,
  chargePriority,
  finisher,
  wouldFaint,
  wouldShield,
  type ForBench,
  type Hit,
  type Shielding,
  type Side,
  type StagePair,
  type Verdict,
} from './damage.mts';
import { holding, spare, untilTheirsLands, wornDown, type Estimate, type Hold } from './energy.mts';
import type { Out } from './hud.mts';
import type { Mode } from './menus.mts';
import type { Meta } from './meta.mts';
import type { Card } from './party.mts';
import { keptFor, type Offer } from './race.mts';
import type { FrameKind } from './recognise.mts';
import type { Reporter } from './reporter.mts';
import type { Clock } from './run.mts';
import { beforeFainting, bestButton, formsOf, likeliest, ownMoves, typesOf, type Pick } from './strategy.mts';
import { fadingIn } from './text-reads.mts';

/**
 * How long the HUD must show none of our charged-move buttons lit, unbroken, for a throw tapped to be playing, in
 * milliseconds: its minigame draws none, from `Get Ready!` on. Over the 11 GO Battle League battles the user recorded
 * on a Pixel 8 Pro, every minigame ran 5.1s at the least and mostly 8–11s, and nothing else after a tap ran longer than
 * 2.4s, the banner after the opponent's move the longest. The opponent picking its next after fainting to our fast move
 * runs longer, 6s live, but its Poké Ball going grey tells it apart. The minigame's bubbles are no sign of their own:
 * Fly's are found on its own lit button in `charged-pixel8-fly`, and on the sky behind
 * `playing-banner-pixel8-charizard`. Its `Get Ready!` is, and has a throw held behind the opponent's taken to be
 * playing sooner: the opponent's move hiding the HUD as it played out began the wait again, which ran out 2–2.5s into
 * the bubbles.
 */
const PLAYING_MS = 3_500;

/**
 * How long the button of a throw tapped must stay lit and untapped, once the opponent's move or any other frame that
 * is not the fight's has come between, for the tap to have been dropped, in milliseconds. A throw the opponent's came
 * ahead of, and that plays after theirs, shows its button lit for a tenth of a second as the HUD comes back.
 */
const RELIT_MS = 1_000;

/** What a frame of the battle under way hands the decision, besides the battle itself. */
export interface Turn {
  mode: Mode;
  frameKind: FrameKind;
  party: readonly Card[];
  out: Out;

  /** The frame's lit charged-move buttons, as `readyButtons` finds them. */
  ready: readonly Point[];

  /** The league's CP cap, `undefined` while it is unread. */
  cap: number | null | undefined;

  /** Whether the frame is the fight's own, and how many frames the run has taken, this one among them. */
  fighting: boolean;
  frames: number;
}

/** What the opponent threatens, and whether a shield offered against it is taken. */
export interface Threat {
  /** The opponent's energy as counted, raised to the most the fight's time could give it, and what that affords. */
  estimate: Estimate | null;
  raised: Estimate | null;
  affordable: number | undefined;

  /** Whether its hardest charged move would faint us, and whether a shield would be taken against it, and why. */
  verdict: Verdict;
  shielding: Shielding;
  shield: boolean;

  /** Its fast move where one more would faint us, which no shield stops. */
  fast: string | undefined;

  /** Charge-move priority, where it weighs on a throw for fear of fainting, and why where it is lost. */
  prioritising: { wins: boolean; why: string; key: string } | undefined;
  losing: string | undefined;

  /** Whether ours throws its last hit. */
  lastHit: boolean;
}

/**
 * Why a shield offered against `coming` is better kept for the bench, as `keptFor` races it, or undefined where it is
 * not or where who is out, its moves or the opponent's are not known: its fast move is the one its energy is counted
 * by, `estimate`'s, and its energy that count less the cost of `coming`.
 */
function forBench(
  battle: Battle,
  data: GameData,
  meta: Meta | null | undefined,
  party: readonly Card[],
  { slot, ours, charged, us, facing }: Out,
  cap: number | null,
  estimate: Estimate | null,
  coming: Hit,
): ForBench | undefined {
  const { own, opponent } = battle.steady.health;
  const energyOf = (of: number) => battle.ourEnergy.estimate(of)?.energy ?? 0;

  if (slot === undefined || own === null || opponent === null || estimate === null || !ours?.fast || !charged) {
    return undefined;
  }

  const bench = party.flatMap((card, of): Offer['bench'] => {
    const moves = ownMoves(data, card);

    return of === slot || battle.fainted.has(of) || !card.moves?.fast || !moves
      ? []
      : [
          {
            slot: of,
            side: card,
            fast: card.moves.fast,
            charged: moves,
            hp: battle.ourHp.get(of) ?? 1,
            energy: energyOf(of),
          },
        ];
  });

  return keptFor(data, {
    out: { side: us, fast: ours.fast, charged, hp: own, energy: energyOf(slot), stages: battle.stages.own },
    bench,
    opponent: {
      side: facing.opponent,
      fast: estimate.fast,
      charged: likeliest(data, facing.opponent, meta, battle.theirSeenMoves),
      hp: opponent,
      energy: Math.max(0, estimate.energy + (data.combat[coming.name]?.energy ?? 0)),
      stages: battle.stages.their,
    },
    shields: { ours: battle.ourShields, theirs: battle.theirShields },
    cap,
  });
}

/**
 * What the opponent threatens us with as `facing` it, and whether any of `defenders` needs a shield, under the league's
 * CP `cap`, `undefined` while it is unread.
 */
function threatOf(
  battle: Battle,
  data: GameData,
  meta: Meta | null | undefined,
  party: readonly Card[],
  out: Out,
  cap: number | null | undefined,
): Threat {
  const { us, facing, defenders } = out;
  const health = battle.steady.health;

  // What the opponent can afford: the most the fight's time since its last throw could have given it, or the energy
  // counted where that is unknown, and a fast move's more for a hit missed by both. The count is never above that most,
  // and is below it where it has missed hits too small for our bar to show. Live, Melmetal was counted at 27 against
  // our Mega Mewtwo Y, whose bar its Thunder Shock took about 1.4% of, and Dynamic Punch, seen 19s before at 45, was
  // ruled out at the prompt it was thrown at. `wouldShield`'s cycle goes by the count itself, more energy there keeping
  // the shield more often.
  const estimate = battle.energy.estimate(facing);
  const raised = estimate && { ...estimate, energy: battle.energy.most(facing) ?? estimate.energy };
  const affordable = raised ? raised.energy + raised.gain : undefined;

  // Whether the opponent's hardest charged move would faint us: hardest of those it can afford, where its energy is
  // counted. A league whose cap went unread takes every shield, as anything else unknown does. Taken also by PvPoke's
  // rules, `wouldShield`'s: against any move that would take 1/1.4 of what is left, and against a hit that leaves too
  // little for the fast moves before the next.
  const judged = (own: Side, stages: StagePair): Verdict =>
    cap === undefined
      ? { faints: true, why: "the league's cap unread" }
      : wouldFaint(data, own, facing.opponent, health.own, cap, {
          meta,
          seen: battle.theirSeenMoves,
          affordable,
          stages,
        });
  const verdict = judged(us, battle.stages);

  // Taken where any of ours that may be out needs it, named where there are two, as a hit one resists may be super
  // effective on the other. Kept, whatever the verdict, where the hit measured off our bar says their next fast move
  // faints us anyway. Not between two, when nothing says which of them it was measured on: each is then weighed by what
  // the model has a fast move take of it.
  const told = defenders.length === 1;
  const shielding = defenders
    .map(({ own, stages: ours }) => {
      const stages = { ...battle.stages, own: ours };
      const answer = wouldShield(
        data,
        judged(own, stages),
        health.own,
        battle.ourShields,
        {
          step: told ? battle.energy.step : undefined,
          hit: told ? battle.energy.measured(facing, stages) : undefined,
          modelled: battle.energy.modelled({ ...facing, own }, stages),
          estimate,
        },
        told && cap !== undefined
          ? (coming) => forBench(battle, data, meta, party, out, cap, estimate, coming)
          : undefined,
      );

      return told ? answer : { ...answer, why: `for ${own.species ?? 'ours'}, ${answer.why}` };
    })
    .reduce((first, second) => (first.shield ? first : second));
  const shield = battle.ourShields > 0 && shielding.shield;

  // One more of the opponent's fast moves fainting us, which no shield stops.
  const fast = battle.energy.fastFaints(facing, health.own, battle.stages);

  // Charge-move priority: where both sides throw on the same turn, the higher attack throws first, and a hit that
  // faints the other leaves its move never thrown. So with none of our shields left, where ours is not sure to win it,
  // the throw for fear of a fainting move the count affords, below, goes a fast move sooner: once one more of the
  // opponent's fast moves would afford the move, so that ours lands before a tie can arise. Asked only where that fear
  // is not already in force, and only on the count's word, as it is. Where ours wins, nothing changes, and the fast
  // move it saved is told.
  const priority = cap === undefined ? undefined : chargePriority(data, us, facing.opponent, cap);
  const sooner =
    priority &&
    estimate &&
    affordable !== undefined &&
    battle.ourShields === 0 &&
    !(verdict.faints && verdict.afforded !== undefined)
      ? wouldFaint(data, us, facing.opponent, health.own, cap ?? null, {
          meta,
          seen: battle.theirSeenMoves,
          affordable: affordable + estimate.gain,
          stages: battle.stages,
        })
      : undefined;
  const prioritising =
    priority && estimate && sooner?.faints && sooner.afforded !== undefined
      ? {
          wins: priority.wins,
          why: `${priority.why}, ${sooner.afforded} affordable after one more ${estimate.fast}`,
          key: `${battle.seen.opponent ?? ''} ${sooner.afforded} ${estimate.energy}`,
        }
      : undefined;
  const losing = prioritising && !prioritising.wins ? prioritising.why : undefined;

  // With no shield left, a hit that would faint us makes this throw our last, so what it does to our own stats is past
  // mattering, and so does a fast move that would, whatever the shields. The shield's verdict, unknowns and an unread
  // cap counting as fainting here too: guessed wrong, either way it costs no more than the stages of one move, where
  // telling a guess from a read would take `Verdict` saying which it is. So too where a lost CMP has the fainting move
  // a fast move away.
  const lastHit = (battle.ourShields === 0 && verdict.faints) || fast !== undefined || losing !== undefined;

  return { estimate, raised, affordable, verdict, shielding, shield, fast, prioritising, losing, lastHit };
}

/**
 * Settles the throw tapped and not yet seen to play, `lit` the buttons lit on this frame: played, its stages moved and
 * its energy spent, or dropped, its button lit again. Answers whether it is taken to be playing.
 */
function settleThrow(
  battle: Battle,
  data: GameData,
  lit: readonly number[],
  slot: number | undefined,
  clock: Clock,
  log: Reporter['event'],
): boolean {
  // The throw pending plays once its `Get Ready!` is read or its minigame has run `PLAYING_MS`, `Player` swiping it as
  // one where the opponent's move, or a frame of no fight early in the minigame, ended the wait for it that its tap
  // began. Its button lit again for `RELIT_MS` once that wait has ended, and not tapped again, is the tap dropped, its
  // energy kept.
  const playing =
    battle.pending !== undefined &&
    battle.unlit !== undefined &&
    (battle.pending.ready || clock.now() - battle.unlit >= PLAYING_MS);
  battle.relit =
    battle.pending && !battle.player.minigame && lit.includes(battle.pending.x)
      ? (battle.relit ?? clock.now())
      : undefined;

  if (battle.pending && playing) {
    const [user, target] = afterThrow(data.combat[battle.pending.move ?? ''], battle.stages.own, battle.stages.their);
    battle.stages = { own: user, their: target };
    battle.thrown = battle.pending.move;

    if (slot !== undefined && battle.pending.move !== undefined) {
      battle.ourEnergy.threw(slot, battle.pending.move);
    }

    battle.undefer(`${battle.pending.move ?? 'a charged move'} thrown`);
    log(`threw ${battle.pending.move ?? 'a charged move'}`, 'own', battle.pending.why);
    battle.pending = undefined;
  } else if (battle.relit !== undefined && clock.now() - battle.relit >= RELIT_MS) {
    battle.drop('its button lit again with no minigame');
  }

  return playing;
}

/** The throws weighed ahead of any hold, which `holdFor` weighs the hold against. */
interface Throws {
  /** The buttons lit, by their x. */
  lit: readonly number[];

  /** The button worth the most, and its move. */
  pick: Pick | undefined;
  picked: string | undefined;

  /** A lit move that finishes the opponent, and the lit one worth the most where `fears` say we may faint first. */
  finish: Pick | undefined;
  now: Pick | undefined;
  fears: readonly string[];

  /** Which of those goes, and why every lit move is held for the opponent's next instead, where it is. */
  throwing: Pick | undefined;
  spared: string | undefined;
}

/**
 * Holds the move chosen, where it lowers our defense, until the opponent's charged move lands, telling the hold as it
 * begins and as it ends. Answers the hold weighed on this frame, if any.
 */
function holdFor(
  battle: Battle,
  data: GameData,
  { out, fighting, frames }: Turn,
  { lit, pick, picked, finish, now, fears, throwing, spared }: Throws,
  { verdict, shielding, affordable }: Threat,
  clock: Clock,
  log: Reporter['event'],
): Hold | undefined {
  // A hold lasts only as long as our energy grows through it: the fight's own frames, one after another.
  if (battle.deferring && fighting) {
    battle.deferring.waited += battle.deferring.frame === frames - 1 ? clock.now() - battle.deferring.at : 0;
    battle.deferring.frame = frames;
    battle.deferring.at = clock.now();
  }

  // With none of our shields left, the move chosen, where it lowers our defense, waits for the charged move the
  // opponent's counted energy affords to land, where we would survive it, so that it lands on our defense as it stands.
  // Only once it is lit, and never once tapped, as for the hold for the next; never for a finish or a throw for fear of
  // fainting, which go at once. Told as it begins and as it ends. Not weighed afresh while a switch of ours is under
  // way, which leaves who is out unknown: a hold then stands as it was last weighed, its time limit running, in force
  // but for a finish or a fear, until the switch is seen to take, or taken to for want of a read that tells, ending
  // it, or seen to be refused.
  const deferrable =
    spared === undefined &&
    throwing === pick &&
    pick &&
    lit.includes(pick.x) &&
    !battle.pending &&
    !battle.bench.switching
      ? out.moves.get(pick.x)
      : undefined;
  const ongoing = deferrable !== undefined && battle.deferring?.move === deferrable ? battle.deferring : undefined;
  const opponent = battle.theirName;
  const weigh = (waited: number) =>
    deferrable === undefined
      ? undefined
      : untilTheirsLands(data, deferrable, out.us, opponent, battle.ourShields, verdict, shielding, affordable, waited);

  const standing =
    battle.bench.switching && battle.deferring?.held === true && throwing === pick ? battle.deferring : undefined;
  const rule = standing ? standing.weigh(standing.waited) : weigh(battle.deferring?.waited ?? 0);
  const hold = holding(rule, fears);
  const current = ongoing ?? standing;

  if (ongoing) {
    ongoing.weigh = weigh;
  }

  if (deferrable !== undefined && hold?.held && !ongoing?.held) {
    // A hold of another move ends as this one begins, the move chosen having changed under it.
    if (battle.deferring?.held) {
      log(`no longer holding ${battle.deferring.move}`, 'own', `${deferrable} picked`);
    }

    log(`holding ${deferrable}`, 'own', hold.why);
    battle.deferring = {
      move: deferrable,
      waited: battle.deferring?.waited ?? 0,
      frame: frames,
      at: clock.now(),
      held: true,
      weigh,
    };
  } else if (current?.held && hold && !hold.held) {
    log(`no longer holding ${current.move}`, 'own', hold.why);
    current.held = false;
  } else if (battle.deferring?.held && !ongoing && lit.length > 0 && !battle.bench.switching) {
    // Another throw taking over, on a frame with a button lit rather than one hidden by a throw or a prompt; not the
    // held move still chosen, its button misread unlit for a frame. Not while a switch of ours is under way, which
    // tells the hold's end once it is seen to go through.
    const instead =
      finish?.why ??
      now?.why ??
      spared ??
      (picked !== battle.deferring.move ? `${picked ?? 'another'} picked` : undefined);

    if (instead !== undefined) {
      log(`no longer holding ${battle.deferring.move}`, 'own', instead);
      battle.deferring.held = false;
    }
  }

  return hold;
}

/** What `choose` decided on a frame. */
export interface Choice {
  lastHit: boolean;

  /** Whether a shield offered is taken, and why either way. */
  shield: boolean;
  shielding: Shielding;

  /** The opponent's energy as counted and what it can afford, and ours as read, where our fast move was. */
  estimate: Estimate | null;
  affordable: number | undefined;
  counted: Estimate | null;

  /** The buttons lit, by their x. */
  lit: readonly number[];

  /** The throw chosen, and its button, none while it is held. */
  throwing: Pick | undefined;
  best: number | undefined;

  /** Why the move chosen would fill too late, where the throw goes for that. */
  worn: string | undefined;

  /** Whether a lit move finishes the opponent, and whether a throw of ours tapped is taken to be playing. */
  finish: boolean;
  playing: boolean;

  /**
   * Whether nothing lit is to be thrown: every lit move held for the opponent's next, or the move chosen for its move
   * to land; and whether nothing lit is thrown while a read names the lit buttons.
   */
  held: boolean;
  naming: boolean;

  /** Whether the fast move under way is to light a button, as `UNDERWAY_MS` says. */
  lighting: boolean;
}

/**
 * How long after the fast move that lights a button begins no more are swiped for in GBL, in milliseconds. A swipe too
 * near the light starts another fast move, which the throw then waits out: in a recorded GBL set that stopped at 0.7s,
 * 6 of 20 throws after a fast move of two turns did, the last swipe begun 0.05s to 0.20s before the light, and none of
 * 20 in the next set, at 0.6s. Stopped too soon, the fast move never begins, though swiping only until our energy rose
 * was enough for it in all 5 of the first set's that show it. Of 0.4s to 0.7s replayed over five recorded sets, 0.55s
 * and 0.6s lost the least time to throws gone late and swipes missed together.
 *
 * Not in training, where none of 53 throws waited one out: one goes ~0.65s after its button lights there, to GBL's
 * ~0.2s, so the next fast move begins that much later, and swipes ending 0.63s and 0.75s after our energy rose began
 * none.
 */
const UNDERWAY_MS = 600;

/**
 * How long before the button lights the swipes stop at the latest, in milliseconds. A fast move of one turn, 0.5s, as
 * Dragon Breath, lights it before `UNDERWAY_MS` is up. Ours were all of two or three in the recorded sets, so whether
 * one of a single turn is under way by then is not known.
 */
const LEAST_MS = 300;

/**
 * How long past when that button should light the swipes still wait for it, in milliseconds. The first fast move can
 * begin half a second after the fight comes back, and one drawn as beginning on time landed 0.9s late. Of 130 buttons
 * waited for in six recorded GBL sets, 116 lit by 0.19s past it, 13 from 0.2s to 0.9s and one at 2.3s, as the
 * opponent's next Pokémon came in.
 */
const LATE_MS = 1000;

/**
 * How long after the fast move waited on has landed the swipes still wait for the button, in milliseconds: it is drawn
 * filling before it is drawn lit, for up to 0.19s over the 84 lit in three recorded GBL sets, and our energy rises once
 * two frames of that agree. Past it the fast move left the button short, and the next has to be swiped for.
 *
 * It is also how long they wait, as the fight comes back, for a button read as unlit though another's fill shows the
 * energy for it: the HUD fades in, and on its first frame a lit button can be too faint to be read as lit. Of 20 lit as
 * the fight came back in five recorded GBL sets, 5 were read so. After the swipe made on that frame, three were thrown
 * 0.5s to 1.5s later and two not before one side fainted, where the 15 read as lit at once went within 0.41s.
 *
 * Where the labels are unread too, the card's costs show it, as `OurEnergy` has it: of the 298 times in 18 recorded
 * runs the fight came back so, 10 had a button lit within `DRAWN_MS` that first read as unlit. All 10 were shown, and 2
 * others held up for nothing, 0.04s in all.
 */
const DRAWN_MS = 150;

/**
 * How long before a button may light sooner than timed the swipes stop for it, in milliseconds. A fast move of ours can
 * be read as landing well after it did, the next already under way from when it did land, if we were swiping then: in
 * a recorded GBL set two Psycho Cuts, of 1s, were read as landing 0.36s apart, and the swipes between began a third,
 * which the throw waited out. 0.4s is what `UNDERWAY_MS` leaves of a fast move of two turns.
 *
 * It is also how long before for what is left of a fast move the opponent's charged move cut off. With half a second
 * left the swipes go on for the first 0.1s of the fight coming back: one then begins another, should none be left.
 */
const SOONER_MS = 400;

/**
 * Whether to take a shield and which of our charged moves to throw on this frame, telling as they begin and end the
 * holds and the throws held back.
 */
export function choose(
  battle: Battle,
  data: GameData,
  meta: Meta | null | undefined,
  turn: Turn,
  clock: Clock,
  log: Reporter['event'],
): Choice {
  const { mode, frameKind, party, ready, out, cap } = turn;
  const { slot, ours, moves, us, them, facing } = out;
  const health = battle.steady.health;
  const threat = threatOf(battle, data, meta, party, out, cap);
  const { estimate, raised, affordable, verdict, shielding, shield, fast, prioritising, losing, lastHit } = threat;
  const ownForms = formsOf(data, us);
  const theirTypes = typesOf(data, them);
  const lit = ready.map(([x]) => x);
  const mirror = us.species !== null && us.species === battle.seen.opponent ? us.species : undefined;
  const pick = bestButton(data, moves, ownForms, theirTypes, {
    bait: battle.theirShields > 0,
    lastHit,
    mirror,
    lit,
  });

  const playing = settleThrow(battle, data, lit, slot, clock, log);

  // A lit move that would finish the opponent goes now, whatever is held for: a turn waited is a hit taken. Live, a
  // Swampert held for Earthquake while Hydro Cannon could have finished a Giratina at 12%, and fainted first. Not while
  // the league's cap is unread, which would leave a CP misread over it to be built as if it were read.
  const finish =
    cap === undefined
      ? undefined
      : finisher(
          data,
          moves,
          lit,
          facing.own,
          facing.opponent,
          health.opponent,
          battle.theirShields,
          cap,
          battle.stages,
        );

  // No shield to be taken against a move the opponent's counted energy already affords and that would faint us, or its
  // next fast move fainting us whatever the shields, and there may be no time left to hold energy for the move chosen:
  // the lit button worth the most goes now, a shield drawn or damage dealt being better than fainting with the energy
  // stored. Only on the count's word or a fast hit measured or modelled, a faint feared for something unknown being no
  // sign that one is coming.
  const afforded =
    !shield && verdict.faints && verdict.afforded !== undefined
      ? `${verdict.afforded} would faint us, ${affordable} energy affords it`
      : losing;

  // Seen sooner than either, where our energy is read: the move chosen filling only after their fast moves have worn
  // us down. Once a throw is tapped for it, it stands until the throw plays or is lost: our energy rises a fast move at
  // a time, and the fear comes on shortly before one lands and goes as it does. Live, Kyogre so went back to swiping
  // after each of its first two taps of Avalanche, and lost both, its HP falling from 24% to 5% meanwhile (#3229).
  const counted = slot !== undefined && ours ? battle.ourEnergy.estimate(slot) : null;
  const picked = pick && moves.get(pick.x);
  const worn =
    fast === undefined && afforded === undefined && picked
      ? (wornDown(data, picked, counted, health.own, battle.energy.step, estimate, battle.theirName) ??
        battle.pending?.worn)
      : undefined;
  const fears = [fast, afforded, worn].filter((fear) => fear !== undefined);
  const now =
    pick && fears.length > 0
      ? beforeFainting(data, moves, lit, ownForms, theirTypes, pick, fears.join('; '), { lastHit })
      : undefined;

  // Won, the throw a lost CMP would have made now, told once: the move it would have thrown as our last hit, as a lost
  // one counts it. Not where a finish or another fear throws anyway.
  const withheld =
    pick && prioritising?.wins && battle.prioritised !== prioritising.key && !finish && fears.length === 0
      ? beforeFainting(data, moves, lit, ownForms, theirTypes, pick, prioritising.why, {
          lastHit: true,
        })
      : undefined;

  if (withheld && prioritising) {
    log(`not throwing ${moves.get(withheld.x) ?? 'a charged move'} yet`, 'own', prioritising.why);
    battle.prioritised = prioritising.key;
  }

  // A finish before a throw for fear of fainting: the opponent gone, its hit that would faint us never comes, where the
  // one lit worth the most could leave it standing to land it.
  const throwing: Pick | undefined = finish ?? now ?? pick;

  // While a read of the `seen` now held is under way, or due once the HUD has faded in, no lit button is thrown if any
  // is unnamed, for as long as the read takes, about 70ms: thrown unnamed, a move could be the weaker of two, and its
  // minigame's bubbles would be of no colour known. That covers one of ours sent in after a faint with energy banked,
  // lit at once and read at once. So too until a read judges a switch of ours under way, or `UNTOLD_READS` tell nothing
  // of it, whose tap forgot our moves: one may take `SWITCHED_MS` to, and a move lit as it was tapped, which the switch
  // was to bank, would otherwise be thrown on the next frame, of no type known (#994). Not a named move that is to go
  // now, a finish or a throw for fear of fainting, the turn waited being what either is thrown to save.
  const naming =
    (finish ?? now) === undefined &&
    (battle.sighting?.from === battle.seen || fadingIn(battle, clock) || battle.bench.switching) &&
    lit.some((x) => !moves.has(x));

  // Ahead of any throw about to go, finish or not: fast moves that finish an opponent with another to come before it
  // can throw leave the energy lit for the next, as a player held Brave Bird for a Mewtwo while Galarian Moltres's fast
  // moves finished a Giratina at 15%. Held by handing `Player` nothing to throw. Never once a throw is tapped and not
  // yet played: a banner read landing meanwhile can lower the count into a hold, which would stop a lost tap's retap,
  // the counts it rests on staying paused until the throw plays. Nor where the next fast move would faint us: `spare`
  // weighs their fast moves by the step measured, where `fastFaints` may have found one hit enough by the model at the
  // stages as they stand, and a Pokémon fainted carries no energy on.
  const going = !battle.player.minigame && lit.some((x) => throwing === undefined || x === throwing.x);
  const spared =
    going && fast === undefined
      ? spare(
          data,
          {
            matchup: facing,
            hp: health,
            shields: battle.theirShields,
            left: battle.left.opponent,
            steps: { ours: battle.hits.step, theirs: battle.energy.step },
            estimate: raised,
            seen: battle.theirSeenMoves,
            fast: ours?.fast,
          },
          meta,
        )
      : undefined;

  if (spared !== undefined && battle.sparing !== battle.seen.opponent) {
    const names = lit.flatMap((x) => moves.get(x) ?? []);

    log(`holding ${names.length > 0 ? names.join(' and ') : 'our charged moves'} for the next`, 'own', spared);
    battle.sparing = battle.seen.opponent;
  }

  const throws = { lit, pick, picked, finish, now, fears, throwing, spared };
  const hold = holdFor(battle, data, turn, throws, threat, clock, log);

  // The button to throw, none while a hold is on: `Player` is handed nothing lit to throw then, and nothing is told as
  // thrown.
  const held = spared !== undefined || hold?.held === true;
  const best = held ? undefined : throwing?.x;

  // Whichever button lights next, chosen or not: a move not chosen is thrown as it lights where it would finish the
  // opponent, or where the one chosen would not fill before we faint.
  const lights = mode.mode === 'gbl' && !held && slot !== undefined && ours ? battle.ourEnergy.lights(slot) : undefined;

  const from = lights?.resumed
    ? lights.at - SOONER_MS
    : lights && Math.min(lights.begun + UNDERWAY_MS, lights.at - LEAST_MS);

  // Where the one before was read late, the one under way may have begun as that was due, or as the swipes went on
  // since, and not as it was read. With a wait on until that read, nothing was swiped and nothing is under way.
  const sooner =
    lights?.due !== undefined && battle.swiping !== undefined
      ? Math.max(lights.due, battle.swiping) + lights.at - lights.begun
      : Infinity;

  if (lights && from !== undefined && clock.now() >= from) {
    battle.lighting = { begun: lights.begun, by: lights.at + LATE_MS };
  } else if (lights && clock.now() >= sooner - SOONER_MS && lights.begun !== battle.lighting?.begun) {
    battle.lighting = { begun: lights.begun, by: sooner + DRAWN_MS };
  }

  // The one waited on has landed where another has begun since, and with nothing lit it was short.
  const awaited = battle.lighting;
  const short = lights !== undefined && !going && lights.begun !== awaited?.begun;
  const by = awaited && (short ? Math.min(awaited.by, lights.begun + DRAWN_MS) : awaited.by);

  // As the fight comes back, a lit button can be read as unlit for a frame, and a swipe on it would hold the throw up.
  const drawing = mode.mode === 'gbl' && battle.ourEnergy.afforded && clock.now() < battle.ourEnergy.back + DRAWN_MS;

  // Until it lights and is thrown, or, lit and not to be, until then alone.
  const lighting = !held && (drawing || ((lights !== undefined || going) && by !== undefined && clock.now() < by));

  battle.swiping = lighting ? undefined : (battle.swiping ?? clock.now());

  // A bait held in a mirror for the move it stands in for, told as its button lights alone.
  const bait = throwing === pick ? pick?.held : undefined;
  const baiting =
    bait !== undefined && lit.includes(bait) ? `holding ${moves.get(bait)} for ${picked} to light` : undefined;

  if (baiting !== undefined && baiting !== battle.mirrored) {
    log(baiting, 'own', pick?.why);
    battle.mirrored = baiting;
  }

  if (frameKind === 'shield' && !battle.offered?.taken) {
    battle.offered = { why: shielding.why, taken: false };

    if (shielding.keptFor) {
      battle.kept = { slots: shielding.keptFor, opponent: battle.seen.opponent, shields: battle.ourShields };
    }
  }

  return {
    shield,
    shielding,
    lastHit,
    estimate,
    affordable,
    counted,
    lit,
    throwing,
    best,
    worn: throwing === now ? worn : undefined,
    finish: finish !== undefined,
    playing,
    held,
    naming,
    lighting,
  };
}
