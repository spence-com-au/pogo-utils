/**
 * The Battle tab's run as the page renders from it, with `lend` and `loadBattle` stood in for: that a second start
 * while one is under way is ignored, that a failure to load the game data leaves the phone unlent, as does another
 * phone held by then, that what the run tells is kept to the latest `KEPT` and that stopping goes once, before the run
 * has begun as well as after, and how each way a run can end reads. And that for a run on a real phone alone, the
 * browser asks before the page goes and the other pages are fetched ahead.
 */

import { beforeEach, expect, test, vi } from 'vitest';

import { fetchPages } from '../page-chunks.js';
import { DEMO_SERIAL, type PhoneStore } from '../phone-store.js';
import { type Reporter } from '../tools/battle/reporter.mts';
import { type Tally } from '../tools/battle/run.mts';
import { lend, type Run } from './client.js';
import { loadBattle } from './load.js';
import { Session } from './session.js';

vi.mock('./client.js', () => ({ lend: vi.fn() }));
vi.mock('./load.js', () => ({ loadBattle: vi.fn() }));
vi.mock('../page-chunks.js', () => ({ fetchPages: vi.fn() }));

const STORE = {} as PhoneStore;
const PLAY = { mode: { mode: 'gbl', league: 'great' } as const, count: 3 };
const LOADED = { data: {}, icons: [], typeIcons: {}, meta: null, pvpoke: new Map() };

/** A run to be ended by hand, with `stop` counted. */
function aRun() {
  let end!: { resolve: (tally: Tally | undefined) => void; reject: (error: Error) => void };

  const ended = new Promise<Tally | undefined>((resolve, reject) => {
    end = { resolve, reject };
  });

  return { run: { frame: async () => undefined, stop: vi.fn(), ended } satisfies Run, ...end };
}

/** The page as its tab is reloaded or closed. */
let page: EventTarget;

/** Whether the browser would ask before it lets the page go. */
const asks = () => !page.dispatchEvent(new Event('beforeunload', { cancelable: true }));

/** Lets the pending promises settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('location', { href: 'http://localhost:8000/#/battle' });
  page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
  vi.mocked(loadBattle).mockResolvedValue(LOADED as never);
});

test('a start while one is connecting or running is ignored', async () => {
  const { run, resolve } = aRun();
  vi.mocked(lend).mockResolvedValue(run);

  const session = new Session();
  const first = session.start(STORE, PLAY);

  expect(session.phase.kind).toBe('connecting');
  await session.start(STORE, { mode: { mode: 'training', leader: 'spark', league: 'great' }, count: 1 });
  expect(session.playing).toStrictEqual(PLAY);
  expect(loadBattle).toHaveBeenCalledTimes(1);

  await settle();
  expect(session.phase.kind).toBe('running');
  await session.start(STORE, PLAY);
  expect(loadBattle).toHaveBeenCalledTimes(1);

  resolve(undefined);
  await first;
});

// A run that never began ends with no `run` in its phase, so the page draws no phone and no panel.
test('a failure to load the game data leaves the phone unlent, and says what to do with the reason in the console', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(loadBattle).mockRejectedValue(new Error('data/silhouettes.json: Failed to fetch'));

  const session = new Session();
  await session.start(STORE, PLAY);

  expect(lend).not.toHaveBeenCalled();
  expect(logged.mock.calls).toStrictEqual([['data/silhouettes.json: Failed to fetch']]);
  expect(session.phase).toStrictEqual({
    kind: 'over',
    lines: ['Could not start the battle. Check your connection and press Start again.'],
    failed: true,
  });
});

test('a failure to lend the phone ends the run as failed, saying what to do and then the reason', async () => {
  vi.mocked(lend).mockRejectedValue(new Error('no phone is connected'));

  const session = new Session();
  await session.start(STORE, PLAY);

  expect(session.phase).toStrictEqual({
    kind: 'over',
    lines: [
      'Could not start the battle. Check the phone and your connection, then press Start again.',
      'no phone is connected',
    ],
    failed: true,
  });
});

test('the load is for the league of a GO Battle League run and for none of Training', async () => {
  vi.mocked(lend).mockResolvedValue({ ...aRun().run, ended: Promise.resolve(undefined) });

  const session = new Session();
  await session.start(STORE, PLAY);
  await session.start(STORE, { mode: { mode: 'training', leader: 'spark', league: 'great' }, count: 1 });

  expect(vi.mocked(loadBattle).mock.calls.map(([league]) => league)).toStrictEqual(['great', null]);
});

test('what the load warns of is told with what the run does', async () => {
  vi.mocked(lend).mockResolvedValue({ ...aRun().run, ended: Promise.resolve(undefined) });
  vi.mocked(loadBattle).mockImplementation(async (_league, warn) => {
    warn('PvPoke ranks nothing called ulta');

    return LOADED as never;
  });

  const session = new Session();
  await session.start(STORE, PLAY);

  expect(session.told.map(({ line }) => line)).toStrictEqual(['PvPoke ranks nothing called ulta']);
});

test('what the run tells is kept to the latest thousand, and cleared by the next start', async () => {
  const { run, resolve } = aRun();
  vi.mocked(lend).mockImplementation(async (_store, _play, report: Reporter) => {
    for (let at = 0; at < 1_005; at++) {
      report.event(`line ${at}`, 'own', undefined);
    }

    return run;
  });

  const session = new Session();
  const started = session.start(STORE, PLAY);
  await settle();

  expect(session.told).toHaveLength(1_000);
  expect(session.told[0]).toStrictEqual({ line: 'line 5', side: 'own', why: undefined });
  expect(session.told.at(-1)?.line).toBe('line 1004');

  resolve(undefined);
  await started;
  expect(session.told).toHaveLength(1_000);

  vi.mocked(lend).mockResolvedValue({ ...aRun().run, ended: Promise.resolve(undefined) });
  await session.start(STORE, PLAY);
  expect(session.told).toStrictEqual([]);
});

test('stopping goes to the run once, and only while it runs', async () => {
  const { run, resolve } = aRun();
  vi.mocked(lend).mockResolvedValue(run);

  const session = new Session();
  session.stop();
  expect(run.stop).not.toHaveBeenCalled();

  const started = session.start(STORE, PLAY);
  await settle();
  session.stop();
  session.stop();

  expect(run.stop).toHaveBeenCalledTimes(1);
  expect(session.phase).toStrictEqual({ kind: 'running', run, stopping: true });

  resolve(undefined);
  await started;
});

test('a stop while the game data loads never lends the phone, and reads as one while it runs does', async () => {
  let loaded: (value: never) => void = () => undefined;
  vi.mocked(loadBattle).mockReturnValue(new Promise((resolve) => (loaded = resolve)));

  const session = new Session();
  const started = session.start(STORE, PLAY);
  session.stop();
  expect(session.phase).toStrictEqual({ kind: 'connecting', message: 'Stopping…', stopping: true });

  loaded(LOADED as never);
  await started;

  expect(lend).not.toHaveBeenCalled();
  expect(session.phase).toStrictEqual({ kind: 'over', lines: ['Stopped.'], failed: false });

  // And it can be started again.
  vi.mocked(loadBattle).mockResolvedValue(LOADED as never);
  vi.mocked(lend).mockResolvedValue({ ...aRun().run, ended: Promise.resolve(undefined) });
  await session.start(STORE, PLAY);
  expect(lend).toHaveBeenCalledTimes(1);
});

const AGAIN = ' Press Start again to play on the phone connected now.';

test.each([
  ['a real phone in place of the demo one', DEMO_SERIAL, 'pixel', AGAIN],
  ['the demo phone in place of a real one', 'pixel', DEMO_SERIAL, AGAIN],
  ['another real phone', 'pixel', 'fold', AGAIN],
  ['the same phone connected again', 'pixel', 'pixel', AGAIN],
  ['no phone', 'pixel', null, ''],
])(
  'with %s held by the time the game data has loaded, no phone is lent and the page says why',
  async (_, was, now, then) => {
    const phone = (serial: string | null) => (serial === null ? null : { serial, name: `Phone ${serial}` });
    const store = { phone: phone(was) } as PhoneStore;

    vi.mocked(loadBattle).mockImplementation(async () => {
      Object.assign(store, { phone: phone(now) });

      return LOADED as never;
    });

    const session = new Session();
    await session.start(store, PLAY);

    expect(lend).not.toHaveBeenCalled();
    expect(session.phase).toStrictEqual({
      kind: 'over',
      lines: [`Phone ${was} was disconnected before the battle began.${then}`],
      failed: true,
    });

    // The next press is for the phone held as it is made.
    vi.mocked(loadBattle).mockResolvedValue(LOADED as never);
    vi.mocked(lend).mockResolvedValue({ ...aRun().run, ended: Promise.resolve(undefined) });
    await session.start(store, PLAY);
    expect(lend).toHaveBeenCalledTimes(1);
  },
);

test('a load that fails once it was called off reads as stopped, not as failed', async () => {
  let failed: (reason: Error) => void = () => undefined;
  vi.mocked(loadBattle).mockReturnValue(new Promise((_, reject) => (failed = reject)));

  const session = new Session();
  const started = session.start(STORE, PLAY);
  session.stop();
  failed(new Error('Failed to fetch'));
  await started;

  expect(session.phase).toStrictEqual({ kind: 'over', lines: ['Stopped.'], failed: false });
});

/** A lend that waits until it is called off, and then does what `then` does with the reason. */
const lendUntilCalledOff = (then: (reason: unknown) => Promise<Run>) =>
  vi
    .mocked(lend)
    .mockImplementation(
      (_store, _play, _report, _start, _reconnect, signal) =>
        new Promise((resolve) => signal?.addEventListener('abort', () => resolve(then(signal.reason)))),
    );

test('a stop before the phone’s first frame calls the lend off, and tells a phone that could not be taken back', async () => {
  lendUntilCalledOff((reason) => Promise.reject(reason));

  const session = new Session();
  const started = session.start(STORE, PLAY);
  await settle();
  session.stop();
  await started;
  expect(session.phase).toStrictEqual({ kind: 'over', lines: ['Stopped.'], failed: false });

  lendUntilCalledOff(() => Promise.reject(new Error('the phone is unplugged')));

  const again = session.start(STORE, PLAY);
  await settle();
  session.stop();
  await again;
  expect(session.phase).toMatchObject({ failed: true, lines: [expect.any(String), 'the phone is unplugged'] });
});

test('an OCR engine that does not load ends the run as failed, with why alone', async () => {
  vi.mocked(lend).mockImplementation(async (_store, _play, _report, _start, _reconnect, _signal, engine) => {
    engine?.(false);
    throw new Error('could not load what reads the phone’s screen. Check your connection and try again.');
  });

  const session = new Session();
  await session.start(STORE, PLAY);

  expect(session.phase).toStrictEqual({
    kind: 'over',
    lines: ['could not load what reads the phone’s screen. Check your connection and try again.'],
    failed: true,
  });
});

test('while the OCR engine loads the page says so, unless it is stopping', async () => {
  let engine: (ready: boolean) => void = () => undefined;
  vi.mocked(lend).mockImplementation(
    (_store, _play, _report, _start, _reconnect, signal, told = () => undefined) =>
      new Promise((_, reject) => {
        engine = told;
        signal?.addEventListener('abort', () => setTimeout(() => reject(signal.reason)));
      }),
  );

  const session = new Session();
  const started = session.start(STORE, PLAY);
  await settle();
  const waiting = session.phase;

  engine(false);
  expect(session.phase).toStrictEqual({
    kind: 'connecting',
    message: 'Loading what reads the phone’s screen, about 6 MB the first time…',
    stopping: false,
  });

  engine(true);
  expect(session.phase).toStrictEqual(waiting);

  session.stop();
  engine(false);
  expect(session.phase).toStrictEqual({ kind: 'connecting', message: 'Stopping…', stopping: true });
  await started;
});

test('a run that begins just as it is called off is already stopping', async () => {
  const { run, resolve } = aRun();
  lendUntilCalledOff(() => Promise.resolve(run));

  const session = new Session();
  const started = session.start(STORE, PLAY);
  await settle();
  session.stop();
  await settle();
  expect(session.phase).toStrictEqual({ kind: 'running', run, stopping: true });

  resolve(undefined);
  await started;
});

test.each([
  ['is stopped', ({ resolve }: ReturnType<typeof aRun>) => resolve(undefined)],
  ['finishes', ({ resolve }: ReturnType<typeof aRun>) => resolve({ battles: 3, won: 3, lost: 0 })],
  ['fails', ({ reject }: ReturnType<typeof aRun>) => reject(new Error('the phone was unplugged'))],
])('the browser asks before the page goes while a run is going, and no more once it %s', async (_how, end) => {
  const run = aRun();
  vi.mocked(lend).mockResolvedValue(run.run);

  const session = new Session();
  const started = session.start(STORE, PLAY);
  expect(asks(), 'before the run has begun').toBe(false);

  await settle();
  expect(asks()).toBe(true);
  session.stop();
  expect(asks(), 'while it stops').toBe(true);

  end(run);
  await started;
  expect(asks()).toBe(false);
});

test('a run on a real phone fetches every page as it starts, for each to open whatever a deploy takes away', async () => {
  vi.mocked(lend).mockResolvedValue({ ...aRun().run, ended: Promise.resolve(undefined) });

  await new Session().start({ phone: { serial: DEMO_SERIAL } } as PhoneStore, PLAY);
  expect(fetchPages).not.toHaveBeenCalled();

  const started = new Session().start({ phone: { serial: 'pixel' } } as PhoneStore, PLAY);
  expect(fetchPages, 'before the game data has loaded').toHaveBeenCalledTimes(1);
  await started;
});

test('the browser never asks for a run on the demo phone', async () => {
  const { run, resolve } = aRun();
  vi.mocked(lend).mockResolvedValue(run);

  const session = new Session();
  const started = session.start({ phone: { serial: DEMO_SERIAL } } as PhoneStore, PLAY);
  await settle();

  expect(session.phase.kind).toBe('running');
  expect(asks()).toBe(false);

  resolve(undefined);
  await started;
});

test('a run stopped reads `Stopped.`', async () => {
  const { run, resolve } = aRun();
  vi.mocked(lend).mockResolvedValue(run);

  const session = new Session();
  const started = session.start(STORE, PLAY);
  await settle();
  resolve(undefined);
  await started;

  expect(session.phase).toStrictEqual({ kind: 'over', lines: ['Stopped.'], failed: false, run });
});

test('a run that finished reads how its battles went, and why it stopped short of `count`', async () => {
  const { run, resolve } = aRun();
  vi.mocked(lend).mockResolvedValue(run);

  const session = new Session();
  const started = session.start(STORE, PLAY);
  await settle();
  resolve({ battles: 2, won: 1, lost: 1, short: 'reward' });
  await started;

  expect(session.phase).toStrictEqual({
    kind: 'over',
    lines: [
      '2 battles finished: 1 won and 1 lost',
      'GO Battle League has no battle to offer until its reward is collected',
    ],
    failed: false,
    run,
  });
});

test('a run that fails reads why', async () => {
  const { run, reject } = aRun();
  vi.mocked(lend).mockResolvedValue(run);

  const session = new Session();
  const started = session.start(STORE, PLAY);
  await settle();
  reject(new Error('the phone was unplugged'));
  await started;

  expect(session.phase).toStrictEqual({ kind: 'over', lines: ['the phone was unplugged'], failed: true, run });
});

test('a listener is told of each change until it unsubscribes', async () => {
  vi.mocked(lend).mockResolvedValue({ ...aRun().run, ended: Promise.resolve(undefined) });

  const session = new Session();
  const listener = vi.fn();
  const unsubscribe = session.subscribe(listener);
  await session.start(STORE, PLAY);

  const heard = listener.mock.calls.length;
  expect(heard).toBeGreaterThan(0);

  unsubscribe();
  await session.start(STORE, PLAY);
  expect(listener).toHaveBeenCalledTimes(heard);
});
