/**
 * The meta against a slice of PvPoke at pvpoke/pvpoke@38f7032: its formats whole, and of Great League's rankings the
 * four Marowak, Medicham, Registeel and Galarian Stunfisk, with the species and moves they name out of its game master.
 */

import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import type { Download } from '../../core/fetch-ok.mts';
import type { PvPokeData, Ranking } from '../../core/pvpoke.mts';
import { formatOf, loadMeta, movesetsOf } from './meta.mts';
import { DATA } from '../../testing/game-master.mts';

const PVPOKE = JSON.parse(readFileSync(new URL('fixtures/pvpoke.json', import.meta.url), 'utf8')) as PvPokeData & {
  rankings: Ranking[];
};

test.each<[string, { cup: string; cp: number } | null, string]>([
  ['great', { cup: 'all', cp: 1500 }, 'an open league by its name'],
  ['ultra league', { cup: 'all', cp: 2500 }, 'or its title'],
  ['m', { cup: 'all', cp: 10000 }, 'or the start of it, as `--league` takes it'],
  ['fantasy', { cup: 'fantasy', cp: 1500 }, 'a cup by the start of its title'],
  ['Fantasy Cup: Great League Edition', { cup: 'fantasy', cp: 1500 }, 'or by a title holding all of its own'],
  ['master league: mega', { cup: 'mega', cp: 10000 }, 'in any order: PvPoke’s Mega Master League'],
  ['master league mega edition', { cup: 'mega', cp: 10000 }, 'the card `master` taps while Mega Edition is on'],
  ['little cup', { cup: 'little', cp: 500 }, 'Little Cup, rather than an open Little League'],
  ['great league remix', { cup: 'all', cp: 1500 }, 'a cup PvPoke does not list, by its league'],
  ['retro cup', null, 'nothing to go on'],
  ['', null, 'nothing at all'],
])('%j is ranked as %o: %s', (league, format) => {
  expect(formatOf(league, PVPOKE.formats)).toStrictEqual(format);
});

test('a species allows for every move PvPoke’s simulations use at least a fifth as often as the most used', () => {
  const movesets = movesetsOf(DATA, PVPOKE.rankings, PVPOKE);

  expect(movesets.get('Medicham')).toStrictEqual({
    fast: 'Psycho Cut',
    fastMoves: ['Psycho Cut', 'Counter'],
    chargedMoves: ['Dynamic Punch', 'Ice Punch', 'Psychic', 'Power-Up Punch'],
  });
  expect(movesets.get('Registeel')?.fast, 'PvPoke’s Lock On is the game’s Lock-On').toBe('Lock-On');
  expect(movesets.get('Stunfisk')?.chargedMoves, 'Galarian Stunfisk is what the HUD calls Stunfisk').toStrictEqual([
    'Rock Slide',
    'Earthquake',
    'Muddy Water',
    'Flash Cannon',
  ]);
});

test('the forms of a species are one moveset, recommended by the one ranked highest', () => {
  const marowak = movesetsOf(DATA, PVPOKE.rankings, PVPOKE).get('Marowak');

  expect(marowak?.fast, 'the Kantonian, ranked above the Alolan’s Fire Spin').toBe('Mud-Slap');
  expect(marowak?.fastMoves).toStrictEqual(['Mud-Slap', 'Rock Smash', 'Hex', 'Fire Spin']);
  expect(marowak?.chargedMoves, 'the Kantonian’s Return at 19.5% left out, the Alolan’s at 25.7% kept').toStrictEqual([
    'Bone Club',
    'Rock Slide',
    'Earthquake',
    'Shadow Bone',
    'Flame Wheel',
    'Shadow Ball',
    'Return',
  ]);
});

test('a variant is the move the screen prints, and what the game master lacks goes without', () => {
  // Medicham is left out rather than counted by Ice Punch, the one of its moves the game master has.
  const rankings: Ranking[] = [
    {
      speciesId: 'registeel',
      moves: {
        fastMoves: [{ moveId: 'HIDDEN_POWER_BUG', uses: 10 }],
        chargedMoves: [
          { moveId: 'FLASH_CANNON', uses: 10 },
          { moveId: 'NOT_A_MOVE', uses: 10 },
        ],
      },
      moveset: ['HIDDEN_POWER_BUG', 'FLASH_CANNON', 'NOT_A_MOVE'],
    },
    { speciesId: 'not_a_species', moves: { fastMoves: [], chargedMoves: [] }, moveset: ['LOCK_ON'] },
    {
      speciesId: 'medicham',
      moves: { fastMoves: [{ moveId: 'NOT_A_MOVE', uses: 10 }], chargedMoves: [{ moveId: 'ICE_PUNCH', uses: 10 }] },
      moveset: ['NOT_A_MOVE', 'ICE_PUNCH'],
    },
  ];
  const pvpoke = { ...PVPOKE, moves: [...PVPOKE.moves, { moveId: 'NOT_A_MOVE', name: 'Not A Move' }] };

  expect([...movesetsOf(DATA, rankings, pvpoke)]).toStrictEqual([
    ['Registeel', { fast: 'Hidden Power', fastMoves: ['Hidden Power'], chargedMoves: ['Flash Cannon'] }],
  ]);
});

/**
 * PvPoke ranks Mega Mewtwo Y as `mewtwo_mega_y`, of Mewtwo's dex, and tags it `mega`: its stats, as PvPoke's game
 * master had them on 2026-11-10, are what tell it from Mega Mewtwo X and Mewtwo.
 */
test('a Mega is a moveset of its own, told by its stats from the rest of its dex', () => {
  const ranking = (speciesId: string, chargedMoves: string[]): Ranking => ({
    speciesId,
    moves: {
      fastMoves: [{ moveId: 'PSYCHO_CUT', uses: 10 }],
      chargedMoves: chargedMoves.map((moveId) => ({ moveId, uses: 10 })),
    },
    moveset: ['PSYCHO_CUT', ...chargedMoves],
  });
  const pvpoke: PvPokeData = {
    formats: [],
    pokemon: [
      {
        speciesId: 'mewtwo',
        dex: 150,
        released: true,
        tags: ['legendary'],
        baseStats: { atk: 300, def: 182, hp: 214 },
      },
      {
        speciesId: 'mewtwo_mega_x',
        dex: 150,
        released: true,
        tags: ['mega'],
        baseStats: { atk: 399, def: 215, hp: 228 },
      },
      {
        speciesId: 'mewtwo_mega_y',
        dex: 150,
        released: true,
        tags: ['legendary', 'mega'],
        baseStats: { atk: 413, def: 223, hp: 228 },
      },
    ],
    moves: [
      { moveId: 'PSYCHO_CUT', name: 'Psycho Cut' },
      { moveId: 'PSYSTRIKE', name: 'Psystrike' },
      { moveId: 'SHADOW_BALL', name: 'Shadow Ball' },
      { moveId: 'FUTURE_SIGHT_PLUS', name: 'Future Sight+' },
    ],
  };
  const movesets = movesetsOf(
    DATA,
    [ranking('mewtwo_mega_y', ['PSYSTRIKE', 'FUTURE_SIGHT_PLUS']), ranking('mewtwo', ['PSYSTRIKE', 'SHADOW_BALL'])],
    pvpoke,
  );

  expect(movesets.get('Mega Mewtwo Y')?.chargedMoves).toStrictEqual(['Psystrike', 'Future Sight+']);
  expect(movesets.get('Mewtwo')?.chargedMoves).toStrictEqual(['Psystrike', 'Shadow Ball']);
});

/** PvPoke's files by the name `pnpm battle` caches each under, a file not among them answering as a 404. */
const served: Record<string, unknown> = {
  'pvpoke-gamemaster.json': PVPOKE,
  'pvpoke-fantasy-1500.json': PVPOKE.rankings,
  'pvpoke-all-10000.json': PVPOKE.rankings,
};

const download: Download = async (file, url, decode) => {
  if (!(file in served)) {
    throw new Error(`${url}: 404 Not Found`);
  }

  return decode(new TextEncoder().encode(JSON.stringify(served[file])));
};

test('the meta is read as the league’s rankings and PvPoke’s game master', async () => {
  const warn = vi.fn();
  const fantasy = await loadMeta(download, DATA, 'fantasy cup', warn);

  expect(fantasy && { cup: fantasy.cup, cap: fantasy.cap, species: [...fantasy.movesets.keys()] }).toStrictEqual({
    cup: 'fantasy',
    cap: 1500,
    species: ['Marowak', 'Medicham', 'Registeel', 'Stunfisk'],
  });
  expect((await loadMeta(download, DATA, 'master', warn))?.cap, 'Master League has no cap').toBe(null);
  expect(await loadMeta(download, DATA, 'retro cup', warn), 'every move allowed for').toBe(null);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('PvPoke ranks nothing called retro cup'));
});

test('rankings that cannot be had allow for every move rather than stopping the run', async () => {
  const warn = vi.fn();

  expect(await loadMeta(download, DATA, 'great', warn)).toBe(null);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('rankings-1500.json: 404 Not Found'));
});

test.each([
  { cup: '../../x', cp: 1500 },
  { cup: 'fantasy', cp: '../1500' },
])('a format naming a path outside the cache, $cup and $cp, is never downloaded', async (format) => {
  const pvpoke = { ...PVPOKE, formats: [{ title: 'Fantasy Cup', ...format }] };
  const files: string[] = [];

  const tampered: Download = async (file, url, decode) => {
    files.push(file);

    return decode(new TextEncoder().encode(JSON.stringify(file === 'pvpoke-gamemaster.json' ? pvpoke : [])));
  };

  expect(await loadMeta(tampered, DATA, 'fantasy cup', () => {})).toBe(null);
  expect(files).toStrictEqual(['pvpoke-gamemaster.json']);
});
