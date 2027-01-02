/**
 * Lists what the vended game data leaves for a person to fill in: the pictures upstream does not have and the names the
 * site can only give as the game's own code. No vend reports these, since each passes with them missing.
 *
 * Reads the checkout alone, so it says what the site has rather than what upstream has. `SKILL.md` and the files beside
 * it say what to do about each list.
 *
 * Usage, from the repository root:
 *
 *   node .claude/skills/refresh-game-data/scripts/find-gaps.mts
 *     Print each list, with a count.
 *
 * `--help` or `-h` prints this.
 */

import type { GameData } from '../../../../src/core/game-master.mts';
import { flagsOf, reportFailure } from '../../../../src/core/node/flags.mts';
import { GAME_MASTER } from '../../../../src/generated.ts';
import { backgroundArt, STILLS } from '../../../../src/pokedex/icons.ts';
import POKEMON from '../../../../src/pokemon/pokedex.ts';
import { existsSync, readFileSync } from 'node:fs';

flagsOf(import.meta.url);
reportFailure();

const COSTUMES = 'src/pokemon/costumes.ts';

const data = JSON.parse(readFileSync(GAME_MASTER, 'utf8')) as GameData;

const backgrounds = Object.entries(data.backgroundImages).map(([number, image]) => {
  const effect = data.backgroundEffects[Number(number)] ?? null;
  const art = backgroundArt(image, effect);

  return {
    image,
    effect,
    name: data.backgroundNames[Number(number)] ?? '',
    dark: art === null,
    drawn: art !== null && existsSync(decodeURIComponent(art)),
    line: `${number} ${data.backgroundNames[Number(number)]}: ${[image, effect].filter(Boolean).join(' under ')}`,
  };
});

const shared = (picture: string) => backgrounds.filter(({ image }) => image === picture).length > 1;

const costumes = [
  ...data.forms.flatMap(({ costume, species, form, icon }) => (costume && form ? [{ species, name: form, icon }] : [])),
  ...data.costumeIcons.map(({ dex, name, icon }) => ({
    species: data.forms.find((form) => form.dex === dex)?.species ?? String(dex),
    name,
    icon,
  })),
];

// Read as text rather than imported, since it names the modules it imports as a browser has them, which Node cannot
// resolve.
const titles = readFileSync(COSTUMES, 'utf8');

const pictured = new Set([
  ...data.forms.flatMap(({ dex, icon }) => (icon === null ? [] : [dex])),
  ...Object.keys(data.speciesIcons).map(Number),
]);

const gaps: Record<string, string[]> = {
  'Backgrounds whose picture `pogo_assets` lacks': backgrounds
    .filter(({ dark, drawn }) => !dark && !drawn)
    .map(({ line }) => line),

  'Backgrounds too dark to draw, with no still': backgrounds.filter(({ dark }) => dark).map(({ line }) => line),

  'Backgrounds drawn without the effect the game plays over them': backgrounds
    .filter(({ drawn, effect }) => drawn && effect !== null && !(effect in STILLS))
    .map(({ line }) => line),

  // A picture several backgrounds share, or one that is numbered itself, says no more than the name does. A season with
  // no title is a number too, with a month or without: `Season 24 2026`, where one with a title is `Season 17 Dual
  // Destiny 2025`.
  'Backgrounds named by a number, whose picture or effect says more': backgrounds
    .filter(
      ({ name, image }) =>
        /(^| )\d{1,2}( [A-Z][a-z]{2})?( 20\d\d)?$/.test(name) && !/_\d{1,2}$/.test(image) && !shared(image),
    )
    .map(({ line }) => line),

  'Species in the game with no picture': Object.values(POKEMON)
    .filter(({ dex, released }) => released && !pictured.has(dex))
    .map(String),

  'Megas with no picture': data.megas.filter(({ icon }) => icon === null).map(({ species }) => species),

  'Costumes with no picture': costumes
    .filter(({ icon }) => icon === null)
    .map(({ species, name }) => `${species}: ${name}`),

  // `Gotour 2027 A 02` ends in a code, where `Flying 01` ends in a number that at least counts them.
  [`Costumes named by a code, with no title in ${COSTUMES}`]: costumes
    .filter(({ name }) => /(^| )[A-Z]\d?( \d+)?$/.test(name) && !titles.includes(`'${name}'`))
    .map(({ species, name }) => `${species}: ${name}`),
};

for (const [gap, found] of Object.entries(gaps)) {
  console.log(`${gap}: ${found.length}`);

  for (const line of found) {
    console.log(`  ${line}`);
  }
}
