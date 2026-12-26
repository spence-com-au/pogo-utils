// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// A reader who has marked the last missing XXL gets "0 / 0" and "No species match those filters", as after a mistyped
// name, rather than being told that nothing is missing.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex?m=xxl&g=1&f=hunt-xxl', blockImages: true });

  const { page } = s;

  // All of Kanto but the last is marked already; the last is marked by hand.
  await page.evaluate(() =>
    localStorage.setItem('pogo-utils:pokedex:marks:xxl', JSON.stringify(Array.from({ length: 150 }, (_, i) => String(i + 1)))),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Mark what you have' }).tap();

  const tiles = page.locator('.grid > li:not([hidden]) .tile');
  const before = await tiles.count();

  await tiles.first().tap();
  await page.waitForTimeout(700);

  const count = (await page.locator('.dexhead .count').innerText()).replace(/\s+/g, ' ');
  const said = (await page.locator('.nomatch').innerText()).replace(/\s+/g, ' ').trim();

  await s.shot('pokedex-nothing-missing-says-no-match');
  console.log(`Missing XXL in Kanto before the press: ${before}. After it: "${count}" and "${said}"`);
  console.log('Wanted: words to the effect that every XXL in Kanto is marked.');

  if (before !== 1) {
    throw new Error('expected one species left');
  }

  process.exitCode = /No species match those filters/.test(said) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
