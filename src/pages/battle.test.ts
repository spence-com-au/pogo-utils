/**
 * The Battle tab's form read as `pnpm battle run` reads its flags, without a DOM around it: what each mode sends, what
 * a blank field means, and each refusal headed by the field it is about. And the form as the fragment carries it, and
 * what the page says of the demo phone in a browser that can play its battle and in one that cannot.
 */

import { h } from 'preact';
import { afterEach, expect, test, vi } from 'vitest';

import type { Phone } from '../core/browser/webusb.js';
import { drawn } from '../testing/drawn.js';
import { arrived, fieldsOf, fromFragment, optionsOf, toFragment, type Fields } from './battle.js';

afterEach(() => {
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
 * What the page says above the form and below it in a browser with no WebUSB, with `VideoDecoder` where `plays`, and
 * whether Start can be pressed. The page asks what the browser has as it loads, so each is a page loaded afresh.
 */
async function opened({ plays, demo }: { plays: boolean; demo: boolean }) {
  vi.resetModules();
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('VideoDecoder', plays ? {} : undefined);

  const { DEMO_SERIAL, phoneStore } = await import('../phone-store.js');
  const { default: BattlePage } = await import('./battle.js');

  phoneStore.phone = demo ? ({ name: 'Demo phone', serial: DEMO_SERIAL } as Phone) : null;

  const page = drawn(h(BattlePage, { query: '' }));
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
