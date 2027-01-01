/**
 * The page and the battle's Worker talking over a channel as they would across the Worker's boundary, each message
 * cloned, with stand-ins for the phone over WebUSB, `FakeDecoder` for WebCodecs and an OCR engine that reads nothing,
 * and the battle loop itself playing what the phone's screen shows: who holds the phone when, what the page is told and
 * answered, how the phone is kept awake and put back, how the battles of a run that finishes on its own reach the page,
 * and how a run that fails, or is called off before it begins, hands the phone back all the same.
 */

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Phone as Connection } from '../core/browser/webusb.js';
import { DEMO_SERIAL, PhoneStore } from '../phone-store.js';
import { fixture } from '../testing/fixture.mts';
import { DATA } from '../testing/game-master.mts';
import { type Status } from '../tools/battle/reporter.mts';
import { Screen } from '../tools/battle/screen.mts';
import { putBack } from './awake.js';
import { lend, type Endpoint } from './client.js';
import { host } from './host.js';
import { type Play } from './protocol.js';
import { FakeChunk, FakeDecoder, fakeConnection } from './test-phone.js';

const H264 = fixture(new URL('../tools/battle/fixtures/charge.h264', import.meta.url));

/** A Great League training battle against Spark, the opponents' moves narrowed to none, which the run says first. */
const PLAY: Play = {
  battle: {
    mode: { mode: 'training', leader: 'spark', league: 'great' },
    data: DATA,
    icons: [],
    typeIcons: {},
    meta: { cup: 'all', cap: 1500, movesets: new Map() },
  },
  base: 'http://localhost:8000/#/battle',
  pvpoke: new Map(),
};

/** What the page is told, event by event and the latest status. */
function told() {
  const events: string[] = [];
  const statuses: Status[] = [];

  return {
    events,
    statuses,
    report: {
      event: (line: string, side?: string, why?: string) =>
        events.push([side, line, why].filter((part) => part !== undefined).join(': ')),
      status: (status: Status) => statuses.push(status),
    },
  };
}

let channel: MessageChannel;

beforeEach(() => {
  FakeDecoder.made = [];
  FakeDecoder.failing = false;
  vi.stubGlobal('VideoDecoder', FakeDecoder);
  vi.stubGlobal('EncodedVideoChunk', FakeChunk);
  vi.stubGlobal('indexedDB', new IDBFactory());
  channel = new MessageChannel();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  channel.port1.close();
  channel.port2.close();
});

/**
 * A page holding a phone and a Worker reaching it through `open`, with what each opens and lets go of told to `log` in
 * the order it happens.
 */
async function setUp(
  log: string[],
  open: (serial: string) => Promise<Connection>,
  bases: string[] = [],
  serial = 'pixel',
  load = () => Promise.resolve(),
) {
  const store = new PhoneStore();
  const held = fakeConnection(serial, H264, log);
  await store.hold(held.connection);

  const worker = channel.port1;
  const page = channel.port2;

  host(
    {
      postMessage: (message) => worker.postMessage(message),
      addEventListener: (type, listener) => worker.addEventListener(type, listener as EventListener),
    },
    (wanted) => {
      log.push(`worker opened ${wanted}`);
      return open(wanted);
    },
    (base) => {
      bases.push(base);

      return { load, tsv: () => Promise.resolve(''), terminate: () => Promise.resolve() };
    },
  );

  const endpoint: Endpoint = {
    postMessage: (command) => page.postMessage(command),
    addEventListener: (type: string, listener: (event: never) => void) =>
      page.addEventListener(type, listener as EventListener),
    terminate: () => log.push('worker ended'),
  };

  worker.start();
  page.start();

  const back = fakeConnection(serial, H264, log);

  const reconnect = (wanted: string) => {
    log.push(`page opened ${wanted}`);
    return Promise.resolve(back.connection);
  };

  const start = () => {
    log.push('worker started');
    return endpoint;
  };

  return { store, held, start, reconnect, back };
}

test('lends the phone to the Worker for a run, answers its frames, and takes it back once it stops', async () => {
  const log: string[] = [];
  const there = fakeConnection('pixel', H264, log);
  const { store, start, reconnect, back } = await setUp(log, () => Promise.resolve(there.connection));

  const run = await lend(store, PLAY, told().report, start, reconnect);

  expect(store.phone, 'no other tab may reach it meanwhile').toBeNull();
  expect(store.lent?.serial, 'what the browser’s other tabs are told is in a battle').toBe('pixel');
  expect(await run.frame()).toMatchObject({ width: 360, height: 760 });
  expect(there.spawned).toEqual(['sh', expect.stringMatching(/^screenrecord /)]);

  run.stop();
  await run.ended;

  expect(store.phone).toBe(back.connection);
  expect(store.lent).toBeNull();
  expect(log).toEqual([
    'pixel let go',
    'worker started',
    'worker opened pixel',
    'pixel let go',
    'worker ended',
    'page opened pixel',
  ]);
  expect(await run.frame(), 'the last frame, asked for once stopped').toMatchObject({ width: 360, height: 760 });
});

test('plays the battle in the Worker, telling the page what it does, and puts the phone back as found when stopped', async () => {
  const there = fakeConnection('pixel', H264);
  there.settings.set('stay_on_while_plugged_in', '1');
  const bases: string[] = [];
  const { store, start, reconnect } = await setUp([], () => Promise.resolve(there.connection), bases);
  const { events, statuses, report } = told();

  const run = await lend(store, PLAY, report, start, reconnect);

  await vi.waitFor(() => expect(statuses.length).toBeGreaterThan(0));
  expect(events, 'less the line about the overlay, which is for debugging').toEqual([
    "opponents' moves as PvPoke ranks all at 1500 CP: 0 species",
  ]);
  expect(statuses.at(-1)).toMatchObject({ battles: 0, count: Infinity, screen: 'other', lostAfter: 20_000 });
  expect(bases, 'the OCR found against the page').toEqual([PLAY.base]);
  expect(there.ran).toEqual(['settings get global stay_on_while_plugged_in', 'svc power stayon usb']);

  run.stop();

  await expect(run.ended).resolves.toBeUndefined();
  expect(there.ran.at(-1)).toBe('settings put global stay_on_while_plugged_in 1');

  // Nothing left kept for the next connect to put back.
  const next = fakeConnection('pixel', H264);
  await putBack(next.connection);
  expect(next.ran).toEqual([]);
});

test('ends a run that finishes on its own with how its battles went, and takes the phone back', async () => {
  const there = fakeConnection('pixel', H264);
  const { store, start, reconnect, back } = await setUp([], () => Promise.resolve(there.connection));

  // No battles to play, which the run has finished as it begins.
  const play = { ...PLAY, battle: { ...PLAY.battle, count: 0 } };
  const run = await lend(store, play, told().report, start, reconnect);

  await expect(run.ended).resolves.toEqual({ battles: 0, won: 0, lost: 0 });
  expect(store.phone).toBe(back.connection);
});

test('puts the phone back as found at its next connect, where its tab was closed mid-run', async () => {
  const there = fakeConnection('pixel', H264);
  there.settings.set('stay_on_while_plugged_in', '1');
  const { store, start, reconnect } = await setUp([], () => Promise.resolve(there.connection));
  const run = await lend(store, PLAY, told().report, start, reconnect);

  // The Worker ended with its tab, mid-run, before it could put anything back: what the next page finds.
  const next = fakeConnection('pixel', H264);
  await putBack(next.connection);
  await putBack(next.connection);

  expect(next.ran, 'put back once, then forgotten').toEqual(['settings put global stay_on_while_plugged_in 1']);

  run.stop();
  await run.ended;
});

test('puts the phone back as found once the page takes it back, where the Worker could not', async () => {
  const there = fakeConnection('pixel', H264);
  there.settings.set('stay_on_while_plugged_in', '1');
  const { store, start, reconnect, back } = await setUp([], () => Promise.resolve(there.connection));
  const { events, report } = told();
  const run = await lend(store, PLAY, report, start, reconnect);

  there.connection.transport.shell = () => Promise.reject(new Error('the shell has gone'));
  run.stop();
  await run.ended;

  expect(events).toContain('Stay-awake setting not put back until the phone is next connected: the shell has gone');
  expect(store.phone).toBe(back.connection);
  expect(back.ran).toEqual(['settings put global stay_on_while_plugged_in 1']);

  const next = fakeConnection('pixel', H264);
  await putBack(next.connection);
  expect(next.ran, 'nothing left kept').toEqual([]);
});

test('begins only once the OCR engine is ready, telling the page meanwhile, with the phone kept awake', async () => {
  const there = fakeConnection('pixel', H264);
  const spawned = vi.spyOn(there.connection, 'spawn');
  let ready = () => {};
  const loading = new Promise<void>((resolve) => (ready = resolve));
  const { store, start, reconnect } = await setUp(
    [],
    () => Promise.resolve(there.connection),
    [],
    'pixel',
    () => loading,
  );
  const engine = vi.fn();
  const lending = lend(store, PLAY, told().report, start, reconnect, undefined, engine);

  await vi.waitFor(() => expect(engine).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(engine.mock.calls).toEqual([[false]]);
  expect(there.ran.at(-1)).toBe('svc power stayon usb');
  expect(spawned, 'its screen not watched yet').not.toHaveBeenCalled();

  ready();

  const run = await lending;
  expect(engine.mock.calls).toEqual([[false], [true]]);
  run.stop();
  await run.ended;
});

test('fails with why the OCR engine did not load, and puts the phone back as found', async () => {
  const there = fakeConnection('pixel', H264);
  const load = () => Promise.reject(new Error('could not load what reads the phone’s screen'));
  const { store, start, reconnect, back } = await setUp([], () => Promise.resolve(there.connection), [], 'pixel', load);

  await expect(lend(store, PLAY, told().report, start, reconnect)).rejects.toThrow(
    new Error('could not load what reads the phone’s screen'),
  );

  expect(there.ran.at(-1)).toMatch(/^settings put global stay_on_while_plugged_in/);
  expect(store.phone).toBe(back.connection);
});

test('fails with why the Worker could not reach the phone, and holds the phone again all the same', async () => {
  const log: string[] = [];
  const { store, start, reconnect, back } = await setUp(log, () =>
    Promise.reject(new Error('the phone pixel is unplugged, or this site has lost access to it')),
  );

  await expect(lend(store, PLAY, told().report, start, reconnect)).rejects.toThrow(/unplugged/);

  expect(store.phone).toBe(back.connection);
  expect(log).toEqual(['pixel let go', 'worker started', 'worker opened pixel', 'worker ended', 'page opened pixel']);
});

test.for([
  ['its message', 'the worker script failed to load', 'the worker script failed to load'],
  ['a stand-in where it has none', '', 'the battle Worker failed'],
] as const)('fails a run whose Worker errors before the phone sent a frame, with %s', async ([, message, why]) => {
  const log: string[] = [];
  const { store, start, reconnect, back } = await setUp(log, () => new Promise(() => {}));
  const run = expect(lend(store, PLAY, told().report, start, reconnect)).rejects.toThrow(new Error(why));

  await vi.waitFor(() => expect(log).toContain('worker opened pixel'));
  channel.port2.dispatchEvent(Object.assign(new Event('error'), { message }));

  await run;
  expect(store.phone).toBe(back.connection);
  expect(log.slice(-2)).toEqual(['worker ended', 'page opened pixel']);
});

test('called off before the first frame, waits for the Worker to let the phone go before the page opens it again', async () => {
  const log: string[] = [];
  const there = fakeConnection('pixel', H264, log);
  let open: (connection: Connection) => void = () => undefined;
  const opening = new Promise<Connection>((resolve) => (open = resolve));
  const { store, start, reconnect, back } = await setUp(log, () => opening);
  const calledOff = new AbortController();
  const run = lend(store, PLAY, told().report, start, reconnect, calledOff.signal);

  await vi.waitFor(() => expect(log).toContain('worker opened pixel'));
  calledOff.abort();
  open(there.connection);

  await expect(run).rejects.toBe(calledOff.signal.reason);
  expect(log).toEqual([
    'pixel let go',
    'worker started',
    'worker opened pixel',
    'pixel let go',
    'worker ended',
    'page opened pixel',
  ]);
  expect(store.phone).toBe(back.connection);
  expect(store.lent).toBeNull();
});

test('called off as the OCR engine loads, puts the phone back as found without waiting for it', async () => {
  const there = fakeConnection('pixel', H264);
  const load = () => new Promise<void>(() => {});
  const { store, start, reconnect, back } = await setUp([], () => Promise.resolve(there.connection), [], 'pixel', load);
  const calledOff = new AbortController();
  const engine = vi.fn();
  const run = lend(store, PLAY, told().report, start, reconnect, calledOff.signal, engine);

  await vi.waitFor(() => expect(engine).toHaveBeenCalled());
  calledOff.abort();

  await expect(run).rejects.toBe(calledOff.signal.reason);
  expect(there.ran.at(-1)).toMatch(/^settings put global stay_on_while_plugged_in/);
  expect(store.phone).toBe(back.connection);
});

test('called off before the first frame, ends the demo phone’s Worker at once, which holds no device', async () => {
  const log: string[] = [];
  const { store, start, reconnect, back } = await setUp(log, () => new Promise(() => {}), [], DEMO_SERIAL);
  const calledOff = new AbortController();
  const run = lend(store, PLAY, told().report, start, reconnect, calledOff.signal);

  await vi.waitFor(() => expect(log).toContain(`worker opened ${DEMO_SERIAL}`));
  calledOff.abort();

  await expect(run).rejects.toBe(calledOff.signal.reason);
  expect(log.slice(-2)).toEqual(['worker ended', `page opened ${DEMO_SERIAL}`]);
  expect(store.phone).toBe(back.connection);
});

test('called off as the page lets the phone go, starts no Worker and holds the phone again', async () => {
  const log: string[] = [];
  const { store, start, reconnect, back } = await setUp(log, () => Promise.reject(new Error('never asked')));
  const calledOff = new AbortController();
  const run = lend(store, PLAY, told().report, start, reconnect, calledOff.signal);

  calledOff.abort();

  await expect(run).rejects.toBe(calledOff.signal.reason);
  expect(log).toEqual(['pixel let go', 'page opened pixel']);
  expect(store.phone).toBe(back.connection);
});

test('called off before the first frame, fails with why the phone could not be taken back', async () => {
  const log: string[] = [];
  const there = fakeConnection('pixel', H264);
  const { store, start } = await setUp(log, () => Promise.resolve(there.connection));
  const reconnect = () => Promise.reject(new Error('the phone pixel is unplugged'));
  const calledOff = new AbortController();
  const run = lend(store, PLAY, told().report, start, reconnect, calledOff.signal);

  calledOff.abort();

  await expect(run).rejects.toThrow(new Error('the phone pixel is unplugged'));
  expect(store.phone).toBeNull();
});

test('answers with the last frame asked for once the Worker has thrown, which hands over none', async () => {
  const there = fakeConnection('pixel', H264);
  const { store, start, reconnect } = await setUp([], () => Promise.resolve(there.connection));
  const run = await lend(store, PLAY, told().report, start, reconnect);
  const image = await run.frame();

  channel.port2.dispatchEvent(Object.assign(new Event('error'), { message: 'the Worker threw' }));

  await expect(run.ended).rejects.toThrow('the Worker threw');
  expect(image).toBeDefined();
  expect(await run.frame()).toBe(image);
});

test('ends the run when the phone is unplugged, saying so once the page has tried to take it back', async () => {
  const log: string[] = [];
  const there = fakeConnection('pixel', H264, log);
  const { store, start, reconnect, back } = await setUp(log, () => Promise.resolve(there.connection));
  const run = await lend(store, PLAY, told().report, start, reconnect);

  there.unplug(new Error('the device was unplugged'));

  await expect(run.ended).rejects.toThrow('the device was unplugged');
  expect(log.at(-1)).toBe('page opened pixel');
  expect(store.phone).toBe(back.connection);
  await vi.waitFor(() => expect(new Set(there.killed)).toEqual(new Set(['screenrecord', 'sh'])));
});

test.for([
  ['its screen recording', 1, /^screen recording ended: /],
  ['its shell', 0, /^the phone's shell ended; is the phone still connected\?$/],
] as const)('ends the run when %s ends, with no frame asked for', async ([, which, reason]) => {
  const log: string[] = [];
  const there = fakeConnection('pixel', H264, log);
  const { store, start, reconnect, back } = await setUp(log, () => Promise.resolve(there.connection));
  const run = await lend(store, PLAY, told().report, start, reconnect);

  there.processes[which]?.kill();

  await expect(run.ended).rejects.toThrow(reason);
  expect(store.phone).toBe(back.connection);
  expect(await run.frame(), 'the last frame it sent').toMatchObject({ width: 360, height: 760 });
});

test('answers a frame asked for as the recording fails with none, and ends the run with why', async () => {
  const there = fakeConnection('pixel', H264);
  const { store, start, reconnect, back } = await setUp([], () => Promise.resolve(there.connection));
  const run = await lend(store, PLAY, told().report, start, reconnect);
  const answers: unknown[] = [];

  channel.port2.addEventListener('message', ({ data }: MessageEvent) => data.type === 'frame' && answers.push(data));

  // A failed recording is heard through `phone.failed` within the turn it fails in, so no message from the page lands
  // before the run has stopped. The ask is made here in the turn `latest` throws, where the battle loop cannot read it
  // first.
  vi.spyOn(Screen.prototype, 'latest').mockImplementationOnce(() => {
    throw new Error('the recording has failed');
  });
  channel.port1.dispatchEvent(new MessageEvent('message', { data: { type: 'frame' } }));

  await expect(run.ended).rejects.toThrow(new Error('the recording has failed'));
  expect(answers).toEqual([{ type: 'frame', image: undefined }]);
  expect(store.phone).toBe(back.connection);
});

test('lends a phone once, a second `lend` meanwhile finding none', async () => {
  const there = fakeConnection('pixel', H264);
  const { store, start, reconnect } = await setUp([], () => Promise.resolve(there.connection));
  const first = lend(store, PLAY, told().report, start, reconnect);

  await expect(lend(store, PLAY, told().report, start, reconnect)).rejects.toThrow('no phone is connected');

  const run = await first;
  run.stop();
  await run.ended;
});

test('leaves a phone connected during the run held, not reopening the lent one', async () => {
  const log: string[] = [];
  const there = fakeConnection('pixel', H264, log);
  const { store, start } = await setUp(log, () => Promise.resolve(there.connection));
  const reconnect = vi.fn(() => Promise.reject(new Error('unplugged for the other')));
  const run = await lend(store, PLAY, told().report, start, reconnect);
  const other = fakeConnection('other', H264, log);

  await store.hold(other.connection);
  run.stop();
  await run.ended;

  expect(store.phone).toBe(other.connection);
  expect(reconnect).not.toHaveBeenCalled();
});

test('fails a run that ended cleanly with why the phone could not be taken back', async () => {
  const there = fakeConnection('pixel', H264);
  const { store, start } = await setUp([], () => Promise.resolve(there.connection));
  const reconnect = () => Promise.reject(new Error('the phone pixel is unplugged'));
  const run = await lend(store, PLAY, told().report, start, reconnect);

  run.stop();

  await expect(run.ended).rejects.toThrow(new Error('the phone pixel is unplugged'));
  expect(store.phone).toBeNull();
  expect(store.lent, 'no battle left to tell of').toBeNull();
});

test('fails a run that failed with why, and why the phone could not be taken back either', async () => {
  const there = fakeConnection('pixel', H264);
  const { store, start } = await setUp([], () => Promise.resolve(there.connection));
  const reconnect = () => Promise.reject(new Error('the phone pixel is unplugged'));
  const run = await lend(store, PLAY, told().report, start, reconnect);

  there.unplug(new Error('the device was unplugged'));

  await expect(run.ended).rejects.toThrow(
    new Error('the device was unplugged; the phone could not be taken back: the phone pixel is unplugged'),
  );
  expect(store.phone).toBeNull();
});

test('holds the phone all the same, telling the page, where its stay-awake setting cannot be put back', async () => {
  const there = fakeConnection('pixel', H264);
  there.settings.set('stay_on_while_plugged_in', '1');
  const { store, start, reconnect, back } = await setUp([], () => Promise.resolve(there.connection));
  const { events, report } = told();
  const run = await lend(store, PLAY, report, start, reconnect);

  there.connection.transport.shell = () => Promise.reject(new Error('the shell has gone'));
  back.connection.transport.shell = () => Promise.reject(new Error('the shell has gone again'));
  run.stop();

  await expect(run.ended).resolves.toBeUndefined();

  expect(events).toContain(
    'Stay-awake setting still not put back, so kept for the next connect: the shell has gone again',
  );
  expect(store.phone).toBe(back.connection);
});

test('lets the lent phone go again where another is connected while it is being reopened', async () => {
  const log: string[] = [];
  const there = fakeConnection('pixel', H264, log);
  const { store, start, back } = await setUp(log, () => Promise.resolve(there.connection));
  const other = fakeConnection('other', H264, log);

  const run = await lend(store, PLAY, told().report, start, async () => {
    await store.hold(other.connection);
    return back.connection;
  });

  run.stop();
  await run.ended;

  expect(store.phone).toBe(other.connection);
  await expect(back.connection.disconnected).resolves.toBeUndefined();
});

test('takes a reopen that fails as no failure where another phone was connected meanwhile', async () => {
  const there = fakeConnection('pixel', H264);
  const { store, start } = await setUp([], () => Promise.resolve(there.connection));
  const other = fakeConnection('other', H264);

  const run = await lend(store, PLAY, told().report, start, async () => {
    await store.hold(other.connection);
    throw new Error('the phone is held by something else');
  });

  run.stop();
  await run.ended;

  expect(store.phone).toBe(other.connection);
});

test('fails a run whose connection closed unasked before the first frame, saying so', async () => {
  const log: string[] = [];
  const there = fakeConnection('pixel', H264, log);
  const { store, start, reconnect, back } = await setUp(log, async () => {
    await there.connection.close();
    return there.connection;
  });

  await expect(lend(store, PLAY, told().report, start, reconnect)).rejects.toThrow(
    'the connection to the phone closed',
  );
  expect(store.phone).toBe(back.connection);
});

test('fails a run whose connection closed unasked, rather than end it as if stopped', async () => {
  const there = fakeConnection('pixel', H264);
  const { store, start, reconnect, back } = await setUp([], () => Promise.resolve(there.connection));
  const run = await lend(store, PLAY, told().report, start, reconnect);

  await there.connection.close();

  await expect(run.ended).rejects.toThrow('the connection to the phone closed; is it still plugged in?');
  expect(store.phone).toBe(back.connection);
});

test('starts no Worker where the phone cannot be let go of, it being gone already', async () => {
  const { store, held, start, reconnect } = await setUp([], () => Promise.reject(new Error('never asked')));
  const started = vi.fn(start);
  vi.spyOn(held.connection, 'close').mockRejectedValue(new Error('the device was unplugged'));

  await expect(lend(store, PLAY, told().report, started, reconnect)).rejects.toThrow('the device was unplugged');
  expect(started).not.toHaveBeenCalled();
});

test('holds the phone again where the Worker cannot be started', async () => {
  const { store, reconnect, back } = await setUp([], () => Promise.reject(new Error('never asked')));

  await expect(
    lend(
      store,
      PLAY,
      told().report,
      () => {
        throw new Error('no Worker here');
      },
      reconnect,
    ),
  ).rejects.toThrow('no Worker here');
  expect(store.phone).toBe(back.connection);
});

test('fails at once, with nothing lent, where the phone has gone before it can be let go of', async () => {
  const store = new PhoneStore();
  const start = vi.fn<() => Endpoint>();
  const { connection } = fakeConnection('pixel', H264);

  await store.hold({ ...connection, close: () => Promise.reject(new Error('the device was unplugged')) });

  await expect(lend(store, PLAY, told().report, start)).rejects.toThrow('the device was unplugged');
  expect(start).not.toHaveBeenCalled();
  expect(store.lent).toBeNull();
});
