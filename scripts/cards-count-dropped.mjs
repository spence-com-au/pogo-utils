// Sort groups by Count, then change what they are grouped by: untick Species, tick Family. The Count sort is gone and
// the groups are in Recent order. Ticking the new field before unticking the old one keeps it. Exits 1 while the order
// is lost, 0 once it is kept, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  s.page.setDefaultTimeout(8000);
  await s.page.waitForSelector('ul.mons > li');

  const tick = (field) => s.page.locator('#groupFields label', { hasText: field }).click();
  const look = () =>
    s.page.evaluate(() => ({
      sort: [...document.querySelectorAll('.sort-key .turn')].map((pill) => pill.innerText.replace(/\s+/g, ' ').trim()).join(', '),
      counts: [...document.querySelectorAll('ul.mons:not([hidden]) > li .count')].slice(0, 9).map((badge) => badge.textContent.trim()).join(' '),
      heading: document.querySelector('#resultsLabel').textContent.replace(/\s+/g, ' ').trim(),
    }));

  await s.page.locator('.group-by').click();
  await tick('Species');
  await s.page.keyboard.press('Escape');
  await s.page.locator('.add-key').click();
  await s.page.locator('#sortOrders button', { hasText: 'Count' }).click();
  await s.page.waitForTimeout(400);

  const before = await look();

  if (!/Count/.test(before.sort)) {
    throw new Error(`Count was not picked: ${JSON.stringify(before)}`);
  }

  await s.page.locator('.group-by').click();
  await tick('Species');
  await s.page.waitForTimeout(250);
  await tick('Family');
  await s.page.waitForTimeout(400);
  await s.page.keyboard.press('Escape');
  await s.page.waitForTimeout(300);

  const after = await look();

  await s.shot('cards-count-dropped');
  console.log(`By species: sorted by ${before.sort}; counts ${before.counts}`);
  console.log(`By family, after unticking Species first: sorted by ${after.sort}; counts ${after.counts} (want still by Count)`);
  process.exitCode = /Count/.test(after.sort) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
