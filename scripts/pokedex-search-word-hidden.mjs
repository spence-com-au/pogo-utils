// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// A search typed on the Pokédex stays on after its sheet closes, and through a trip to another tab, but the page never
// says what it is. A reader who comes back finds most of the Pokédex gone and only a dot on a button to say why.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex' });

  const { page } = s;

  await page.getByRole('button', { name: 'Search and filter' }).tap();
  await page.locator('dialog[open] input[type="search"]').fill('char');
  await page.waitForTimeout(300);
  await page.locator('dialog[open]').getByRole('button', { name: 'Done' }).tap();

  // Off to another page and back by the tab.
  await page.locator('nav a[href*="events"]').first().tap();
  await page.waitForTimeout(600);
  await page.locator('nav a[href*="pokedex"]').first().tap();
  await page.locator('.dexhead .count').waitFor();
  await page.waitForTimeout(2500);

  const seen = await page.evaluate(() => {
    const words = [];

    for (const one of document.querySelectorAll('.dexroot *')) {
      if (one.closest('dialog, .sr, [hidden], .grid') || one.children.length > 0 || one.getClientRects().length === 0) {
        continue;
      }

      if (one.textContent.trim() !== '') {
        words.push(one.textContent.trim());
      }
    }

    return words.join(' | ');
  });
  const tiles = await page.locator('.grid > li:not([hidden]) .tile').count();
  const button = await page.locator('.round.search').getAttribute('aria-label');

  await s.shot('pokedex-search-word-hidden');
  console.log(`Back on the Pokédex: ${tiles} of 1,025 tiles, address ${await page.evaluate(() => location.hash)}`);
  console.log(`What the page says: ${seen.slice(0, 260)}`);
  console.log(`The search button, to a screen reader: ${button}`);
  console.log('Wanted: the word searched, "char", somewhere on the page.');

  if (tiles > 100) {
    throw new Error('the search did not stay on');
  }

  process.exitCode = /char\b/i.test(seen) || /char\b/i.test(button) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
