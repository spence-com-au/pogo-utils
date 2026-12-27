/**
 * The Battle tab's run, held for the document rather than by the tab: a run goes on in its Worker whichever tab is
 * open, holding the phone, so leaving the Battle tab and coming back finds it still running, its Stop button with it,
 * and what it has told so far. One run at a time, a phone being lent to one Worker at a time.
 */

import { DEMO_SERIAL } from '../demo-serial.js';
import { said } from '../errors.js';
import { fetchPages } from '../page-chunks.js';
import { type PhoneStore } from '../phone-store.js';
import { Store, useStore } from '../store.js';
import { ending, type Reporter, type Status } from '../tools/battle/reporter.mts';
import { type Mode } from '../tools/battle/menus.mts';
import { lend, type Run } from './client.js';
import { loadBattle } from './load.js';

/** Something the run did once, by one side or by the run itself, as `Reporter.event` tells it. */
export interface Told {
  line: string;
  side?: 'own' | 'opponent' | undefined;
  why?: string | undefined;
}

export type Phase =
  | { kind: 'idle' }
  | { kind: 'connecting'; message: string; stopping: boolean }
  | { kind: 'running'; run: Run; stopping: boolean }

  // How it ended, in lines: how the battles went, `Stopped.`, or why it failed where `failed`. With the run, where one
  // began, for the phone's last frame: without one there is neither phone nor battle to show.
  | { kind: 'over'; lines: string[]; failed: boolean; run?: Run };

/** How a run called off before it began ends, with no `run`, as there is no phone or battle to show. */
const CALLED_OFF: Phase = { kind: 'over', lines: ['Stopped.'], failed: false };

const STARTING = 'Starting the battle and waiting for the phone’s screen…';

/** While the OCR engine loads: about 1.5 MB of code, compressed, and its 4.1 MB model, which the browser then keeps. */
const LOADING = 'Loading what reads the phone’s screen, about 6 MB the first time…';

/** Events kept, the oldest let go: far more than the tab shows, as `live` keeps more than a terminal is tall. */
const KEPT = 1_000;

/** Has the browser ask before a reload or a closed tab, which would end the run and leave the phone mid-battle. */
const ask = (event: Event) => event.preventDefault();

export class Session extends Store {
  phase: Phase = { kind: 'idle' };

  /**
   * What the latest run was started with, which the form shows while it goes on: the phone it was started on is lent
   * to it meanwhile, so the phone held now says nothing of it.
   */
  playing: { mode: Mode; count: number } | undefined;

  /** How the run stands as last told, and what it did, oldest first, kept once it is over until the next starts. */
  status: Status | undefined;
  told: Told[] = [];

  /** Calls off the start under way. */
  #calledOff = new AbortController();

  /** Whether the latest run is on the demo phone, where a run cut short leaves nothing mid-battle. */
  #demo = false;

  readonly #report: Reporter = {
    event: (line, side, why) => {
      this.told.push({ line, side, why });
      this.told.splice(0, this.told.length - KEPT);
      this.emit();
    },
    status: (status) => {
      this.status = status;
      this.emit();
    },
  };

  /**
   * Plays `count` battles of `mode` on the phone `store` holds, its game data loaded first so that a failure to load
   * any leaves the phone untouched. Another phone held by then is left untouched too, as is the same one connected
   * again. `stop` calls it off at any point before it has begun.
   */
  async start(store: PhoneStore, { mode, count }: { mode: Mode; count: number }): Promise<void> {
    if (this.phase.kind === 'connecting' || this.phase.kind === 'running') {
      return;
    }

    const { phone } = store;

    this.playing = { mode, count };
    this.#demo = phone?.serial === DEMO_SERIAL;
    this.status = undefined;
    this.told = [];
    this.#calledOff = new AbortController();
    this.#set({ kind: 'connecting', message: 'Loading the game data…', stopping: false });

    // The reader can go round the site while a run goes on, which a reload for a page not opened before would end.
    if (!this.#demo) {
      void fetchPages();
    }

    const { signal } = this.#calledOff;

    let loaded: Awaited<ReturnType<typeof loadBattle>>;

    try {
      const league = mode.mode === 'gbl' ? mode.league : null;
      loaded = await loadBattle(league, (line) => this.#report.event(line));
      signal.throwIfAborted();
    } catch (error) {
      if (signal.aborted) {
        this.#set(CALLED_OFF);
        return;
      }

      // The reason is the browser's own words, and names a file of the site's.
      console.error(said(error));
      this.#neverBegan('Could not start the battle. Check your connection and press Start again.');
      return;
    }

    // Asked with nothing awaited between this and `lend`, which takes whichever phone is held.
    if (store.phone !== phone) {
      this.#neverBegan(
        `${phone?.name ?? 'The phone'} was disconnected before the battle began.` +
          (store.phone ? ' Press Start again to play on the phone connected now.' : ''),
      );
      return;
    }

    const { data, icons, typeIcons, meta, pvpoke } = loaded;
    let run: Run;
    let loading = false;

    this.#set({ kind: 'connecting', message: STARTING, stopping: false });

    try {
      run = await lend(
        store,
        { battle: { mode, data, icons, typeIcons, meta, count }, base: location.href, pvpoke },
        this.#report,
        undefined,
        undefined,
        signal,
        (ready) => {
          loading = !ready;

          if (!signal.aborted) {
            this.#set({ kind: 'connecting', message: ready ? STARTING : LOADING, stopping: false });
          }
        },
      );
    } catch (error) {
      if (error === signal.reason) {
        this.#set(CALLED_OFF);
        return;
      }

      // What fails while the OCR engine loads says by itself what to check, the connection or the phone's cable.
      if (loading) {
        this.#neverBegan(said(error));
        return;
      }

      // The reason is told as well, since it says which of the two to check: that the phone is unplugged, say.
      this.#neverBegan(
        'Could not start the battle. Check the phone and your connection, then press Start again.',
        said(error),
      );
      return;
    }

    // Already stopping where it began just as it was called off.
    this.#set({ kind: 'running', run, stopping: signal.aborted });

    try {
      const tally = await run.ended;
      this.#set({ kind: 'over', lines: tally ? ending(tally, count) : ['Stopped.'], failed: false, run });
    } catch (error) {
      this.#set({ kind: 'over', lines: [said(error)], failed: true, run });
    }
  }

  stop(): void {
    if (this.phase.kind === 'connecting' && !this.phase.stopping) {
      this.#set({ kind: 'connecting', message: 'Stopping…', stopping: true });
      this.#calledOff.abort();
    } else if (this.phase.kind === 'running' && !this.phase.stopping) {
      this.phase.run.stop();
      this.#set({ ...this.phase, stopping: true });
    }
  }

  #neverBegan(...lines: string[]) {
    this.#set({ kind: 'over', lines, failed: true });
  }

  #set(phase: Phase) {
    // Taken off once the run is over, since a page listening for this can be kept out of the back/forward cache.
    if (phase.kind === 'running' && !this.#demo) {
      addEventListener('beforeunload', ask);
    } else {
      removeEventListener('beforeunload', ask);
    }

    this.phase = phase;
    this.emit();
  }
}

/** The document's run, which outlives any one visit to the tab. */
export const session = new Session();

/**
 * The run, with the calling component redrawn as it changes: once a frame at most, a status coming with each of the
 * phone's 30 frames a second, and not at all while the page is hidden, where no frame is drawn.
 */
export function useSession(): Session {
  return useStore(session, { perFrame: true });
}
