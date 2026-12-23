/**
 * The Battle tab's form read as `pnpm battle run` reads its flags, without a DOM around it: what each mode sends, what
 * a blank field means, and each refusal headed by the field it is about. And the form as the fragment carries it.
 */

import { expect, test } from 'vitest';

import { arrived, fieldsOf, fromFragment, optionsOf, toFragment, type Fields } from './battle.js';

const TRAINING: Fields = { mode: 'training', leader: 'spark', league: 'great', gblLeague: '', party: '', count: '' };
const GBL: Fields = { mode: 'gbl', leader: 'spark', league: 'great', gblLeague: 'ultra', party: '', count: '' };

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
] as const)('shows the run %j as the form that asks for it', (play) => {
  expect(optionsOf(fieldsOf(play, { ...GBL, gblLeague: 'master', party: 'other', count: '9' }))).toEqual(play);
});

test.each<[Fields, string]>([
  [TRAINING, ''],
  [{ ...TRAINING, league: 'master', count: '5' }, 'league=master&count=5'],
  [
    { mode: 'gbl', leader: 'candela', league: 'ultra', gblLeague: 'fantasy cup', party: 'Fire & Ice', count: '1.5 ' },
    'mode=gbl&leader=candela&league=ultra&gblLeague=fantasy+cup&party=Fire+%26+Ice&count=1.5+',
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
