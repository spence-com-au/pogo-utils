/**
 * The Battle tab's form read as `pnpm battle run` reads its flags, without a DOM around it: what each mode sends, what
 * a blank field means, and each refusal headed by the field it is about. And the form as the fragment carries it, and
 * what the page says of the demo phone in a browser that can play its battle and in one that cannot. And the page as a
 * run plays on it, with the Worker stood in for: when Start begins one, when the phone's picture is asked for, what the
 * panel draws of the battle and how a run that is over reads.
 */

import { h, options, render } from 'preact';
import { afterEach, expect, test, vi } from 'vitest';

import { lend, type Run } from '../battle/client.js';
import { loadBattle } from '../battle/load.js';
import type { Phone } from '../core/browser/webusb.js';
import { type Image } from '../core/png.mts';
import { drawn, fill, send } from '../testing/drawn.js';
import { type Fight, type Reporter, type Status } from '../tools/battle/reporter.mts';
import { type Tally } from '../tools/battle/run.mts';
import { arrived, fieldsOf, fromFragment, optionsOf, toFragment, type Fields } from './battle.js';

vi.mock('../battle/client.js', () => ({ lend: vi.fn() }));
vi.mock('../battle/load.js', () => ({ loadBattle: vi.fn() }));
vi.mock('../page-chunks.js', () => ({ fetchPages: vi.fn() }));

// The picture is asked for and the run followed in an effect, which only a browser that paints would run.
vi.mock('preact/hooks', async (original) => {
  const hooks = await original<typeof import('preact/hooks')>();

  return { ...hooks, useEffect: hooks.useLayoutEffect };
});

/** The pages a test opened, left as it ends. */
const visited: Element[] = [];

afterEach(() => {
  visited.splice(0).forEach((page) => render(null, page));
  options.debounceRendering = () => {};
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const TRAINING: Fields = {
  mode: 'training',
  leader: 'spark',
  league: 'great',
  gblLeague: '',
  party: '',
  recheck: 'no',
  count: '',
};
const GBL: Fields = { ...TRAINING, mode: 'gbl', gblLeague: 'ultra' };

test('keeps each mode’s league its own, so switching modes leaves neither holding the other’s', () => {
  const typed: Fields = { ...GBL, league: 'master', gblLeague: 'fantasy cup' };

  expect(optionsOf({ ...typed, mode: 'training' })).toMatchObject({ mode: { mode: 'training', league: 'master' } });
  expect(optionsOf(typed)).toMatchObject({ mode: { mode: 'gbl', league: 'fantasy cup' } });
});

test('plays Training with its leader and league until stopped, whatever party was typed in GO Battle League', () => {
  expect(optionsOf({ ...TRAINING, party: 'GBL' })).toEqual({
    mode: { mode: 'training', leader: 'spark', league: 'great' },
    count: Infinity,
  });
});

test('plays GO Battle League with no leader, a blank party being whichever the screen opens on', () => {
  expect(optionsOf({ ...GBL, party: '  ' })).toEqual({ mode: { mode: 'gbl', league: 'ultra' }, count: Infinity });
  expect(optionsOf({ ...GBL, gblLeague: ' Fantasy Cup ', party: ' GBL ', count: ' 3 ' })).toEqual({
    mode: { mode: 'gbl', league: 'Fantasy Cup', party: 'GBL' },
    count: 3,
  });
});

test('rechecks a party named, and leaves the tick out of a run with none', () => {
  const ticked: Fields = { ...GBL, party: 'GBL', recheck: 'yes' };

  expect(optionsOf(ticked)).toMatchObject({ mode: { mode: 'gbl', league: 'ultra', party: 'GBL', recheck: true } });
  expect(optionsOf({ ...ticked, party: ' ' })).toMatchObject({ mode: { mode: 'gbl', league: 'ultra' } });
  expect(optionsOf({ ...ticked, mode: 'training' })).toMatchObject({ mode: { mode: 'training', league: 'great' } });
});

test.each<[Fields, string]>([
  [{ ...GBL, gblLeague: ' ' }, 'League is needed for GO Battle League, as ultra or fantasy cup.'],
  [{ ...TRAINING, league: 'fantasy cup' }, 'League takes one of great, ultra, master.'],
  [{ ...TRAINING, count: '0' }, 'Count takes a whole number of battles, 1 or more.'],
  [{ ...GBL, count: 'three' }, 'Count takes a whole number of battles, 1 or more.'],
  [{ ...GBL, count: '1.5' }, 'Count takes a whole number of battles, 1 or more.'],
])('refuses %j, saying which field and why', (fields, refused) => {
  expect(optionsOf(fields)).toEqual({ refused });
});

test.each([
  { mode: { mode: 'training', leader: 'candela', league: 'master' }, count: Infinity },
  { mode: { mode: 'gbl', league: 'Fantasy Cup' }, count: 3 },
  { mode: { mode: 'gbl', league: 'ultra', party: 'GBL' }, count: 1 },
  { mode: { mode: 'gbl', league: 'ultra', party: 'GBL', recheck: true }, count: 1 },
] as const)('shows the run %j as the form that asks for it', (play) => {
  const other: Fields = { ...GBL, gblLeague: 'master', party: 'other', recheck: 'yes', count: '9' };

  expect(optionsOf(fieldsOf(play, other))).toEqual(play);
});

test.each<[Fields, string]>([
  [TRAINING, ''],
  [{ ...TRAINING, league: 'master', count: '5' }, 'league=master&count=5'],
  [
    {
      mode: 'gbl',
      leader: 'candela',
      league: 'ultra',
      gblLeague: 'fantasy cup',
      party: 'Fire & Ice',
      recheck: 'yes',
      count: '1.5 ',
    },
    'mode=gbl&leader=candela&league=ultra&gblLeague=fantasy+cup&party=Fire+%26+Ice&recheck=yes&count=1.5+',
  ],
])('keeps the form %j in the fragment as typed, each mode’s fields and all', (fields, fragment) => {
  expect(toFragment(fields)).toBe(fragment);
  expect(fromFragment(fragment)).toEqual(fields);
});

test('reads a choice the form does not offer as the default', () => {
  expect(fromFragment('mode=raid&leader=giovanni&league=fantasy+cup&count=2')).toEqual({ ...TRAINING, count: '2' });
});

test('opens a bare fragment on what the run under way was started with, and any other on its own form', () => {
  const running = { mode: { mode: 'training', leader: 'candela', league: 'great' }, count: 2 } as const;

  expect(arrived('', running)).toEqual({ ...TRAINING, leader: 'candela', count: '2' });
  expect(arrived('league=master&count=5', running)).toEqual({ ...TRAINING, league: 'master', count: '5' });
  expect(arrived('', undefined)).toEqual(TRAINING);
});

/**
 * The page opened in a browser with `VideoDecoder` where `plays`, holding the phone `serial` names where one is given.
 * It asks what the browser has as it loads, so each is a page loaded afresh.
 */
async function visit({ plays, serial }: { plays: boolean; serial?: string | undefined }) {
  vi.resetModules();
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('VideoDecoder', plays ? {} : undefined);

  // What a run begun asks of the browser: a frame to be drawn on, and word of the page going.
  for (const name of ['requestAnimationFrame', 'cancelAnimationFrame', 'addEventListener', 'removeEventListener']) {
    vi.stubGlobal(name, () => {});
  }

  const { phoneStore } = await import('../phone-store.js');
  const { default: BattlePage } = await import('./battle.js');

  phoneStore.phone = serial === undefined ? null : ({ name: serial, serial } as Phone);

  const page = drawn(h(BattlePage, { query: '' }));
  visited.push(page);

  return page;
}

/**
 * What the page says above the form and below it in a browser with no WebUSB, with `VideoDecoder` where `plays`, and
 * whether Start can be pressed.
 */
async function opened({ plays, demo }: { plays: boolean; demo: boolean }) {
  const { DEMO_SERIAL } = await import('../demo-serial.js');
  const page = await visit({ plays, serial: demo ? DEMO_SERIAL : undefined });
  const [above, below] = [...page.getElementsByTagName('p')].map((one) => one.textContent);
  const start = [...page.getElementsByTagName('button')].find((one) => one.textContent === 'Start');

  return { above, below, canStart: start?.getAttribute('aria-disabled') === 'false' };
}

test('offers the demo phone, and plays on it, in a browser that can play its battle', async () => {
  expect(await opened({ plays: true, demo: false })).toEqual({
    above: expect.stringContaining('USB debugging on, or try the demo phone. The page') as unknown,
    below: expect.stringMatching(/can’t connect to a phone.* Or try the demo phone/) as unknown,
    canStart: false,
  });
  expect(await opened({ plays: true, demo: true })).toMatchObject({
    below: 'Ready on the demo phone, which replays a recorded Training battle.',
    canStart: true,
  });
});

test('sends a reader on a phone to a computer to connect one, and says nothing of plugging it in', async () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 10; K)', maxTouchPoints: 5, usb: {} });

  expect(await opened({ plays: true, demo: false })).toEqual({
    above: expect.stringContaining('battles on an Android phone. The page') as unknown,
    below: 'Open this page on a computer to connect a phone. Or try the demo phone with 📱 in the top bar.',
    canStart: false,
  });
});

test.each([false, true])(
  'says a browser that cannot play a battle cannot, with the demo phone held: %s',
  async (demo) => {
    expect(await opened({ plays: false, demo })).toEqual({
      above: expect.stringContaining('USB debugging on. The page') as unknown,
      below: 'This browser can’t play battles. Use Chrome or Edge on a computer or on Android.',
      canStart: false,
    });
  },
);

/** Lets the pending promises settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The elements of `part` with the class `name`. */
const classed = (part: Element, name: string) =>
  [...part.getElementsByTagName('*')].filter((one) => one.getAttribute('class')?.split(' ').includes(name));

/** What each element of `part` that `name` tags says. */
const says = (part: Element, name: string) => [...part.getElementsByTagName(name)].map((one) => one.textContent);

/** What the page says where a screen reader reads it out at once, as it does a refusal. */
const alerts = (page: Element) =>
  [...page.getElementsByTagName('p')]
    .filter((one) => one.getAttribute('role') === 'alert')
    .map((one) => one.textContent);

/** Sends the form, as a press of Start and Enter in a field both do. */
async function pressStart(page: Element) {
  send(page.getElementsByTagName('form')[0] as Element, { type: 'submit', preventDefault() {} });
  await settle();
}

/** Ends a run, with how its battles went, nothing where it was stopped or why it failed. */
interface End {
  resolve: (tally: Tally | undefined) => void;
  reject: (error: Error) => void;
}

/**
 * The page once Start has begun a run on a phone. The run is stood in for: it tells what it does to `report` and ends
 * as `end` has it, `asks` counts the pictures the page has asked it for, `answer` sends the page the last of them and
 * `drew` is the width of each the page has drawn. `tick` gives the page an animation frame `now` milliseconds in, as a
 * browser does, and answers whether it had asked for one.
 */
async function playing() {
  const page = await visit({ plays: true, serial: 'pixel' });
  const wanted = new Map<number, FrameRequestCallback>();
  let ids = 0;

  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    wanted.set(++ids, callback);

    return ids;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => wanted.delete(id));
  vi.stubGlobal('ImageData', function (_data: Uint8ClampedArray, width: number) {
    return { width };
  });

  const asked: ((image: Image | undefined) => void)[] = [];
  const drew: number[] = [];
  let end!: End;

  const run: Run = {
    frame: () => new Promise((resolve) => asked.push(resolve)),
    stop: () => {},
    ended: new Promise((resolve, reject) => (end = { resolve, reject })),
  };

  vi.mocked(loadBattle).mockResolvedValue({} as never);
  vi.mocked(lend).mockResolvedValue(run);

  const tick = async (now: number) => {
    const due = [...wanted.values()];

    wanted.clear();
    due.forEach((callback) => callback(now));
    await settle();

    return due.length > 0;
  };

  /** Sends the last picture asked for, told from the others by how wide it is. */
  const answer = async (width: number) => {
    asked.at(-1)?.({ width, height: 19, data: new Uint8Array(width * 19 * 4) });
    await settle();
  };

  await pressStart(page);
  options.debounceRendering = (redraw) => redraw();

  // The frame the run is first drawn on, which asks for no picture yet.
  await tick(0);

  const [canvas] = page.getElementsByTagName('canvas');
  const context = { putImageData: ({ width }: ImageData) => drew.push(width) };
  Object.assign(canvas as Element, { getContext: () => context });

  const report = vi.mocked(lend).mock.calls[0]?.[2] as Reporter;

  return { page, report, end, asks: () => asked.length, answer, drew, tick };
}

test.for([
  ['no phone is held', { plays: true }],
  ['the browser cannot play a battle', { plays: false, serial: 'pixel' }],
] as const)('begins no run at Start while %s', async ([, browser]) => {
  await pressStart(await visit(browser));

  expect(loadBattle).not.toHaveBeenCalled();
});

test('shows why an option was refused in place of beginning a run, until the form is changed', async () => {
  const page = await visit({ plays: true, serial: 'pixel' });
  const [count] = page.getElementsByTagName('input');

  fill(count as Element, '0');
  await pressStart(page);

  expect(alerts(page)).toEqual(['Count takes a whole number of battles, 1 or more.']);
  expect(loadBattle).not.toHaveBeenCalled();

  fill(count as Element, '3');

  expect(alerts(page)).toEqual([]);
});

test('asks for the phone’s picture once the last has come, and ten times a second at most', async () => {
  const { asks, answer, drew, tick } = await playing();

  await tick(1000);
  await tick(2000);
  expect(asks(), 'the first yet to come').toBe(1);

  await answer(9);
  await tick(2016);
  expect(asks()).toBe(2);

  await answer(10);
  await tick(2115);
  expect(asks(), 'a tenth of a second not yet up').toBe(2);

  await tick(2116);
  expect(asks()).toBe(3);
  expect(drew).toEqual([9, 10]);
});

test('takes the phone’s last picture once its run is over, and asks for no more', async () => {
  const { end, asks, answer, drew, tick } = await playing();

  await tick(1000);
  await answer(9);
  end.resolve(undefined);
  await settle();

  // The frame the page is drawn on with its run over.
  await tick(1016);
  expect(asks()).toBe(1);

  await tick(2000);
  await answer(10);

  expect(await tick(3000), 'no frame wanted').toBe(false);
  expect(asks()).toBe(2);
  expect(drew).toEqual([9, 10]);
});

test('asks for no picture once the page is left, its run playing on', async () => {
  const { page, asks, answer, tick } = await playing();

  await tick(1000);
  await answer(9);
  render(null, page);

  expect(await tick(2000), 'no frame wanted').toBe(false);
  expect(asks()).toBe(1);
});

const FIGHT: Fight = {
  own: { species: 'Azumarill', cp: 1498, hp: 0.42, shields: 1, left: 2 },
  opponent: { species: 'Medicham', cp: null, hp: null, shields: 2, left: null },
  moves: ['Ice Beam', 'Play Rough'],
  throwing: 'Play Rough',
  bait: true,
  shield: true,
  energy: { energy: 24, fast: 'Counter' },
  ourEnergy: { energy: 55, fast: 'Bubble' },
};

const STATUS: Status = {
  battles: 1,
  won: 1,
  lost: 0,
  count: 3,
  screen: 'fight',
  lostIn: 1,
  lostAfter: 1,
  fight: FIGHT,
};

test('draws both sides of the battle as the run last told them, and what is to be done in it', async () => {
  const { page, report, tick } = await playing();

  /** Each side as drawn: its lines, its HP as a screen reader has it and its shields and Poké Balls dot by dot. */
  const sides = () =>
    classed(page, 'side').map((side) => ({
      title: says(side, 'h3').join(),
      lines: says(side, 'p'),
      hp: classed(side, 'hp')[0]?.getAttribute('aria-valuenow'),
      ...Object.fromEntries(
        ['shields', 'balls'].map((name) => [
          name,
          classed(side, name).flatMap((dots) =>
            [...dots.getElementsByTagName('i')].map((dot) => dot.getAttribute('class')),
          ),
        ]),
      ),
    }));

  expect(sides()).toEqual([]);

  report.status(STATUS);
  await tick(16);

  expect(sides()).toEqual([
    {
      title: 'Ours',
      lines: [
        'Azumarill CP 1498',
        '42%',
        'about 55 energy',
        'Ice Beam, Play Rough',
        'baiting with Play Rough',
        'shielding',
      ],
      hp: '42',
      shields: ['on', null],
      balls: ['on', 'on', null],
    },
    {
      title: 'Theirs',
      lines: ['Medicham CP ?', '?%', 'about 24 energy'],
      hp: null,
      shields: ['on', 'on'],
      balls: ['unread', 'unread', 'unread'],
    },
  ]);
  expect(classed(page, 'summary').map((one) => one.textContent)).toEqual(['1 of 3 finished']);

  report.status({ ...STATUS, fight: { ...FIGHT, moves: [], throwing: undefined, bait: false, shield: false } });
  await tick(32);

  expect(sides()[0]?.lines.slice(-3)).toEqual(['moves not read yet', 'throwing the first ready', 'not shielding']);
});

test('lists what each side did, the latest first, apart from what the run did', async () => {
  const { page, report, tick } = await playing();

  report.event('battle 1 begins');
  report.event('threw Ice Beam', 'own', 'to draw a shield');
  report.event('shielded', 'opponent');
  report.event('battle 1 won');
  await tick(16);

  const events = (list: string) =>
    classed(page, list).flatMap((one) =>
      [...one.getElementsByTagName('li')].map((event) => [event.getAttribute('class'), event.textContent]),
    );

  expect(events('did')).toEqual([
    ['opponent', 'shielded'],
    ['own', 'threw Ice Beam: to draw a shield'],
  ]);
  expect(events('runs')).toEqual([
    [null, 'battle 1 begins'],
    [null, 'battle 1 won'],
  ]);
});

test.for([
  ['a side', 'own', 'did'],
  ['the run', undefined, 'runs'],
] as const)(
  'an event of %s draws its own list alone, as an empty one would be a bare line across the panel',
  async ([, side, list]) => {
    const { page, report, tick } = await playing();
    const lists = () => [...page.getElementsByTagName('ol')].map((one) => one.getAttribute('class'));

    expect(lists()).toEqual([]);

    report.event('an event', side);
    await tick(16);

    expect(lists()).toEqual([list]);
  },
);

test('a line of what each side did keeps its element as more come in, for the browser to hold it in place', async () => {
  const { page, report, tick } = await playing();
  const lines = () => classed(page, 'did').flatMap((one) => [...one.getElementsByTagName('li')]);

  // More than the list shows, and than is kept, so that the oldest go as each comes in.
  for (let i = 0; i < 1000; i += 1) {
    report.event(`threw move ${i}`, 'own');
  }

  await tick(16);

  const [newest] = lines();

  expect(newest?.textContent).toBe('threw move 999');

  report.event('shielded', 'opponent');
  report.event('threw Ice Beam', 'own');
  await tick(16);

  expect(
    lines()
      .slice(0, 3)
      .map((one) => one.textContent),
  ).toEqual(['threw Ice Beam', 'shielded', 'threw move 999']);
  expect(lines()[2]).toBe(newest);
});

test.for<[string, (end: End) => void, string, string[]]>([
  [
    'finished on its own, short of its count',
    ({ resolve }) => resolve({ battles: 3, won: 2, lost: 1, short: 'used-up' }),
    'status',
    ['3 battles finished: 2 won and 1 lost', 'GO Battle League has no more battles to offer today'],
  ],
  ['was stopped', ({ resolve }) => resolve(undefined), 'status', ['Stopped.']],
  [
    'failed',
    ({ reject }) => reject(new Error('the phone pixel is unplugged')),
    'status err',
    ['the phone pixel is unplugged'],
  ],
])('says how a run that %s ended, the battle still drawn', async ([, ends, as, lines]) => {
  const { page, report, end, tick } = await playing();

  report.status(STATUS);
  ends(end);
  await settle();
  await tick(16);

  const ended = classed(page, 'status').map((one) => [one.getAttribute('class'), says(one, 'span')]);

  expect(ended).toEqual([[as, lines]]);
  expect(classed(page, 'side')).toHaveLength(2);
});
