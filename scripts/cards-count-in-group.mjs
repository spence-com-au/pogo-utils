// Sort groups by Count and open one. The Sort pill still says Count, over the cards of a single group, and pressing it
// turns its arrow and moves nothing. Exits 1 while it does, 0 once the pill is gone there or does something, 2 if a step
// could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search?g=species&o=count', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  s.page.setDefaultTimeout(8000);
  await s.page.waitForSelector('ul.mons > li .count');
  await s.page.locator('ul.mons:not([hidden]) > li button').first().click();
  await s.page.waitForTimeout(400);

  const look = () =>
    s.page.evaluate(() => ({
      heading: document.querySelector('#resultsLabel').textContent.replace(/\s+/g, ' ').trim(),
      sort: [...document.querySelectorAll('.sort-key .turn')].map((pill) => pill.innerText.replace(/\s+/g, ' ').trim()).join(', '),
      cards: [...document.querySelectorAll('ul.mons:not([hidden]) > li .cp')].map((cp) => cp.textContent.replace(/\D/g, '')).join(' '),
    }));
  const before = await look();

  if (!/Pokémon$/.test(before.heading)) {
    throw new Error(`no group opened: ${before.heading}`);
  }

  const pill = s.page.locator('.sort-key .turn', { hasText: 'Count' });
  const shown = (await pill.count()) > 0;

  if (shown) {
    await pill.first().click();
    await s.page.waitForTimeout(400);
  }

  const after = await look();

  await s.shot('cards-count-in-group');
  console.log(`In the group (${before.heading}): sorted by ${before.sort}, CP ${before.cards}`);
  console.log(`After pressing Count: sorted by ${after.sort}, CP ${after.cards}`);
  console.log(shown && after.cards === before.cards ? 'The pill turned and nothing moved.' : 'No Count pill that does nothing.');
  process.exitCode = shown && after.cards === before.cards ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
