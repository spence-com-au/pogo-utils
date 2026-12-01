/**
 * What `pnpm inventory dex` records off an entry with several forms, each read by selecting its tile, on the phone
 * `test-pokedex.mts` models.
 */

import { direction, harness, SLOW } from './node/test-phone.mts';
import { linesIn, Pokedex } from './node/test-pokedex.mts';
import { describe, expect, test } from 'vitest';

describe('dex', () => {
  /**
   * Meowth's entry, which opens on the plain form with the Alolan and Galarian forms beside it, all three registered.
   * The plain form is read as the entry opens, down to the walk's last frame, its `SEE ALL` being on no screenshot, and
   * that leaves the PURIFIED tile at the foot of its tab out of the line. Each of the others is read off the screenshot
   * a tap on its tile brings up, after a swipe on to the next entry and back to be at the top of this one again; the
   * first swipe on is made to carry the phone one entry too far, a second swipe back finding the way to Meowth's.
   */
  test('records every form of a species, selecting each in turn', { timeout: SLOW }, async (context) => {
    const phone = new Pokedex([['meowth-plain'], ['tauros-0'], ['ekans-0']]);
    const icons = ['pm52.icon.png', 'pm52.fALOLA.icon.png', 'pm52.fGALARIAN.icon.png'];
    const { cwd, inventory } = await harness(context, phone, ['Meowth', 'Tauros', 'Ekans'], icons);

    phone.skips = 1;

    const { stderr } = await inventory('dex', '--from', '1', '--to', '52');

    expect(stderr).toContain('Wrote 1 species to pokedex.jsonl');
    expect(linesIn(cwd)).toStrictEqual([
      {
        dex: 52,
        species: 'Meowth',
        caught: true,
        genders: { male: true, female: true },
        forms: [
          {
            form: null,
            caught: true,
            shiny: true,
            perfect: false,
            lucky: true,
            xxl: false,
            xxs: true,
            gmax: false,
            shadow: false,
          },
          { form: 'Alola', caught: true, shiny: false },
          { form: 'Galarian', caught: true, shiny: false },
        ],
        costumes: [],
        notes: [],
      },
    ]);

    expect(
      phone.calls
        .filter((call) => call.startsWith('shell input swipe '))
        .map((call) => direction(call.split(' ').slice(3).map(Number)))
        .filter((way) => way !== 'up'),
      'back twice from the entry it opened on, then on and back for each later form, the first with a second back',
    ).toStrictEqual(['right', 'right', 'left', 'right', 'right', 'left', 'right']);
  });
});
