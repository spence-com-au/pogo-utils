/**
 * What each frame of the battle under way shows on its HUD, counted into its `Battle`: each side's shields, Poké Balls
 * and HP, the faints and the opponent's throws those show, who is out and the energy the fight gives either side. Read
 * by colour, cheaply enough for every frame; the HUD's names, CPs and move labels, slower to read, are read beside the
 * battle by `text-reads.mts`.
 */

import type { GameData } from '../../core/game-master.mts';
import type { Point } from '../../core/layout.mts';
import type { Image } from '../../core/png.mts';
import type { Battle } from './battle.mts';
import type { Defender } from './bench.mts';
import type { Side } from './damage.mts';
import { readEffect } from './effect.mts';
import type { Matchup } from './energy.mts';
import type { Health } from './health.mts';
import type { Card } from './party.mts';
import { buttonFill, type FrameKind, LAYOUTS, layoutsOf } from './recognise.mts';
import type { Reporter } from './reporter.mts';
import type { Clock, Reads } from './run.mts';
import { activeOf, ownMoves, type Shown } from './strategy.mts';

/**
 * How much fuller than before the opponent's bar must read to be a newcomer's, as a fraction of it: ten times the pixel
 * the bar is read to, so a misread does not pass for one.
 */
const NEWCOMER = 0.1;

/**
 * How many frames the shield prompt must show for to be counted as the opponent's throw, as `Player` settles on it, and
 * the countdown where the throw puts up no prompt, none of our shields being left.
 */
const THROWN = 3;

/**
 * How long after its last frame the switch prompt is still taken to be up, in milliseconds: still owed its answer, and
 * our side still forgotten on its frames. Sliding in or out, it reads as the fight for the odd frame. Replayed off a
 * live run's video, Palkia's prompt showed for a frame, read as the fight for the next 113ms, showed for half a second,
 * read as the fight for 90ms and showed for a last frame, its frames 152ms apart at the most, at a frame each 25–40ms.
 * Ended by the first frame of the fight, its later frames were owed nothing: none was tapped, and none forgot our side.
 *
 * A run whose turns are held up sees them further apart: of 38 live runs kept with `--keep-frames`, up to 0.85s. Held
 * past the prompt's end it costs nothing, the fight played meanwhile and no faint coming so soon after one, the
 * newcomer taking 1.5s to fly in.
 */
const FLICKER_MS = 1_500;

/** Pokémon left by the Poké Balls, a faint being for good: the lower of the count before and a read, either if null. */
export const fewer = (was: number | null, read: number | null) =>
  read === null ? was : was === null ? read : Math.min(was, read);

/** Whether a frame shows the HUD: the fight, or a charged move under way. */
export const hudUp = (frameKind: FrameKind) =>
  frameKind === 'battle' || frameKind === 'charged' || frameKind === 'playing';

/**
 * Counts the opponent's charged moves into its energy, each once it has shown for `THROWN` frames: a shield prompt as
 * it goes, or with none of our shields left, the countdown a throw puts up instead, which `countingDown` says this
 * frame shows. Each cuts off the fast move of ours under way.
 */
export function countThrows(
  battle: Battle,
  frameKind: FrameKind,
  countingDown: boolean,
  clock: Clock,
  log: Reporter['event'],
): void {
  const answered = frameKind !== 'shield' && battle.prompted >= THROWN;

  if (answered && battle.matchup) {
    battle.energy.threw(battle.matchup, battle.theirMoves.get(battle.matchup.opponent.species ?? ''));
  }

  battle.prompted = frameKind === 'shield' ? battle.prompted + 1 : 0;
  battle.unprompted = hudUp(frameKind) ? 0 : battle.unprompted + (countingDown ? 1 : 0);

  const unprompted = countingDown && battle.unprompted === THROWN;

  if (answered || unprompted) {
    battle.ourEnergy.cut(clock.now());
  }

  if (unprompted) {
    log(`${battle.theirName} threw a charged move`, 'opponent', 'none of our shields left to prompt for');

    if (battle.matchup) {
      battle.energy.threw(battle.matchup, battle.theirMoves.get(battle.matchup.opponent.species ?? ''));
    }
  }
}

/**
 * Counts each side's shields and Pokémon left off the HUD, handing `around` the frames of each faint the Poké Balls
 * show.
 */
export function countHud(
  battle: Battle,
  frame: Image,
  frameKind: FrameKind,
  reads: Reads,
  clock: Clock,
  log: Reporter['event'],
  around: (event: string) => void,
): void {
  // Never more than the last count, a shield once spent staying spent: a banner over the HUD reads as one of theirs
  // held, and leaves ours unread.
  if (hudUp(frameKind)) {
    const held = Math.min(battle.theirShields, reads.opponentShields(frame));

    if (held < battle.theirShields) {
      log(`${battle.theirName} shielded${battle.thrown ? ` our ${battle.thrown}` : ''}`, 'opponent');
    }

    battle.theirShields = held;
    battle.ourShields = Math.min(battle.ourShields, reads.ownShields(frame) ?? battle.ourShields);
  }

  // The switch prompt leaves the Poké Balls in view, ours already showing the faint it follows.
  if (frameKind === 'shield') {
    return;
  }

  const balls = reads.pokemonLeft(frame);
  const ballsLeft = {
    own: fewer(battle.left.own, balls.own),
    opponent: fewer(battle.left.opponent, balls.opponent),
  };

  for (const side of ['own', 'opponent'] as const) {
    if ((ballsLeft[side] ?? Infinity) < (battle.left[side] ?? -Infinity)) {
      around(`faint-${side}`);
    }
  }

  // The opponent fainting begins its pick, and a throw of ours still to play, tapped before our fast move fainted it,
  // never plays: its button lights again once the newcomer is in. Live, Dragonite tapped Outrage at 867.0s, Mewtwo's
  // Poké Ball went grey at 867.5s and Outrage lit again as Kyogre came in at 873.3s, the pick taken for its minigame
  // and told as thrown at 870.8s.
  if ((ballsLeft.opponent ?? Infinity) < (battle.left.opponent ?? -Infinity)) {
    battle.theirFaintAt = clock.now();

    // A switch of ours waiting to be tapped was decided on against the one fainted.
    battle.bench.forget();

    if (battle.pending) {
      battle.drop(`${battle.theirName} fainted first`);
      battle.player.forget();
    }
  }

  battle.left = ballsLeft;
}

/**
 * Reads each side's HP bar into the battle's steady HP, answering the bars as this frame read them, and forgets the
 * opponent read where its bar shows a newcomer.
 */
export function readBars(battle: Battle, frame: Image, frameKind: FrameKind, reads: Reads): Health | undefined {
  // Read at the shield prompt as well as through the fight: the prompt hides the HUD, but not the bars.
  const bars = frameKind !== 'switch' && !battle.player.minigame ? reads.readHealth(frame) : undefined;
  const theirs = battle.steady.health.opponent;

  if (bars) {
    battle.steady.read(frame, bars);
  }

  const health = battle.steady.health;

  // A bar of theirs fuller than the last is a newcomer's, HP never coming back, sent in with the HUD up throughout:
  // what was read of the one before is not its, and is read again at once rather than standing for up to `READ_MS`, the
  // newcomer's hits counted to the energy of the one it replaced. Measured on the HP decided on, a misread low being no
  // HP for the next steady reading to rise from.
  if (theirs !== null && health.opponent !== null && health.opponent - theirs >= NEWCOMER) {
    battle.departed = battle.seen.opponent ?? battle.departed;
    battle.seen = { ...battle.seen, opponent: null, opponentCp: null, opponentTypes: null };
    battle.readAt = -Infinity;
    battle.energy.pause();
    battle.hits.pause();
  }

  return bars;
}

/**
 * Counts the faints of ours: the one a switch prompt was up for, once it is gone, and the one out, where the Poké Balls
 * show one fewer of ours than have fainted.
 */
export function countFaints(
  battle: Battle,
  data: GameData,
  party: readonly Card[],
  frameKind: FrameKind,
  clock: Clock,
  log: Reporter['event'],
): void {
  // The prompt is gone once no frame has shown it for `FLICKER_MS`, not at the first frame of the fight, which may be
  // the prompt sliding in or out. Gone unanswered, the game's timer having picked, it still owes the faint the Poké
  // Balls caught on it.
  const over = clock.now() - battle.switchAt >= FLICKER_MS;

  if (
    over &&
    battle.prompt?.fainted !== undefined &&
    !battle.prompt.answered &&
    !battle.prompt.told &&
    battle.fainted.has(battle.prompt.fainted)
  ) {
    log(`${party[battle.prompt.fainted]?.species ?? '?'} fainted`, 'own', 'the switch prompt went unanswered');
  }

  battle.prompt = over ? undefined : battle.prompt;

  // One fewer of ours by the Poké Balls than the faints counted is the one out fainting, counted whether or not a
  // switch prompt is answered for it: the game's timer picks when one is not, or it goes unrecognised, and counted only
  // off our taps, every slot named after it was the one before. Told here unless this frame is the switch prompt, whose
  // answer tells it, and kept for the prompt only where none has shown yet.
  if (battle.left.own === null || battle.left.own >= party.length - battle.fainted.size) {
    return;
  }

  // A switch tapped just before the faint never took, and the one it was tapped away from is the one that fainted.
  battle.sent = battle.bench.fainted(clock.now()) ?? battle.sent;

  // A move read that none of ours still standing can hold is a misread, which says nothing of who is out, and leaves it
  // to the one last sent in: with our name unread a label is matched among every move, and live `TIVE`, the end of
  // SUPER EFFECTIVE beneath Xerneas's Moonblast, read as Dive.
  const gone =
    activeOf(data, party, battle.fainted, battle.seen.moves.values(), battle.sent) ??
    activeOf(data, party, battle.fainted, [], battle.sent);

  if (gone !== undefined) {
    battle.drop(`${battle.seen.own ?? party[gone]?.species ?? 'ours'} fainted first`);
    battle.player.forget();
    battle.fainted.add(gone);
    battle.faintAt = clock.now();
    battle.caught = battle.prompt ? battle.caught : { slot: gone, told: frameKind !== 'switch' };

    // The prompt forgot it already; with none, as for the last one sent in, nothing else does.
    if (frameKind !== 'switch') {
      log(`${battle.seen.own ?? party[gone]?.species ?? '?'} fainted`, 'own', 'one fewer of our Poké Balls');
      battle.undefer('ours fainted');
      battle.forgetOwn();
    }
  }
}

/** Who is out on each side, as the HUD and our party have it. */
export interface Out {
  /** The slot of ours out, where it is known, and its card's moves, where they are its own. */
  slot: number | undefined;
  ours: Card['moves'];

  /** Every charged move of its card, where all were read and no switch of ours is still to be judged. */
  charged: readonly string[] | undefined;

  /**
   * Our charged moves by their buttons' x, as the card names them or else the HUD's labels, as `cardNamed` says: labels
   * can take seconds to be read once ours is sent in, five for Zamazenta in a recorded GBL battle, and with none read
   * Mega Mewtwo Y threw Psystrike, the first to light, at an unshielded Zacian that Focus Blast would have finished
   * (#3819). Not while a switch of ours is still to be judged, when the one out may yet be the one before. Never put in
   * `Battle.seen`, whose moves tell which slot is out: the card's own would bear out whichever slot it was taken from.
   */
  moves: ReadonlyMap<number, string>;

  /** Each side's species and the types its icons show, and with their CPs as read and the league's cap, the matchup. */
  them: Shown;
  facing: Matchup;

  /**
   * Ours by its card's CP while the HUD's is unread. Not while a switch of ours is still to be judged, when the one out
   * may yet be the one before: its CP is then left unread.
   */
  us: Side;

  /** Ours as a shield is weighed for: the one out, or both of ours a switch still to be judged is between. */
  defenders: readonly Defender[];
}

/**
 * Our charged moves by their buttons' x, named by `all`, every one the card has, in the order its panel lists them. The
 * game lays the buttons out in that order, left to right, a Mega's mega move between the other two: 2,631 of 2,634
 * labels read off 66 recorded runs of six Pokémon stood so, as do those of Palkia and Xerneas among the fixtures. Every
 * label found out of that order was itself misplaced, so one of the card's own read anywhere else is set aside. In one
 * recorded battle Psystrike's was read under Focus Blast's button, in another Focus Blast's under Psystrike's, and in a
 * third Behemoth Blade's between its button and Close Combat's, which left Zacian the one move for 23s. Where a label
 * names a move the card does not have, the card is misread or another's, and the moves are as `read` off the labels
 * alone.
 */
function cardNamed(read: ReadonlyMap<number, string>, all: readonly string[]): ReadonlyMap<number, string> {
  const [first, second, mega] = all;
  const order = mega === undefined ? all : [first, mega, second];
  const named = new Map<number, string>(
    (LAYOUTS[all.length - 1] ?? []).flatMap((x, i) => {
      const move = order[i];

      return move === undefined ? [] : [[x, move]];
    }),
  );

  return [...read.values()].every((move) => all.includes(move)) ? named : read;
}

/** Who is out on each side, with `cap` the league's CP cap, `undefined` while it is unread. */
export function outOf(battle: Battle, data: GameData, party: readonly Card[], cap: number | null | undefined): Out {
  // A nickname in the HUD leaves the species to the party: whichever slot is out. Its card's moves are ours only where
  // the HUD names no other species than the card.
  const slot = activeOf(data, party, battle.fainted, battle.seen.moves.values(), battle.sent);
  const ourCard = slot === undefined ? undefined : party[slot];
  const own = battle.seen.own ?? ourCard?.species ?? null;
  const card = ourCard && (battle.seen.own === null || battle.seen.own === ourCard.species) ? ourCard : undefined;
  const ours = card?.moves;
  const charged = ours && card && !battle.bench.switching ? ownMoves(data, card) : undefined;
  const moves = charged ? cardNamed(battle.seen.moves, charged) : battle.seen.moves;
  const cardCp = battle.bench.switching ? null : (card?.cp ?? null);
  const us = { species: own, types: battle.seen.ownTypes, cp: battle.seen.ownCp ?? cardCp };
  const them = { species: battle.seen.opponent, types: battle.seen.opponentTypes };
  const facing: Matchup = {
    own: { ...us, cp: battle.seen.ownCp },
    opponent: { ...them, cp: battle.seen.opponentCp },
    cap: cap ?? null,
  };

  const defenders = battle.bench.between ?? [{ own: us, stages: battle.stages.own }];

  return { slot, ours, charged, moves, us, them, facing, defenders };
}

/**
 * Counts the energy the fight gives each side off the bars, `bars` as this frame read them, answering whether this
 * frame is the fight's own.
 */
export function countEnergy(
  battle: Battle,
  frameKind: FrameKind,
  bars: Health | undefined,
  { slot, ours, charged, moves, facing }: Out,
  frame: Image,
  ready: readonly Point[],
  clock: Clock,
): boolean {
  // Only the fight's own frames count our fast moves, and the opponent's for the most it can hold: the shield prompt, a
  // charged move under way and a switch pause them. The opponent's hits on our bar are counted through a charged move
  // under way too, bar our minigame: ours sent in shows no button until it has flown in, and in a kept run Tyranitar's
  // fast move landed on Dragonite 0.2s before its button was drawn. A frame with our bar not found does neither, the
  // drop across it still the fight's. A frame that did find it counts the HP decided on, a misread's drop and the rise
  // back from it being no hits.
  const health = battle.steady.health;
  const bar = bars && bars.own !== null ? health.own : null;
  const theirBar = bars && bars.opponent !== null ? health.opponent : null;
  const fighting = (frameKind === 'battle' || frameKind === 'charged') && !battle.player.minigame;

  if (!hudUp(frameKind) || battle.player.minigame) {
    battle.energy.pause();
  } else if (bar !== null) {
    battle.energy.read(clock.now(), bar, facing, () => readEffect(frame));
  }

  if (!fighting) {
    battle.hits.pause();
    battle.energy.stood();

    // A prompt or our minigame is the fight standing still. Our buttons' names hidden may be a fast move's artwork.
    if (frameKind === 'playing' && !battle.player.minigame) {
      battle.ourEnergy.hidden(clock.now());
    } else {
      battle.ourEnergy.pause(clock.now());
    }
  } else {
    battle.energy.fought(clock.now(), facing);

    // The buttons are the one out's, whose card's moves are ours, and as many as it has.
    if (slot !== undefined && ours) {
      const xs = layoutsOf(moves.keys()).find(({ length }) => length === charged?.length) ?? [...moves.keys()];
      const buttons = xs.map((x) => ({
        move: moves.get(x),
        fill: buttonFill(frame, x, xs),
        lit: ready.some(([at]) => at === x),
      }));

      battle.ourEnergy.read(slot, frame, clock.now(), buttons, charged ?? [...moves.values()]);
    } else {
      battle.ourEnergy.pause(clock.now());
    }

    if (theirBar !== null) {
      battle.hits.read(clock.now(), theirBar, facing);
    }
  }

  return fighting;
}
