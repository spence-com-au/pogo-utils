/**
 * The page's loading end to end, against a `fetch` serving a game master of one form and one type: that each piece is
 * asked of the address the site publishes it under or upstream serves it from, and arrives as `run` takes it. Written
 * out rather than read off the vended files, which this project cannot open — its `types` leave out `@types/node`, and
 * with it `node:fs` — and which `assets.test.mts` holds to the icons and the game master instead.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { GAME_MASTER, SILHOUETTES } from '../generated.js';
import { typeIcon } from '../pokemon/pogo-assets.js';
import { encodeSilhouettes } from '../tools/battle/assets.mts';
import { GRID } from '../tools/battle/party.mts';
import { encodePng } from '../core/png.mts';
import { loadBattle, metaOf } from './load.js';

const SILHOUETTE = new Uint8Array(GRID * GRID).map((_, at) => at % 3 && 1);
const WATER = { width: 2, height: 1, data: new Uint8Array([0, 0, 255, 255, 255, 255, 255, 255]) };

/** What each address answers; anything else is a 404. */
const SERVED: Record<string, string | Uint8Array<ArrayBuffer>> = {
  [GAME_MASTER]: JSON.stringify({
    forms: [{ icon: 'pm7.icon.png', species: 'Squirtle' }],
    types: ['Water'],
    combat: {},
  }),
  [SILHOUETTES]: JSON.stringify(
    encodeSilhouettes(new Map([['pm7.icon.png', { species: 'Squirtle', silhouette: SILHOUETTE }]])),
  ),
  [typeIcon('Water')]: encodePng(WATER).slice(),
  'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/gamemaster.json': JSON.stringify({
    formats: [{ title: 'Fantasy Cup', cup: 'fantasy', cp: 1500 }],
    pokemon: [],
    moves: [],
  }),
  'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/fantasy/overall/rankings-1500.json': '[]',
  'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-1500.json': '[]',
};

/** Every address asked of, in order, and every line warned of. */
let fetched: string[];
let warned: string[];

const warn = (line: string) => warned.push(line);

beforeEach(() => {
  fetched = [];
  warned = [];
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);

    return url in SERVED ? new Response(SERVED[url]) : new Response(null, { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a GO Battle League run loads the game master, the silhouettes, the type icons and the league’s meta', async () => {
  const { data, icons, typeIcons, meta } = await loadBattle('fantasy', warn);

  expect(data.types).toStrictEqual(['Water']);
  expect(icons).toStrictEqual([{ species: 'Squirtle', silhouette: SILHOUETTE }]);
  expect(typeIcons).toStrictEqual({ Water: WATER });
  expect(meta && { cup: meta.cup, cap: meta.cap }).toStrictEqual({ cup: 'fantasy', cap: 1500 });
});

test('a league PvPoke ranks nothing for loads all the same, with no meta, and is warned of', async () => {
  expect((await loadBattle('ulta', warn)).meta).toBe(null);
  expect(warned).toStrictEqual(['  PvPoke ranks nothing called ulta; every move its species can hold is allowed for']);
});

test('Training loads no meta, allowing for every move', async () => {
  expect((await loadBattle(null, warn)).meta).toBe(null);
});

test('a league card tapped fetches nothing the page loaded for `--league`, and only another cup’s rankings', async () => {
  const { data, pvpoke } = await loadBattle('fantasy', warn);
  const tapped = metaOf(data, structuredClone(pvpoke));
  fetched = [];

  const fantasy = await tapped('Fantasy Cup: Great League Edition', warn);
  const great = await tapped('Great League', warn);

  expect(fantasy && { cup: fantasy.cup, cap: fantasy.cap }).toStrictEqual({ cup: 'fantasy', cap: 1500 });
  expect(great && { cup: great.cup, cap: great.cap }).toStrictEqual({ cup: 'all', cap: 1500 });
  expect(fetched).toStrictEqual([
    'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/rankings/all/overall/rankings-1500.json',
  ]);
  expect(warned).toStrictEqual([]);
});

test.each([
  ['the game master', 'gamemaster.json', []],
  ['the rankings', 'rankings/fantasy/overall/rankings-1500.json', ['gamemaster.json']],
])(
  'a body of PvPoke’s %s that will not decode is named by its URL and kept for no later tap',
  async (_what, file, keptFiles) => {
    const { data } = await loadBattle(null, warn);
    const upstream = 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data';
    const pvpoke = new Map<string, Uint8Array>();
    vi.stubGlobal('fetch', async (url: string) =>
      url === `${upstream}/${file}` ? new Response('not JSON') : new Response(SERVED[url]),
    );

    expect(await metaOf(data, pvpoke)('Fantasy Cup: Great League Edition', warn)).toBe(null);
    expect(warned).toHaveLength(1);
    expect(warned[0]).toContain(`${upstream}/${file}: `);
    expect([...pvpoke.keys()]).toStrictEqual(keptFiles.map((kept) => `${upstream}/${kept}`));
  },
);
