/**
 * PvPoke's rankings read as Pokémon in the game master's terms, over species as PvPoke's game master of 2026-12-29 has
 * them, and `scripts/vend-meta.mts` driven as a subprocess, for the reason `src/event-scripts.test.mts` gives: it
 * commits what it writes to `master` unattended, so what it refuses to write matters as much as what it writes.
 */

import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, onTestFinished, test } from 'vitest';

import type { PvPokeSpecies } from '../core/pvpoke.mts';
import { DATA, GAME_MASTER_FIXTURE } from '../testing/game-master.mts';
import { pvpMetaOf, type Listing } from './pvp-meta.mts';

const species = (
  speciesId: string,
  dex: number,
  [atk = 0, def = 0, hp = 0]: number[],
  types: string[],
  tags: string[] = [],
): PvPokeSpecies => ({ speciesId, dex, released: true, baseStats: { atk, def, hp }, types, tags });

const PVPOKE = {
  pokemon: [
    species('marowak', 105, [144, 186, 155], ['ground', 'none'], ['shadoweligible']),
    species('marowak_alolan_shadow', 105, [144, 186, 155], ['fire', 'ghost'], ['alolan', 'shadow']),
    species('keldeo_ordinary', 647, [260, 192, 209], ['water', 'fighting'], ['mythical', 'untradeable']),
    species('keldeo_resolute', 647, [260, 192, 209], ['water', 'fighting'], ['mythical', 'untradeable']),
    species('jellicent', 593, [159, 178, 225], ['water', 'ghost']),
    species('lugia_shadow', 249, [193, 310, 235], ['psychic', 'flying'], ['legendary', 'shadow']),
    species('mimikyu', 778, [177, 199, 146], ['ghost', 'fairy']),
    species('slowpoke', 79, [109, 98, 207], ['water', 'psychic']),
    species('slowbro_mega', 80, [224, 259, 216], ['water', 'psychic'], ['shadoweligible', 'mega']),
    species('slowking', 199, [177, 180, 216], ['water', 'psychic'], ['shadoweligible']),
    species('mewtwo', 150, [300, 182, 214], ['psychic', 'none'], ['legendary', 'shadoweligible']),
    species('mewtwo_armored', 150, [182, 278, 214], ['psychic', 'none'], ['legendary']),
  ],
};

const ranked = (...ids: string[]) => ids.map((speciesId) => ({ speciesId }));
const listing = (dex: number, form: string | null = null, shadow = false): Listing => ({ dex, form, shadow });

/** What one league's rankings are read as, the whole of them taken. */
const read = (...ids: string[]) => pvpMetaOf(DATA, PVPOKE, { Great: ranked(...ids) }, ids.length);

test.each([
  ['marowak', [listing(105)], 'its types tell it from the Alolan one'],
  ['marowak_alolan_shadow', [listing(105, 'Alola', true)], 'a regional form, and a Shadow'],
  ['keldeo_resolute', [listing(647, 'Resolute')], 'the id settles between forms alike in stats and types'],
  ['jellicent', [listing(593), listing(593, 'Female')], 'and is all of them where it says nothing'],
  ['lugia_shadow', [listing(249, null, true), listing(249, 'S', true)], 'the Apex Lugia among them'],
  ['mimikyu', [listing(778, 'Disguised')], 'less the form it takes only in battle'],
  ['slowpoke', [listing(79)], 'and less its costumes'],
  ['slowking', [listing(199)], 'its dex number tells it from Slowbro, alike in stats and types'],
  ['mewtwo_armored', [listing(150, 'A')], 'but for a costume with stats of its own'],
  ['mewtwo', [listing(150)], 'which the form under it is listed without'],
  ['slowbro_mega', [listing(80)], 'a Mega is the form that takes it, not the Galarian one'],
])('%s is read as %j: %s', (id, listings) => {
  expect(read(id)).toStrictEqual(listings);
});

test('the top of every league is one list, in an order that places changing hands does not move', () => {
  const great = ranked('jellicent', 'marowak', 'mimikyu');
  const listed = [listing(105), listing(593), listing(593, 'Female'), listing(647, 'Ordinary')];

  expect(pvpMetaOf(DATA, PVPOKE, { Great: great, Ultra: ranked('marowak', 'keldeo_ordinary') }, 2)).toStrictEqual(
    listed,
  );
  expect(
    pvpMetaOf(DATA, PVPOKE, { Great: ranked('marowak', 'jellicent'), Ultra: ranked('keldeo_ordinary', 'marowak') }, 2),
  ).toStrictEqual(listed);
});

test('rankings that would leave the meta short are refused, with the reason', () => {
  const great = ranked('marowak', 'jellicent');

  expect(() => pvpMetaOf(DATA, PVPOKE, { Great: great, Ultra: ranked('marowak') }, 2)).toThrow(
    'PvPoke ranks 1 Pokémon in Ultra League, short of the 2 taken',
  );
  expect(() => pvpMetaOf(DATA, PVPOKE, { Great: great }), 'the top 50 unless told otherwise').toThrow('the 50 taken');
  expect(() => read('marowak', 'not_a_species')).toThrow('PvPoke ranks not_a_species, which no form');
  expect(() => pvpMetaOf(DATA, {}, { Great: great }, 2), 'its game master in another layout').toThrow(
    'PvPoke ranks marowak, jellicent, which no form',
  );
});

test.each([
  ['attack', [126, 151, 277]],
  ['defence', [127, 150, 277]],
  ['HP', [127, 151, 276]],
])('a species is no form of the game’s where its %s alone is another', (_stat, stats) => {
  const pokemon = [species('clodsire', 980, stats, ['poison', 'ground'])];

  expect(() => pvpMetaOf(DATA, { pokemon }, { Great: ranked('clodsire') }, 1)).toThrow('PvPoke ranks clodsire, which');
});

/** The vend in a directory of its own, holding an empty list, with every league ranked as `rankings`. */
async function vend(pokemon: PvPokeSpecies[], rankings: unknown) {
  const cwd = mkdtempSync(join(tmpdir(), 'pogo-meta-'));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

  const file = join(cwd, 'src/organise/pvp-meta.json');

  mkdirSync(join(cwd, 'data'));
  mkdirSync(join(cwd, 'src/organise'), { recursive: true });
  copyFileSync(GAME_MASTER_FIXTURE, join(cwd, 'data/game-master.json'));
  writeFileSync(file, '[]');

  const answer = `globalThis.fetch = async (url) =>
    new Response(String(url).endsWith('/gamemaster.json') ? process.env.PVPOKE : process.env.RANKINGS)`;

  const { code, stderr } = await promisify(execFile)(
    process.execPath,
    [
      '--import',
      `data:text/javascript,${encodeURIComponent(answer)}`,
      join(import.meta.dirname, '../../scripts/vend-meta.mts'),
    ],
    { cwd, env: { ...process.env, PVPOKE: JSON.stringify({ pokemon }), RANKINGS: JSON.stringify(rankings) } },
  ).then(
    (ran) => ({ code: 0, stderr: ran.stderr }),
    (error: { code: number; stderr: string }) => error,
  );

  return { code, stderr, written: JSON.parse(readFileSync(file, 'utf8')) as Listing[] };
}

test('the vend writes the top 50 of each league, and writes nothing over a download it refuses', async () => {
  // The first 60 species with one form alone, as PvPoke would have them.
  const pokemon = DATA.forms
    .filter(({ dex }) => DATA.forms.filter((form) => form.dex === dex).length === 1)
    .slice(0, 60)
    .map(({ dex, attack, defense, stamina, types }) =>
      species(
        `species_${dex}`,
        dex,
        [attack, defense, stamina],
        types.map((type) => type.toLowerCase()),
      ),
    );
  const rankings = pokemon.map(({ speciesId }) => ({ speciesId }));

  const vended = await vend(pokemon, rankings);

  expect(vended.code, vended.stderr).toBe(0);
  expect(vended.written).toStrictEqual(pokemon.slice(0, 50).map(({ dex }) => listing(dex)));

  const refused = await vend(pokemon, rankings.slice(0, 49));

  expect(refused.code).not.toBe(0);
  expect(refused.stderr).toContain('PvPoke ranks 49 Pokémon in Great League, short of the 50 taken');
  expect(refused.written).toStrictEqual([]);
});
