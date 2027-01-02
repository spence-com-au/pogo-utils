/**
 * Team Leader or GO Battle League battles one after another: `Player` through each battle, read off the stream frame by
 * frame, and `readMenu` between them, read off full screenshots, from the result round to the next USE THIS PARTY.
 *
 * Driven through the `Phone` in `phone.mts` rather than `adb`, so a test can stand a scripted phone in for a real one.
 */

import type { GameData } from '../../core/game-master.mts';
import { BOTTOM, place } from '../../core/layout.mts';
import type { Colour, Image } from '../../core/png.mts';
import type { Icon } from '../../core/silhouettes.mts';
import type { Mode, Outcome } from './menus.mts';
import type { PartyMemory } from './party-memory.mts';
import { SWITCH_CARDS, type Action } from './play.mts';
import { bubbleSwipes, typeColour } from './minigame.mts';
import { readHealth } from './health.mts';
import {
  banner,
  blank,
  countdown,
  darkened,
  fleeButton,
  opponentShields,
  ownShields,
  pokemonLeft,
  readyButtons,
  recognise,
  type FrameKind,
} from './recognise.mts';
import { iconColour } from './typing.mts';
import type { Meta } from './meta.mts';
import { checkOverlay, named, swipeAround } from './overlay.mts';
import type { Phone } from './phone.mts';
import type { Fight, Reporter } from './reporter.mts';
import { Battle } from './battle.mts';
import { NAMED_MS, type Field } from './bench.mts';
import { MenuReader, ranking } from './menu-reader.mts';
import { countEnergy, countFaints, countHud, countThrows, fewer, hudUp, outOf, readBars } from './hud.mts';
import { beginRead, lookForBanner, lookForReady, mergeRead, READ_MS } from './text-reads.mts';
import { formsOf, thrownBy } from './strategy.mts';
import { choose, type Choice } from './throws.mts';

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

/**
 * How long nothing may be recognised before the run stops, in milliseconds. Twice the 10s first planned, because a
 * recorded battle's end ran 10s from its last frame to the ✓ that can be tapped — `YOU WIN!`, the stardust, a medal's
 * ring — with nothing on screen that is either a battle or a menu.
 */
export const LOST_MS = 20_000;

/**
 * How long the game drawing black holds off `LOST_MS` after a battle, in milliseconds. Between the last move of a
 * battle won against Candela and its result, a Pixel 8 Pro drew black for 18.6s and more twice running (#975), the
 * first time for no more than 51s, from the last frame the run knew to the result showing. A game hung on black still
 * ends the run, `LOST_MS` after this has run out.
 */
export const BLACK_MS = 60_000;

/**
 * How long after the fight's last frame one with none of our charged moves' names drawn is still the fight, in
 * milliseconds. A fast move's flash can wash out the foot of the screen, names and all, as the fight goes on: Lugia's
 * did for up to 0.46s at a time in a kept run. A charged move under way straight from the fight, the opponent's `Attack
 * incoming!` or a faint, is played as the fight for as long, its swipes and the energy counted meanwhile for nothing;
 * one after a prompt or the HUD hidden, as the opponent's move after a shield is, is told at once, and so is one of our
 * own minigame, which our tap begins as its button goes.
 */
const FLASH_MS = 600;

/**
 * How long after the shield prompt's last frame one recognised as nothing is still that prompt, in milliseconds. A tap
 * on the prompt's shield dims it while it is pressed, for 64ms in a recorded GBL battle, and the shield was pink again
 * for 0.2s before the prompt went: taken for two prompts, it had one charged move counted as thrown twice. That was the
 * only gap in 55 recorded prompts, no two of which came within 10s of each other.
 */
const PRESSED_MS = 200;

/**
 * How long after one of the opponent's Poké Balls goes grey no charged move of ours is thrown, nor a switch of ours
 * decided on, in milliseconds: its faint hides our buttons while it picks its next, and a button tapped as it fades out
 * is a throw that never plays. Live, Metagross's went grey on a frame with Outrage still lit, the next 51ms later
 * showing none, and Outrage tapped on it was told as thrown 3.5s into the pick. Through the rest of the pick nothing is
 * lit to throw.
 */
const FADING_MS = 500;

/**
 * How long a battle must be off its field — the minigame, a prompt, a charged move playing — before it is told how long
 * and what showed, in milliseconds, which the battle's line, written only as it changes, leaves unexplained otherwise:
 * live, 10–20s went by without a line. Longer than a banner over the HUD, a second or two, and shorter than a charged
 * move, whose minigame alone waits 2.5s for its first bubbles.
 */
const OFF_MS = 3_000;

/** Frames kept for a run that gets lost, about the last three seconds of it at one frame in ten. */
const KEPT_FRAMES = 10;

/**
 * How long either side of a faint or a shield prompt its frames are handed to `keep`, in milliseconds: long enough for
 * the prompt sliding in and how it was answered, or the HUD before and after the faint.
 */
const AROUND_MS = 1_000;

/** How many battles finished, and of those how many the result said were won and lost; the rest went unread. */
export interface Tally {
  battles: number;
  won: number;
  lost: number;

  /** Why the run ended of itself before the battles asked for were played, if it did. */
  short?: Short;
}

/** Why GO Battle League has no battle to offer: a reward to collect by hand first, or the day's battles all played. */
export type Short = 'reward' | 'used-up';

const copyOf = (image: Image): Image => ({ ...image, data: image.data.slice() });

/** `ms` milliseconds in seconds to a tenth, `11.2s`. */
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/**
 * `read` worked out once for each frame and whatever else it is handed, however many turns of the loop the frame stays
 * the latest. The loop comes round every 20ms, faster than `screenrecord`'s 30 frames a second, and the screen standing
 * still sends none at all, so the same frame was read again and again: a core of the computer's kept busy for nothing.
 * What a read answers is never changed by those it is handed to, so the one answer serves each turn.
 */
function perFrame<Rest extends unknown[], T>(read: (frame: Image, ...rest: Rest) => T) {
  let last: { frame: Image; rest: Rest; answer: T } | undefined;

  return (frame: Image, ...rest: Rest): T => {
    if (last?.frame !== frame || rest.some((arg, i) => arg !== last?.rest[i])) {
      last = { frame, rest, answer: read(frame, ...rest) };
    }

    return last.answer;
  };
}

/**
 * Why a run stopped lost. Where every frame kept shows the game drawn darker under a white status bar, it says so: a
 * screen it does not know sends a reader to the screen, when a restart of the game is what cleared it (#974).
 */
function lostWhy(frames: readonly Image[]): string {
  const shades = frames.map(darkened);
  const shade = shades.at(-1);

  return shade !== undefined && shades.every((each) => each !== undefined)
    ? `nothing recognised for ${LOST_MS / 1000}s: the game is drawn ${Math.round((1 - shade) * 100)}% darker than ` +
        `Android's status bar over it, which its colours are not read through; restart the game, or failing that the phone`
    : `nothing recognised for ${LOST_MS / 1000}s; stopped rather than tap at a screen it does not know`;
}

export class Lost extends Error {
  readonly frames: readonly Image[];

  constructor(frames: readonly Image[]) {
    super(lostWhy(frames));
    this.frames = frames;
  }
}

export interface Options {
  mode: Mode;
  data: GameData;

  /** Every form's silhouette with its species, which the party screen's cards are read against. */
  icons: readonly Icon[];

  /**
   * The game's icon for each type, by type name: the colour the minigame's bubbles of the type are drawn in, as
   * `typeColour` reads it, and the colour the HUD's icons of it are told by, as `iconColour` does. A type left out has
   * its bubbles swiped at in rows, and its icon read as no type.
   */
  typeIcons: Readonly<Record<string, Image>>;

  /**
   * What GO Battle League's players run in the league being played, which narrows the opponent's charged moves to
   * theirs for shielding and for who goes in. Absent, as in Training, every move its species can hold is allowed for.
   */
  meta?: Meta | null;

  /**
   * The meta of a league by the title its card on the league chooser reads, said to `warn` where there is none: loaded
   * in place of `meta` for the card tapped, which `--league` names only the start of. `master` taps Master League: Mega
   * Edition while it is on, which PvPoke ranks apart from the open league. Absent, `meta` is kept whatever is tapped.
   */
  metaOf?: (league: string, warn: (line: string) => void) => Promise<Meta | null>;

  /** What earlier runs read of the party `mode` names, as `partyMemory` loads it. Absent, every card is read. */
  memory?: PartyMemory | undefined;
  count?: number;

  /**
   * Handed each frame from `AROUND_MS` before a faint or a shield prompt to `AROUND_MS` after it, once, with the time
   * on the run's clock it was first seen and what happened: `shield`, `faint-own` or `faint-opponent`.
   */
  keep?: (frame: Image, at: number, event: string) => void;
}

/** The reads of a frame that the steps of the loop share, each worked out once a frame by `perFrame`. */
const readsOf = () => ({
  recognise: perFrame(recognise),
  pokemonLeft: perFrame(pokemonLeft),
  opponentShields: perFrame(opponentShields),
  ownShields: perFrame(ownShields),
  readHealth: perFrame(readHealth),
  readyButtons: perFrame(readyButtons),
  countdown: perFrame(countdown),
  blank: perFrame(blank),
  bubbleSwipes: perFrame(bubbleSwipes),
  fleeButton: perFrame(fleeButton),
  banner: perFrame(banner),
});

export type Reads = ReturnType<typeof readsOf>;

/**
 * For `keep`: the last `AROUND_MS` of frames, each with when it was first seen, so an event can hand over what led up
 * to it, and the event still handing over what follows it, until when. A frame goes once, to the first event it is
 * near, however many it is near.
 */
function keeper(keep: Options['keep'], clock: Clock) {
  const recent: { frame: Image; from: Image; at: number }[] = [];
  const handed = new WeakSet<Image>();
  let keeping: { event: string; until: number } | undefined;

  const hand = (frame: Image, at: number, event: string) => {
    if (keep && !handed.has(frame)) {
      handed.add(frame);
      keep(frame, at, event);
    }
  };

  return {
    /** Takes in the frame of a turn of the loop, handed on to the event still handing over what follows it. */
    see(frame: Image): void {
      if (keep && recent.at(-1)?.from !== frame) {
        const at = clock.now();
        const copy = copyOf(frame);
        recent.push({ frame: copy, from: frame, at });

        while ((recent[0]?.at ?? at) < at - AROUND_MS) {
          recent.shift();
        }

        if (keeping && at <= keeping.until) {
          hand(copy, at, keeping.event);
        }
      }
    },

    /** Hands `event` the frames of the last `AROUND_MS`, and of the next. */
    around(event: string): void {
      for (const { frame, at } of recent) {
        hand(frame, at, event);
      }

      keeping = { event, until: clock.now() + AROUND_MS };
    },
  };
}

/**
 * Keeps the stretch the battle is off its field for, part by part — the minigame, a prompt, a charged move playing —
 * and once the field is back, tells how long and what showed where it ran `OFF_MS`.
 */
function tellOff(battle: Battle, frameKind: FrameKind, clock: Clock, log: Reporter['event']): void {
  const now = clock.now();

  // A button lit is the fight, whatever `Player` waits on: the minigame draws none, and a throw tapped and still lit is
  // waiting on a fast move or was dropped. Live, a dropped Overheat's lit button was told as its minigame. A charged
  // move under way is told as the HUD hidden is, a move often hiding it for part of its playing.
  const part = (
    {
      battle: battle.player.minigame ? 'minigame' : undefined,
      charged: undefined,
      playing: battle.player.minigame ? 'minigame' : 'other',
      shield: 'shield',
      switch: 'switch',
      other: 'other',
    } as const
  )[frameKind];
  const [start] = battle.off;

  if (!part) {
    if (start && now - start.from >= OFF_MS) {
      // Each part's own time only where there is more than the one, whose time is the stretch's.
      const parts = battle.off.map(({ what, from }, i) =>
        battle.off.length > 1 ? `${what} (${seconds((battle.off[i + 1]?.from ?? now) - from)})` : what,
      );

      log(`off the battle for ${seconds(now - start.from)}`, undefined, parts.join(', then '), true);
    }

    battle.off = [];
  } else if (part !== battle.off.at(-1)?.part) {
    // What the screen shows besides the battle and its prompts says nothing of itself, so is named by what came before
    // it: with nothing before it, the HUD up is a throw on its way or a faint, and the HUD hidden with no shield of
    // ours left most likely the opponent's charged move, which puts up no prompt once there is no shield to answer it
    // with.
    const before = battle.off.at(-1)?.part;
    const what = {
      minigame: `the minigame for our ${(battle.pending ? battle.pending.move : battle.thrown) ?? 'charged move'}`,
      shield: 'the shield prompt',
      switch: 'the switch prompt',
      other:
        before === 'switch'
          ? 'the next of ours coming in'
          : before
            ? 'the charged move playing'
            : frameKind === 'playing'
              ? 'our charged moves hidden'
              : battle.ourShields === 0
                ? `likely ${battle.theirName}'s charged move, none of our shields left to prompt for`
                : 'neither the battle nor a prompt',
    }[part];

    battle.off.push({ part, what, from: now });
  }
}

/**
 * Decides on its first frame how the switch prompt is answered: who fainted, who goes in and which of its cards that
 * is, the cards being the slots not fainted bar the one out, in party order.
 */
function answerSwitch(battle: Battle, field: Field, frame: Image): void {
  battle.promptedAt = battle.left.own ?? battle.promptedAt;
  const gone = battle.caught?.slot ?? field.slot;
  const out = new Set([...battle.fainted, ...(gone === undefined ? [] : [gone])]);
  const chosen = battle.bench.next(field, out, battle.keptFor);
  const next = chosen?.slot;
  const measured =
    next === undefined ? undefined : SWITCH_CARDS[[...field.party.keys()].filter((i) => !out.has(i)).indexOf(next)];
  const box = measured && place(measured, BOTTOM, frame);

  battle.prompt = {
    fainted: gone,
    next,
    why: chosen?.why,
    card: box,
    answered: false,
    told: battle.caught?.told ?? false,
  };
  battle.caught = undefined;
}

/**
 * Taps where `action` says, telling what was tapped, and keeps what the tap does to the battle: a charged move pending
 * until it plays, a shield taken, a switch of ours to the bench under way or the switch prompt answered.
 */
async function tap(
  battle: Battle,
  action: Extract<Action, { kind: 'tap' }>,
  field: Field,
  { best, throwing, worn, shielding }: Choice,
  data: GameData,
  bubbleColours: Readonly<Record<string, Colour>>,
  phone: Phone,
  clock: Clock,
  log: Reporter['event'],
): Promise<void> {
  const { party } = field;

  // A charged move tapped again before its throw has played is that throw retried, told and counted once; another
  // tapped instead is a throw of its own.
  if (action.what === 'charged' && battle.pending?.x === action.at[0]) {
    log(`tap ${battle.pending.move ?? 'a charged move'} again`, 'own', 'its button still lit', true);
  } else if (action.what === 'charged') {
    const move = field.moves.get(action.at[0]);

    battle.drop(`${move ?? 'another'} tapped instead`);
    battle.sparing = undefined;
    battle.mirrored = undefined;
    battle.pending = {
      move,
      x: action.at[0],
      why: action.at[0] === best ? throwing?.why : undefined,
      worn: action.at[0] === best ? worn : undefined,
      ready: false,
    };
  } else if (action.what === 'shield') {
    // Told once, a retap a second later being the same answer to the same prompt.
    if (!battle.offered?.taken) {
      log('took shield', 'own', shielding.why);
    }

    battle.offered = { why: shielding.why, taken: true };
  } else if (action.what === 'bench' && battle.bench.chosen) {
    // Taken to have gone in until the HUD says otherwise, the newcomer read afresh as after a faint.
    const to = battle.bench.chosen.slot;

    battle.drop(`switched to ${party[to]?.species ?? '?'} first`);
    battle.bench.tapped(field, battle.seen.moves);
    battle.sent = to;
    battle.forgetOwn();
    battle.readAt = clock.now() - READ_MS + NAMED_MS;
  } else {
    log(`tap ${action.what}`, 'own', undefined, true);
  }

  await phone.tap(action.at);

  if (action.what === 'charged') {
    const move = field.moves.get(action.at[0]) ?? '';
    const [thrown, ...others] = thrownBy(data, move, formsOf(data, field.facing.own));

    // Known only where the move can be of one type: a Genesect's Techno Blast is of any of five.
    battle.bubbleColour = thrown && others.length === 0 ? bubbleColours[thrown.type] : undefined;
  }

  // Once a prompt: a retap, a second later, is the same answer to it.
  if (action.what === 'switch' && battle.prompt && !battle.prompt.answered) {
    battle.prompt.answered = true;

    if (battle.prompt.fainted !== undefined) {
      battle.fainted.add(battle.prompt.fainted);
      battle.faintAt = clock.now();
    }

    if (battle.prompt.next !== undefined) {
      battle.sent = battle.prompt.next;
      battle.bench.sentIn(battle.prompt.next);
      const gone =
        battle.prompt.fainted === undefined || battle.prompt.told
          ? ''
          : `${party[battle.prompt.fainted]?.species ?? '?'} fainted; `;

      log(`${gone}sending in ${party[battle.prompt.next]?.species ?? '?'}`, 'own', battle.prompt.why);
    }
  }
}

/**
 * Plays `count` battles, or until stopped, starting from the map or anywhere between the result of one battle and the
 * start of the next. Answers how many battles finished, how many were won and lost and, where GO Battle League had
 * none to offer before `count` were, why. Throws `Lost` with the last few frames when nothing has been recognised for
 * `LOST_MS`.
 */
export async function run(
  phone: Phone,
  { mode, data, icons, typeIcons, meta, metaOf, memory, count = Infinity, keep }: Options,
  clock: Clock,
  report: Reporter = { event: () => {}, status: () => {} },
): Promise<Tally> {
  const log: Reporter['event'] = (...told) => report.event(...told);

  if (meta) {
    log(ranking(meta));
  }

  const coloursBy = (colour: (icon: Image) => Colour) =>
    Object.fromEntries(Object.entries(typeIcons).map(([type, icon]) => [type, colour(icon)]));
  const bubbleColours = coloursBy(typeColour);
  const badges = coloursBy(iconColour);
  const reads = readsOf();
  let battles = 0;
  const outcomes: Record<Outcome, number> = { won: 0, lost: 0 };
  let battling = false;
  let known = clock.now();

  // When the game began drawing black after a battle, while it still is.
  let blackSince: number | undefined;

  // PGSharp's overlay as the phone's views show it, waited for before the run taps anything and checked against the
  // first frame. It is looked for again as each battle ends, its star being as readily opened or dragged between
  // battles as before them. What was found, clear of what is read, is what the battle's swipes go around.
  const views = await phone.views();
  let first = phone.frame();

  while (!first) {
    await clock.sleep(20);
    first = phone.frame();
  }

  let panels = checkOverlay(views, first);
  log(`PGSharp's overlay: ${named(panels)}, clear of what is read`, undefined, undefined, true);
  let frames = 0;

  // A frame off the stream is good only until the next comes, its memory then decoded into again, so a frame kept past
  // its turn of the loop is a copy, told apart from the turn's own frame by the one it was copied from.
  const kept: Image[] = [];
  let keptFrom: Image | undefined;
  const keeping = keeper(keep, clock);

  // The menus between battles, which tell of progress through them as the battle's frames do.
  const menus = new MenuReader(phone, clock, { mode, data, icons, meta, metaOf, memory }, log, {
    progress: () => {
      known = clock.now();
    },
    lost: () => clock.now() - known > LOST_MS,
  });

  // The battle under way, or the last one played: made afresh on each battle's first frame, and before any for the
  // frames' size, which every frame of a run shares.
  let battle = new Battle(first, data, menus.meta, menus.party, log);

  // The frame kind of the frame before, which the shield prompt's showing is told from: the opponent's charged move.
  let last: FrameKind = 'other';

  // When `recognise` last read the fight, which a frame with none of our buttons' names drawn within `FLASH_MS` of is
  // taken to go on, unless anything else came between.
  let foughtAt = -Infinity;

  // When it last read the shield prompt, still up on a frame of nothing within `PRESSED_MS` of it.
  let shieldAt = -Infinity;

  // What the screen was last recognised as, and the battle as last read, for `report.status`.
  let screen = 'other';
  let fight: Fight | undefined;
  const status = () =>
    report.status({
      battles,
      ...outcomes,
      count,
      screen,
      lostIn: LOST_MS - (clock.now() - known),
      lostAfter: LOST_MS,
      fight,
    });

  while (battles < count) {
    const frame = phone.frame();

    if (!frame) {
      await clock.sleep(20);
      continue;
    }

    // As the menus last read them, which only the menus change.
    const { party, cap } = menus;

    if (frames++ % 10 === 0 && keptFrom !== frame) {
      keptFrom = frame;
      kept.push(copyOf(frame));
      kept.splice(0, kept.length - KEPT_FRAMES);
    }

    keeping.see(frame);

    // A switch prompt follows a faint of ours, which the Poké Balls show by its first frame: one more of them grey than
    // when the last prompt showed. Anything else matching it is another dark screen, taken as `other` so nothing is
    // tapped: a charged move's burst over a night field matched with all three red, and answering it had Mewtwo fainted
    // while it fought on for 26s. A frame whose balls go unread is judged by the count last read, which shows a faint
    // by then; with none read this battle, nothing has shown one.
    const recognised = reads.recognise(frame);
    const remaining = battling ? fewer(battle.left.own, reads.pokemonLeft(frame).own) : null;
    const owed = battle.prompt !== undefined || (remaining !== null && remaining < battle.promptedAt);

    if (recognised === 'battle' || recognised === 'charged') {
      foughtAt = clock.now();
    } else if (recognised !== 'playing') {
      foughtAt = -Infinity;
    }

    const flash = recognised === 'playing' && clock.now() - foughtAt < FLASH_MS && !battle.player.minigame;

    if (recognised === 'shield') {
      shieldAt = clock.now();
    }

    const pressed = recognised === 'other' && clock.now() - shieldAt < PRESSED_MS;
    const unowed = recognised === 'switch' && !owed;

    // The HUD begins no battle until our Poké Balls are read on it, the countdown to one drawing them before it can be
    // fought. A phone's notification over a menu passes for the HUD's panels: one sliding down over GO Battle League's
    // Battle tab read as `playing` for 8 frames in a row (#3250), and one at rest over its reward tiers as `battle`,
    // a line of theirs passing for a move's name (#3564), each counted as a battle played. One slid down every menu
    // among the fixtures a row at a time read as the HUD on 2,340 of 5,976 pictures, and our balls on none.
    const unbegun = !battling && hudUp(recognised) && reads.pokemonLeft(frame).own === null;
    const frameKind = unowed || unbegun ? 'other' : flash ? 'battle' : pressed ? 'shield' : recognised;

    // A battle begins afresh on its first frame, before anything that frame shows is counted to it.
    if (frameKind !== 'other' && !battling) {
      log(`battle ${battles + 1} started`);
      battle = new Battle(frame, data, menus.meta, party, log);
    }

    if (frameKind === 'shield' && last !== 'shield') {
      log(`${battle.theirName} threw a charged move`, 'opponent');
      keeping.around('shield');
    }

    // The switch prompt is our faint as surely as a Poké Ball gone, and may show where the HUD's are not read.
    if (frameKind === 'switch' && last !== 'switch') {
      keeping.around('faint-own');
    }

    last = frameKind;
    battle.unlit = frameKind === 'battle' || frameKind === 'playing' ? (battle.unlit ?? clock.now()) : undefined;
    battle.hudAt = hudUp(frameKind) ? (battle.hudAt ?? clock.now()) : undefined;

    if (battling) {
      tellOff(battle, frameKind, clock, log);
    }

    // With none of our shields left, the opponent's throw puts up no prompt, only its countdown: counted once it has
    // shown for as many frames as a prompt must since the fight last showed, in a row or not, and once only until the
    // fight shows again, so that a wing across the countdown for a frame or two splits no throw in two. Asked only of
    // what was recognised as `other`, not of a switch prompt taken for `other` above, which carries one of its own.
    const countingDown = battling && recognised === 'other' && battle.ourShields === 0 && reads.countdown(frame);

    countThrows(battle, frameKind, countingDown, clock, log);

    // The countdown hides the HUD, so it and the animation after it read as `other`: it is the battle going on, however
    // many throws in a row, and each of its frames holds off `LOST_MS` as the fight's do.
    if (countingDown) {
      known = clock.now();
    }

    // Black, with nothing on it to tap, between a battle's end and its result, which no menu has yet ended: the battle
    // going on as the countdown is, and held to `BLACK_MS` in a row, a screen that never comes back being lost.
    const black = battling && recognised === 'other' && reads.blank(frame);
    blackSince = black ? (blackSince ?? clock.now()) : undefined;

    if (blackSince !== undefined && clock.now() - blackSince < BLACK_MS) {
      known = clock.now();
    }

    if (battle.offered && frameKind !== 'shield') {
      if (!battle.offered.taken) {
        log('kept shield', 'own', battle.offered.why);
      }

      battle.offered = undefined;
    }

    lookForBanner(battle, frame, frameKind, countingDown, data, clock, log);
    lookForReady(battle, frame, frameKind, clock, log);

    if (frameKind !== 'other') {
      countHud(battle, frame, frameKind, reads, clock, log, keeping.around);
      mergeRead(battle, party, clock, log);

      // A throw of the one before's still to play never will, and a switch of ours under way is overtaken by the faint.
      if (frameKind === 'switch') {
        battle.drop(`${battle.seen.own ?? 'ours'} fainted first`);
        battle.undefer('ours fainted');
        battle.forgetOwn();
        battle.faintAt = clock.now();
        battle.switchAt = battle.faintAt;
        battle.sent = battle.bench.fainted(clock.now()) ?? battle.sent;
      }

      const bars = readBars(battle, frame, frameKind, reads);
      beginRead(battle, frame, frameKind, data, badges, clock);
      countFaints(battle, data, party, frameKind, clock, log);

      const out = outOf(battle, data, party, cap);
      battle.matchup = out.facing;

      if (out.slot !== undefined && battle.steady.health.own !== null && !battle.bench.switching) {
        battle.ourHp.set(out.slot, battle.steady.health.own);
      }

      const ready = frameKind === 'charged' ? reads.readyButtons(frame) : [];
      const fighting = countEnergy(battle, frameKind, bars, out, frame, ready, clock);
      const choice = choose(
        battle,
        data,
        menus.meta,
        { mode, frameKind, party, out, ready, cap, fighting, frames },
        clock,
        log,
      );
      const { lit, best, throwing, shield, playing, held, naming, lighting, estimate, counted } = choice;
      const health = battle.steady.health;

      fight = {
        own: {
          species: out.us.species,
          cp: battle.seen.ownCp,
          hp: health.own,
          shields: battle.ourShields,
          left: battle.left.own,
        },
        opponent: {
          species: battle.seen.opponent,
          cp: battle.seen.opponentCp,
          hp: health.opponent,
          shields: battle.theirShields,
          left: battle.left.opponent,
        },
        moves: [...out.moves.values()],
        throwing: (best !== undefined && out.moves.get(best)) || undefined,
        bait: throwing?.bait ?? battle.theirShields > 0,
        shield,
        ...(estimate && { energy: { energy: estimate.energy, fast: estimate.fast } }),
        ...(counted && { ourEnergy: { energy: counted.energy, fast: counted.fast } }),
      };
      battling = true;
      known = clock.now();
      screen = frameKind;
      status();
      menus.leave();

      const fading = clock.now() - battle.theirFaintAt < FADING_MS;

      // The battle as this frame shows it, which our switches are decided by. A move is to be thrown now where one is
      // lit to throw and no hold keeps it.
      const field: Field = {
        now: clock.now(),
        party,
        fainted: battle.fainted,
        facing: out.facing,
        hp: health,
        shields: { ours: battle.ourShields, theirs: battle.theirShields },
        stages: battle.stages,
        fighting: fighting && !fading,
        anchored: battle.anchored,
        screen: frame,
        slot: out.slot,
        cap,
        moves: out.moves,
        lit,
        best,
        finish: choice.finish,
        throwing: !held && lit.some((x) => best === undefined || x === best),
        pending: battle.pending !== undefined,
        lastHit: choice.lastHit,
        estimate,
        affordable: choice.affordable,
        seen: battle.theirSeenMoves,
      };

      if (frameKind === 'switch' && !battle.prompt) {
        answerSwitch(battle, field, frame);
      }

      battle.bench.decide(field);

      const flying = battle.bench.flying(clock.now());
      const card = battle.prompt?.card;

      const bubbles =
        (battle.player.minigame || playing) && battle.bubbleColour
          ? reads.bubbleSwipes(frame, battle.bubbleColour)
          : undefined;

      const played = battle.player.next(frameKind, clock.now(), {
        ready: !held && !naming && !flying && !fading ? ready : [],
        best,
        lighting,
        shield,
        minigame: playing,
        ...(card && { card }),
        ...(battle.bench.chosen && !flying && { bench: battle.bench.chosen.at }),
        ...(bubbles && { bubbles }),
        clear: (swipe) => swipeAround(swipe, panels, frame) !== undefined,
        back:
          battle.player.minigame &&
          (reads.fleeButton(frame) || reads.banner(frame) || reads.readHealth(frame).own !== null),
      });

      // With none of ours left to send in, by the Poké Balls or the faints counted, what reads as the switch prompt is
      // not one: after the last faint, a run took the result coming in for one and tapped it.
      const nobody =
        frameKind === 'switch' && (battle.left.own === 0 || (party.length > 0 && battle.prompt?.next === undefined));
      const action = nobody ? ({ kind: 'wait' } as const) : played;

      // A swipe is begun clear of PGSharp's overlay, which would take one begun on it for its own, and is not made at
      // all where both its ends are covered: a bubble or a fast move missed rather than the star dragged.
      const begun = action.kind === 'swipe' ? swipeAround([action.from, action.to], panels, frame) : undefined;

      if (action.kind === 'swipe' && begun) {
        await phone.swipe(...begun, action.ms);
      } else if (action.kind === 'tap') {
        await tap(battle, action, field, choice, data, bubbleColours, phone, clock, log);
      } else {
        await clock.sleep(20);
      }

      continue;
    }

    if (battling && !battle.player.minigame) {
      battle.steady.glimpse(frame, reads.readHealth(frame));
    }

    battle.player.next(frameKind, clock.now());
    battle.energy.pause();
    battle.energy.stood();
    battle.hits.pause();
    battle.ourEnergy.hidden(clock.now());

    const done = menus.poll(battling, battles);
    screen = menus.screen;

    if (done) {
      // Counted before the screen is acted on: a set's last battle can end on the card with no battle left, where the
      // run stops. A result left over from before the run, from a battle it never played, is tapped past but not
      // counted.
      if (done.ended && done.menu.screen !== 'unknown') {
        battles++;
        battling = false;
        battle.undefer('the battle ended');

        if (done.outcome) {
          outcomes[done.outcome]++;
        }

        const unread = done.menu.screen === 'result' ? 'its result unread' : 'with no result';
        log(`battle ${battles} ${done.outcome ?? `finished, ${unread}`}`);

        // Told at once, as the last battle wanted ends the loop with no later turn to tell it.
        status();

        // The last battle wanted ending with no result leaves the screen it ended on alone: BATTLE on GO Battle
        // League's card would start another. Its result's ✓ is tapped as ever.
        if (battles >= count && done.menu.screen !== 'result') {
          return { battles, ...outcomes };
        }

        // Looked for again before anything on the screen after the battle is tapped, a card or BATTLE: each would land
        // on whatever of PGSharp's lies over it, and looked for beside the loop, the next battle could start first. Not
        // after the last battle wanted, which leaves only its ✓ to tap and nothing to read.
        if (battles < count) {
          panels = checkOverlay(await phone.views(), done.screenshot);
        }
      }

      const acted = await menus.act(done);

      if (acted === 'lost') {
        throw new Lost(kept);
      }

      if (acted === 'acted') {
        continue;
      }

      if (acted) {
        return { battles, ...outcomes, short: acted };
      }
    }

    if (clock.now() - known > LOST_MS) {
      throw new Lost(kept);
    }

    status();
    await clock.sleep(50);
  }

  return { battles, ...outcomes };
}
