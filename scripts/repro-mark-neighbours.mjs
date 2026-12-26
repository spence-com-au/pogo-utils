// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// With Missing XXL on, a press in "Mark what you have" takes the tile away and moves every later one back a place. Two
// neighbours pressed one after the other, half a second apart, then mark the first and the one after the second, and a
// double tap on one tile marks two species.
import { open } from '../harness/h.mjs';

const TRIES = [
  { label: 'Bulbasaur, then half a second later Ivysaur', presses: ['0001', '0002'], gap: 500, allowed: ['1', '2'] },
  { label: 'a double tap on Ivysaur', presses: ['0002', '0002'], gap: 150, allowed: ['2'] },
];

let wrong = 0;
let s;

try {
  for (const { label, presses, gap, allowed } of TRIES) {
    s = await open({ size: 'phone', route: 'pokedex?m=xxl&f=hunt-xxl' });

    const { page } = s;

    await page.getByRole('button', { name: 'Mark what you have' }).click();
    await page.waitForTimeout(700);

    // Where each tile stands as the reader looks, before the first press.
    const places = [];

    for (const number of presses) {
      const box = await page.locator(`.grid > li:not([hidden]) .tile[aria-label^="${number}"]`).boundingBox();

      places.push([box.x + box.width / 2, box.y + box.height / 2]);
    }

    for (const place of places) {
      await page.touchscreen.tap(...place);
      await page.waitForTimeout(gap);
    }

    const marked = await page.evaluate(() => JSON.parse(localStorage.getItem('pogo-utils:pokedex:marks:xxl') ?? '[]'));
    const slipped = marked.filter((key) => !allowed.includes(key));

    console.log(`${label}: marked ${marked.join(' and ')} (want none but ${allowed.join(' and ')})`);

    // A second tap that takes the mark off again would be fair, but the first of two neighbours has to be marked.
    if (marked.length === 0 && presses[0] !== presses[1]) {
      throw new Error('nothing was marked');
    }

    wrong += slipped.length;

    if (label.startsWith('Bulbasaur')) {
      await s.shot('verify-pokedex-mark-neighbours');
    }

    await s.close();
    s = undefined;
  }

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
