// "Which of my duplicates is the best one to keep?" The cards show no IVs or level and Sort has no order by either, so
// each Pokémon has to be opened in turn. Exits 1 while neither is there, 0 once one is, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/same-3000.json`, blockImages: true });
  s.page.setDefaultTimeout(8000);
  await s.search('magikarp & cp-60');
  await s.page.waitForTimeout(400);

  const heading = (await s.page.locator('#resultsLabel').innerText()).replace(/\s+/g, ' ');
  const card = (await s.page.locator('.results ul.mons li').first().innerText()).replace(/\s+/g, ' ');

  await s.page.locator('.add-key').tap();
  await s.page.waitForTimeout(300);

  const orders = (await s.page.locator('#sortOrders').innerText()).replace(/\s+/g, ' ');

  await s.shot('journeys-no-iv-order');
  console.log(`${heading}. A card says: "${card}". ${orders}`);
  console.log('Want: IVs or level on the card, or an order by them.');
  process.exitCode = /\bIVs?\b|level|appraisal/i.test(`${card} ${orders}`) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
