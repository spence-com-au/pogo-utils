/** What is remembered of a party between runs, and for which phone, league and party, off a shelf and its failures. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { DATA } from '../../testing/game-master.mts';
import type { Mode } from './menus.mts';
import { partyFiles } from './node/party-files.mts';
import { isWhole, partyMemory, type Shelf, type Tried } from './party-memory.mts';
import type { CardMoves } from './party.mts';

const GBL: Mode = { mode: 'gbl', league: 'ultra', party: 'GBL' };

const tried = (species: string | null, moves?: CardMoves): Tried => ({
  species: 'Mewtwo',
  cp: 2500,
  card: { species, cp: 2500, ...(moves && { moves }) },
});

const METAGROSS = tried('Metagross', { fast: 'Bullet Punch', charged: ['Meteor Mash', 'Earthquake'] });

/** A shelf of files in a directory of the test's own, not yet made, and what it told of failing. */
function shelved() {
  const dir = mkdtempSync(join(tmpdir(), 'parties-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));

  return { dir, shelf: partyFiles(join(dir, 'parties')) };
}

/** What `mode` on the phone `serial` knows off `shelf`. */
const known = async (shelf: Shelf, mode: Mode = GBL, serial = 'pixel') =>
  (await partyMemory(mode, serial, shelf, () => {}))?.known;

/** Keeps Metagross for `GBL` on `shelf`, answering once it is there. */
async function kept(shelf: Shelf) {
  const puts: Promise<unknown>[] = [];
  const memory = await partyMemory(
    GBL,
    'pixel',
    {
      ...shelf,
      put: (key, party) => {
        const put = shelf.put(key, party);
        puts.push(put);

        return put;
      },
    },
    () => {},
  );

  memory?.keep([METAGROSS, null]);
  await Promise.all(puts);
}

test('knows nothing of a party until it is kept, then the same party however its name and league are typed', async () => {
  const { shelf } = shelved();

  expect(await known(shelf)).toEqual([]);

  await kept(shelf);

  expect(await known(shelf)).toEqual([METAGROSS, null]);
  expect(await known(shelf, { mode: 'gbl', league: ' Ultra', party: 'gbl!' })).toEqual([METAGROSS, null]);
});

test.each<[string, Mode, string]>([
  ['another phone’s', GBL, 'other'],
  ['another league’s', { ...GBL, league: 'master' }, 'pixel'],
  ['another', { ...GBL, party: 'Test 3' }, 'pixel'],
  ['a rechecked', { ...GBL, recheck: true }, 'pixel'],
])('knows nothing of %s party', async (_, mode, serial) => {
  const { shelf } = shelved();
  await kept(shelf);

  expect(await known(shelf, mode, serial)).toEqual([]);
});

test.each<Mode>([
  { mode: 'training', leader: 'spark', league: 'ultra' },
  { mode: 'gbl', league: 'ultra' },
])('remembers nothing for %j, which names no party', async (mode) => {
  expect(await partyMemory(mode, 'pixel', shelved().shelf, () => {})).toBe(undefined);
});

test('passes over whatever on the shelf is no card read', async () => {
  const unread = tried('Metagross');
  const stored = [
    METAGROSS,
    null,
    'Metagross',
    { species: 'Metagross', cp: 2500 },
    unread,
    { ...METAGROSS, cp: '2500' },
  ];
  const shelf: Shelf = { get: () => Promise.resolve(stored), put: () => Promise.resolve() };

  expect(await known(shelf)).toEqual([METAGROSS, null, null, null, null, null]);
  expect(await known({ ...shelf, get: () => Promise.resolve('spoilt') })).toEqual([]);
});

test('goes on where the shelf cannot be read, and tells where it cannot be written', async () => {
  const { dir } = shelved();
  writeFileSync(join(dir, 'file'), '');

  const said: string[] = [];
  const memory = await partyMemory(GBL, 'pixel', partyFiles(join(dir, 'file')), (line) => said.push(line));

  expect(memory?.known).toEqual([]);

  memory?.keep([METAGROSS]);
  await expect
    .poll(() => said)
    .toEqual([expect.stringMatching(/^Party not remembered, so the next run reads it again: /)]);
});

test.each<[string, Tried, boolean]>([
  ['both charged moves', METAGROSS, true],
  ['its second locked', tried('Metagross', { fast: 'Bullet Punch', charged: ['Meteor Mash'], locked: true }), true],
  ['one charged move of two', tried('Metagross', { fast: 'Bullet Punch', charged: ['Meteor Mash'] }), false],
  ['no fast move', tried('Metagross', { fast: null, charged: ['Meteor Mash', 'Earthquake'] }), false],
  ['no species', tried(null, { fast: 'Bullet Punch', charged: ['Meteor Mash', 'Earthquake'] }), false],
  ['no moves', tried('Metagross'), false],
])('counts a card read with %s as whole or not', (_, card, whole) => {
  expect(isWhole(DATA, card)).toBe(whole);
});
