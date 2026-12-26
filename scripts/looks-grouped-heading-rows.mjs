// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Presses All Pokémon, the first filter on Search, which groups by several fields, then opens the first group. Buttons
// that would fit beside each other must not each take a line of their own above the cards.
import { open, SYN } from '../harness/h.mjs';

let s;
let wasted = 0;

try {
  for (const size of ['desktop', 'phone']) {
    s = await open({ size, route: 'search', exportFile: process.argv[2] ?? `${SYN}/casual-300.json` });
    const { page } = s;
    page.setDefaultTimeout(6000);
    await page.waitForTimeout(1200);
    await page.locator('.label button.fold').first().click();
    await page.locator('.filters .saved button:not(.grip):not(.drop)', { hasText: 'All Pokémon' }).first().click();
    await page.waitForTimeout(600);
    await page.locator('.label button.fold').first().click();
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(400);

    const measure = () =>
      page.evaluate(() => {
        const at = (node) => node?.getBoundingClientRect();
        const [group, sort, room] = ['.group-by', '.sorting', '.arrange'].map((one) => at(document.querySelector(one)));
        const [back, copy] = [...document.querySelectorAll('.results .back')].map(at);
        const results = at(document.querySelector('.results-head'));
        const fits = (a, b, width) => a.width + 8 + b.width <= width + 1;
        return {
          heading: document.querySelector('.results h2').textContent,
          card: Math.round(at(document.querySelector('.mons .mon')).top),
          empty: Math.round(results.right - group.right),
          head: { apart: Math.abs(group.top - sort.top) > 10, fits: fits(group, sort, results.width), needs: Math.round(sort.width), uncut: Math.round(at(document.querySelector('.grouping')).width), button: Math.round(group.width), room: Math.round(room.width) },
          ways: copy === undefined ? null : { apart: Math.abs(back.top - copy.top) > 10, fits: fits(back, copy, results.width) },
          window: innerHeight,
        };
      });
    const groups = await measure();
    await s.shot(`looks-grouped-heading-${size}-1`);
    await page.locator('.mons .mon').first().click();
    await page.waitForTimeout(500);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(300);
    const group = await measure();
    await s.shot(`looks-grouped-heading-${size}-2`);

    console.log(`${size}: "${groups.heading}"`);
    console.log(
      `  Group's button is ${groups.head.button} px wide with ${groups.empty} px empty beside it. Sort needs ${groups.head.needs} px, and is ` +
        `${groups.head.apart ? 'on a line of its own' : 'beside it'}. (Group's place is kept ${groups.head.uncut} px wide.)`,
    );
    console.log(`  In "${group.heading}", All groups and Copy a search for these ${group.ways === null ? 'are not both there' : `${group.ways.fits ? 'would fit on one line' : 'need two lines'} and are on ${group.ways.apart ? 'two' : 'one'}`}.`);
    console.log(`  The first card starts ${groups.card} px down the groups and ${group.card} px down an open group, in a window of ${group.window}.`);
    wasted += (groups.head.apart && groups.head.fits ? 1 : 0) + (group.ways?.apart && group.ways.fits ? 1 : 0);
    await s.close();
    s = undefined;
  }

  console.log(`Lines taken by buttons that fit on the line above: ${wasted} (want 0)`);
  process.exitCode = wasted === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
