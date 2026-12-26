// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// "Missing shiny" lists a species while any form of its shiny is missing, but draws it as had once one form is: in
// colour, counted as registered, and with nothing saying how many forms are left.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex?m=shiny&n=201' });

  const { page } = s;

  // One of Unown's 28 letters is had.
  await page.locator('dialog.detail .chip', { hasText: 'Unown (A)' }).click();
  await page.locator('dialog.detail .close').click();
  await s.go('pokedex?m=shiny&f=hunt-shiny&q=unown');

  const tile = page.locator('.grid > li:not([hidden]) .tile');

  await tile.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(1500);

  const count = (await page.locator('.dexhead .count').innerText()).replace(/\s+/g, ' ');
  const words = (await tile.innerText()).replace(/\s+/g, ' ').trim();
  const label = await tile.getAttribute('aria-label');
  const caught = !(await tile.getAttribute('class')).split(' ').includes('empty');

  await s.shot('pokedex-missing-drawn-as-had');
  console.log(`Missing shiny, Unown with 27 of its 28 letters missing. The card: "${count}"`);
  console.log(`Its tile reads "${words}", is labelled "${label}" and is drawn ${caught ? 'as registered' : 'as missing'}`);
  console.log('Wanted: something on the tile that says forms are missing, such as 1/28.');

  process.exitCode = caught && !/1\s*\/\s*28|27|missing/i.test(`${words} ${label}`) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
