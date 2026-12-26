// The Calendar's answer to a search with nothing in the month on show. It offers the next month with a match, and only
// looks ahead: a match in an earlier month is not mentioned, and a search that matches nothing at all gets the same
// words, "No match this month." over a button to the month after.
// The way in is a common one: search, follow "Next match" to February, then search for something else.
// Exits 1 while an earlier match goes unmentioned, 0 once it is, 2 if a step fails.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'events', now: '2026-12-26T10:35:00+11:00', blockImages: true });
  const { page } = s;
  await page.locator('article.card').first().waitFor();
  const box = page.locator('input[type=search]');
  const words = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ').trim();
  const search = async (typed) => {
    await box.fill(typed);
    await page.waitForTimeout(500);
  };

  // What there is to find: two events, both in January.
  await search('pokemon run');
  console.log(`Cards, "pokemon run": ${(await page.locator('p.count').first().innerText()).trim()}`);
  console.log(`  ${(await page.$$eval('article.card .when', (all) => all.map((one) => one.innerText))).join('; ')}`);

  await page.getByRole('button', { name: 'Calendar', exact: true }).tap();
  await search('tour');
  console.log(`Calendar, "tour": "${await words()}"`);
  await page.locator('.agenda-match').tap();
  await page.waitForTimeout(500);

  await search('pokemon run');
  const earlier = await words();
  console.log(`Then "pokemon run": "${earlier}"`);
  await s.shot('others-calendar-no-match');

  await search('pikachoo');
  const nothing = await words();
  console.log(`Then "pikachoo", which matches nothing: "${nothing}"`);
  console.log('Wanted: a way to the match in January, and words of its own for a search that matches nothing.');

  if (!/February 2027/.test(earlier) || !/No match/.test(earlier)) {
    throw new Error('the Calendar did not stay on February');
  }

  process.exitCode = /January/.test(earlier) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
