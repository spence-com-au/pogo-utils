/**
 * A trial for [#3255](https://github.com/spence-com-au/pogo-utils/issues/3255), run by `--retap-trial` and to be
 * removed once it has told: whether a throw whose first tap came to nothing goes any sooner for a second at half a
 * second than for one at `Player`'s usual second. Each throw is told as it goes, with what it is to be compared by.
 */

import { type GameData } from '../../core/game-master.mts';
import { type FrameKind } from './recognise.mts';
import { type Reporter } from './reporter.mts';

/** How long after the first tap the sooner second one comes, in milliseconds: a turn, as in #3255's first trial. */
export const SOONER_MS = 500;

/** What a frame shows of our charged moves. */
export interface Shown {
  frameKind: FrameKind;

  /** The buttons lit, by their x. */
  lit: readonly number[];

  /** Whether a throw is tapped and not yet seen to play, and whether it was found to be playing on this frame. */
  pending: boolean;
  playing: boolean;

  /** Our fast move, where it is known, which lit any button newly lit. */
  fast?: string | undefined;
}

/** When a button lit, how long into the fight, which began or came back then, and our fast move that lit it. */
interface Light {
  at: number;
  fought: number;
  fast: string | undefined;
}

/** A throw tapped: its taps, the button having gone dark since, and which second tap it was given once it came due. */
interface Throw {
  x: number;
  move: string | undefined;
  light: Light;
  taps: number[];
  dark?: number | undefined;
  sooner?: boolean;
  overtaken: boolean;
}

export class RetapTrial {
  readonly #data: GameData;
  readonly #log: Reporter['event'];
  readonly #lit = new Map<number, Light>();

  /** Since when the fight's own frames have run unbroken. */
  #fighting: number | undefined;

  #throw: Throw | undefined;

  /** Which second tap the last throw to need one was given. */
  #sooner = false;

  constructor(data: GameData, log: Reporter['event']) {
    this.#data = data;
    this.#log = log;
  }

  /**
   * Takes in a frame seen at `now`, telling the throw tapped if it has gone or been lost. Answers how long after its
   * last tap a throw still lit is to be tapped again, or undefined for `Player`'s usual second.
   *
   * The two are taken in turn by the throws that come to need a second tap, as each does, so that a run of throws gone
   * on their first tap leaves neither short. The sooner one is a tap more rather than the usual one moved: the next
   * comes when the usual one would have, so no throw given it is tapped later than it would have been.
   */
  see(now: number, { frameKind, lit, pending, playing, fast }: Shown): number | undefined {
    this.#fighting = frameKind === 'battle' || frameKind === 'charged' ? (this.#fighting ?? now) : undefined;

    for (const x of this.#lit.keys()) {
      if (!lit.includes(x)) {
        this.#lit.delete(x);
      }
    }

    for (const x of lit) {
      if (!this.#lit.has(x)) {
        this.#lit.set(x, { at: now, fought: now - (this.#fighting ?? now), fast });
      }
    }

    const thrown = this.#throw;

    if (!thrown) {
      return undefined;
    }

    thrown.dark = lit.includes(thrown.x) ? undefined : (thrown.dark ?? now);

    if (playing || !pending) {
      this.#tell(thrown, playing ? `gone at ${seconds((thrown.dark ?? now) - thrown.light.at)}` : 'not thrown');
      this.#throw = undefined;

      return undefined;
    }

    const [first = now] = thrown.taps;

    if (thrown.sooner === undefined && !thrown.overtaken && thrown.dark === undefined && now - first >= SOONER_MS) {
      this.#sooner = !this.#sooner;
      thrown.sooner = this.#sooner;
    }

    return thrown.sooner && !thrown.overtaken && thrown.taps.length <= 2 ? SOONER_MS : undefined;
  }

  /** Takes in a tap of the button at `x`, `move`'s, at `now`: the throw under way tapped again, or another begun. */
  tapped(now: number, x: number, move: string | undefined): void {
    if (this.#throw?.x === x) {
      this.#throw.taps.push(now);

      return;
    }

    if (this.#throw) {
      this.#tell(this.#throw, 'not thrown');
    }

    const light = this.#lit.get(x) ?? { at: now, fought: now - (this.#fighting ?? now), fast: undefined };
    this.#throw = { x, move, light, taps: [now], overtaken: false };
  }

  /** Takes in the opponent's throw, which one of ours tapped waits behind or is lost to, whatever its taps. */
  overtaken(): void {
    if (this.#throw) {
      this.#throw.overtaken = true;
    }
  }

  #tell({ move, light, taps, sooner, overtaken }: Throw, end: string): void {
    const given = sooner === undefined ? 'no second tap due' : `second tap at ${sooner ? '0.5s' : '1s'}`;
    const turns = this.#data.combat[light.fast ?? '']?.turns;
    const fast = light.fast === undefined ? 'a fast move unread' : `${light.fast} (${turns ?? '?'} turns)`;
    const tapped = taps.map((at) => seconds(at - light.at)).join(', ');

    this.#log(
      `retap trial, ${given}`,
      'own',
      `${move ?? 'a charged move'} lit by ${fast} ${seconds(light.fought)} into the fight, tapped at ${tapped}, ${end}` +
        (overtaken ? ', the opponent throwing first' : ''),
      true,
    );
  }
}

/** `ms` as seconds to the hundredth, the two trialled being told apart by about a quarter of one. */
const seconds = (ms: number) => `${(ms / 1000).toFixed(2)}s`;
