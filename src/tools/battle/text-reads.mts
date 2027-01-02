/**
 * The battle's text, read beside it rather than holding it up: the HUD's names, CPs and move labels, the banner naming
 * each charged move thrown at us, and the `Get Ready!` of a throw of ours held back. Each step begins a read where one
 * is due, or takes up one that has come back, into the `Battle` it was begun for.
 */

import { said } from '../../errors.ts';
import type { GameData } from '../../core/game-master.mts';
import type { Colour, Image } from '../../core/png.mts';
import type { Battle } from './battle.mts';
import { NO_STAGES, afterThrow } from './damage.mts';
import { hudUp } from './hud.mts';
import type { Card } from './party.mts';
import { merge, readBanner, readBattle, readGetReady, settle } from './read.mts';
import type { FrameKind } from './recognise.mts';
import type { Reporter } from './reporter.mts';
import type { Clock } from './run.mts';
import { readTypes } from './typing.mts';

/**
 * How often the battle's names and move labels are read again, from when the last read began, in milliseconds: what it
 * reads changes only when a Pokémon on either side does. A read of its two bands takes about 70ms, two frames of the
 * stream's 30 a second, so it runs beside the battle rather than holding it up, which would leave every frame meanwhile
 * unplayed, no swipe going out and a prompt or a lit button seen late.
 */
export const READ_MS = 3_000;

/**
 * How often they are read while the last of theirs named has fainted, in milliseconds: until the next is named, its
 * hits are counted to the one that fainted. A bar fuller than the last says at once that it is in, but one coming back
 * hurt has no such bar: in a recorded GBL battle Mega Mewtwo Y, back on 56%, was named 2.5s after the HUD had it, and
 * two of its fast moves went to Garchomp (#3818).
 */
const GONE_MS = 500;

/**
 * How long the HUD takes to fade in as the fight comes back, in milliseconds: read before it has, a name or a CP can
 * come out wrong and stand until the next read. Live, `Melmetal` read as Mew on the first two frames, and was told as
 * switched out for 3.2s.
 *
 * Over the 1,121 times the HUD came back in 30 kept runs on three phones, read on its first frame it gave a wrong CP of
 * the opponent's 110 times, of ours 51 and a wrong name 40; after 0.3s 28, 12 and 3; and after 0.5s 13, 5 and 2, about
 * as often as at any time after.
 */
const FADED_MS = 500;

/**
 * How long after a shield prompt, or the countdown of a throw with no shield of ours left to prompt for, the banner
 * naming the move is looked for, and how often, in milliseconds. The banner follows the move's animation, a shield's
 * included: 2.4s after a prompt for Groudon's Solar Beam, past 3.9s for a Rhyperior's, the wall still up at the last of
 * twelve reads, and read 2.1s after the countdown for Greninja's Hydro Cannon. Read beside the battle rather than
 * holding it up, as the menu is, the battle having often come back by then.
 */
const BANNER_MS = 8_000;
const BANNER_EVERY_MS = 300;

/**
 * How long after a faint of ours, a switch prompt's frame or its answer the HUD may go on naming the one that fainted,
 * in milliseconds. Live, Palkia's name stood 2.7s after its Poké Ball went grey, until half a second after the prompt
 * was answered. Past it, a name the HUD reads is the one out's, even of a fainted species: a second of it on the team,
 * or a faint `activeOf` pinned on the wrong slot. Within it the name cannot tell those from the HUD's, so they go by
 * the party's name alone, their CP and labels unread and their lit buttons unthrown, until it is up.
 */
const STALE_MS = 3_000;

/**
 * Looks for the banner naming the move just thrown at us, once it lands, whether or not a shield was taken or there was
 * one to take: from a shield prompt or, `countingDown`, the countdown of a throw with none of our shields left.
 */
export function lookForBanner(
  battle: Battle,
  frame: Image,
  frameKind: FrameKind,
  countingDown: boolean,
  data: GameData,
  clock: Clock,
  log: Reporter['event'],
): void {
  // The banner is drawn over the battle and over the frames that read as neither, so it is looked for on both.
  if (frameKind === 'shield' || countingDown) {
    battle.bannerUntil = clock.now() + BANNER_MS;
  } else if (
    battle.seen.opponent &&
    !battle.bannerReading &&
    !battle.player.minigame &&
    clock.now() < battle.bannerUntil &&
    clock.now() - battle.bannerAt >= BANNER_EVERY_MS
  ) {
    battle.bannerAt = clock.now();
    battle.bannerReading = true;

    // Kept in the battle's own record, which a read finishing after the next battle has begun leaves alone. The move
    // named settles what the throw cost the opponent, which until now was counted as its cheapest.
    const { opponent } = battle.seen;

    // One banner a throw, prompted or counted down, the read stopping at the first that names a move: so each is one
    // throw of theirs, its stages moved unless the thrower has since gone.
    void readBanner(frame, data, battle.seen)
      .then((move) => {
        if (move) {
          const used = battle.theirMoves.get(opponent) ?? new Set();
          battle.theirMoves.set(opponent, used.add(move));
          const settled = battle.energy.named(opponent, move);
          battle.bannerUntil = -Infinity;
          log(`${opponent} has ${[...used].join(' and ')}`, 'opponent');

          if (battle.seen.opponent === opponent) {
            battle.anchored ||= settled;
            const [user, target] = afterThrow(data.combat[move], battle.stages.their, battle.stages.own);
            battle.stages = { own: target, their: user };
          }
        }
      })
      .catch((error: unknown) => log(`banner not read: ${said(error)}`, undefined, undefined, true))
      .finally(() => (battle.bannerReading = false));
  }
}

/**
 * Looks for the `Get Ready!` of a throw of ours held behind the opponent's, which begins its minigame with no tap of
 * its own, `Get Ready!` the first sign of it.
 */
export function lookForReady(
  battle: Battle,
  frame: Image,
  frameKind: FrameKind,
  clock: Clock,
  log: Reporter['event'],
): void {
  // Our HP bar is none, the minigame's zoomed camera hiding it as Charizard's Overheat did for 1.4s in a kept run, and
  // nor are bubbles of our move's colour, which Zamazenta's red body showed under Garchomp's Sand Tomb. Looked for on
  // the frames of a charged move under way that `Player` is not swiping as our minigame, which a throw not held back
  // has been since its tap.
  const { pending } = battle;

  if (
    pending &&
    frameKind === 'playing' &&
    !battle.player.minigame &&
    !battle.readyReading &&
    clock.now() - battle.readyAt >= BANNER_EVERY_MS
  ) {
    battle.readyAt = clock.now();
    battle.readyReading = true;

    void readGetReady(frame)
      .then((ready) => {
        pending.ready ||= ready;
      })
      .catch((error: unknown) => log(`Get Ready! not read: ${said(error)}`, undefined, undefined, true))
      .finally(() => (battle.readyReading = false));
  }
}

/**
 * Takes up the battle's read once it is back, merged before anything this frame shows can clear `seen`: it was read off
 * an earlier frame, which showed what it read.
 */
export function mergeRead(battle: Battle, party: readonly Card[], clock: Clock, log: Reporter['event']): void {
  if (!battle.sighting?.done || battle.sighting.from !== battle.seen) {
    return;
  }

  const { done: read, at, left } = battle.sighting;
  battle.sighting = undefined;

  if ('error' in read) {
    throw read.error;
  }

  // The switch of ours under way judged ahead of a newcomer of theirs the same read names, so that a drop counts
  // against the one it was tapped against. A read begun too soon to judge by says when the next is due.
  const judged = battle.bench.judge(read, at, party, clock.now());

  // Refused, ours gets back what the tap forgot of it: its moves too, which the labels may not show again before its
  // next throw, and without which that throw has no type to look for its minigame's bubbles by (#988). Live, after two
  // taps to Kyogre were dropped, Zamazenta's Close Combat was tapped within 1.7s, its moves unread, and its minigame,
  // swept row by row, reached `NICE!`, where the move's 20 other throws all reached `EXCELLENT!`.
  if (judged?.kind === 'refused') {
    battle.sent = judged.from;
    battle.stages = { ...battle.stages, own: judged.stages };
    battle.seen = { ...battle.seen, moves: new Map([...judged.moves, ...battle.seen.moves]) };
  } else if (judged?.kind === 'took') {
    battle.undefer('ours switched out');
  } else if (judged?.kind === 'early') {
    battle.readAt = Math.min(battle.readAt, judged.due - READ_MS);
  }

  const prior = battle.seen.opponent;
  const before = prior ?? battle.departed;

  // The HUD goes on naming one of ours after it faints, through the switch prompt and the frames between the prompt's
  // that read as the fight. Our side of a read begun then naming one fainted is of that HUD, and is dropped and read
  // again at once, as `forgetOwn` has it: merged, Palkia's name stood for Xerneas for as long as it fought, `Xemeas`
  // matching no species to replace it, and Xerneas's labels were matched among Palkia's moves, none of them read. Left
  // to `READ_MS`, the one sent in would go unnamed until it was up.
  const fallen =
    at - battle.faintAt < STALE_MS &&
    read.own !== null &&
    [...battle.fainted].some((i) => party[i]?.species === read.own);

  // So is our side of a read too soon to judge a switch of ours by, which may be of the one tapped away from: merged,
  // its labels would name its lit button, which would be thrown rather than banked.
  battle.seen = merge(
    battle.seen,
    fallen || judged?.kind === 'early' ? { ...read, own: null, ownCp: null, ownTypes: null, moves: new Map() } : read,
    battle.cps,
  );

  if (fallen) {
    battle.readAt = -Infinity;
  }

  if (battle.seen.opponent !== null && battle.seen.opponent !== before) {
    // Types and HP kept from while another species was named are that one's, which a switch the bar did not catch
    // leaves standing. The types read alongside the new name are its, and its HP is unread until its own bar is drawn.
    if (prior !== null) {
      battle.seen = { ...battle.seen, opponentTypes: read.opponentTypes };
      battle.steady.forget('opponent');
    }

    if (before !== null) {
      // By the count on the frame read: a Poké Ball gone grey while the read was under way is a faint of the one it
      // names, not of the one before.
      const gone = left !== null && battle.leftAtName !== null && left < battle.leftAtName;

      log(
        gone ? `${before} fainted; sent in ${battle.seen.opponent}` : `switched to ${battle.seen.opponent}`,
        'opponent',
      );
      battle.stages = { ...battle.stages, their: NO_STAGES };
      battle.anchored = false;
      battle.bench.newcomer(at, !gone);

      // Named straight over the one before, it had been in since some time after the last read. One whose fuller bar
      // cleared the name, or sent in after a faint, was nobody until now, and `fought` gives it that time itself.
      if (!gone && prior !== null && battle.seen.opponent !== null) {
        battle.energy.cameIn(battle.seen.opponent, READ_MS);
      }
    }

    battle.leftAtName = left;
    battle.departed = null;
  }
}

/**
 * Whether a read of the battle's names is due but waits for the HUD to have faded in, by `FADED_MS`: only with both
 * sides and our moves read before, which stand meanwhile. A newcomer's name is not put off, its hits going uncounted
 * without one: of 171 come back to with the HUD in the same runs, 45 had landed one within 0.5s.
 */
export function fadingIn({ hudAt, readAt, seen, theirNamedGone }: Battle, clock: Clock): boolean {
  const known = seen.own !== null && seen.opponent !== null && !theirNamedGone && seen.moves.size > 0;

  return known && hudAt !== undefined && clock.now() - hudAt < FADED_MS && clock.now() - readAt >= READ_MS;
}

/**
 * Begins a read of the battle's names, CPs and move labels where one is due and waits for nothing, by `fadingIn`, with
 * each side's types off its icons by `badges`, the colour each type's icon is told by. One read at a time, but for one
 * dropped as of the Pokémon before, which is left to finish unmerged as the next begins. Through our minigame too, its
 * HUD up: an opponent switched in to take our charged move can faint to it before the fight is back, and unnamed would
 * be told as sent in after the one it stood in for (#3818).
 */
export function beginRead(
  battle: Battle,
  frame: Image,
  frameKind: FrameKind,
  data: GameData,
  badges: Readonly<Record<string, Colour>>,
  clock: Clock,
): void {
  if (
    battle.sighting?.from === battle.seen ||
    !hudUp(frameKind) ||
    clock.now() - battle.readAt < (battle.theirNamedGone ? GONE_MS : READ_MS) ||
    fadingIn(battle, clock)
  ) {
    return;
  }

  const at = clock.now();
  const fadedAt = (battle.hudAt ?? at) + FADED_MS;

  // After one that could not wait for the HUD to have faded in, the next begins as soon as it has.
  battle.readAt = at < fadedAt ? fadedAt - READ_MS : at;
  battle.sighting = { at, left: battle.left.opponent, from: battle.seen };

  // Only a species the HUD has named narrows the labels: the party's guess at a nicknamed one is what the labels
  // correct, through `activeOf`, and narrowed to it they could never show it wrong.
  const shown = readTypes(frame, badges);

  settle(
    battle.sighting,
    readBattle(frame, data, undefined, battle.seen.own).then((read) => ({
      ...read,
      ownTypes: shown.own,
      opponentTypes: shown.opponent,
    })),
  );
}
