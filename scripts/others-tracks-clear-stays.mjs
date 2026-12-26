// Tracks: a search takes the timeline to its first match, weeks ahead. Clearing the search leaves it there: today is out
// of sight, the bars in sight are mostly blank, and Tracks has no Today button as the Calendar has.
// Exits 1 while today is out of sight after a search is cleared and nothing leads back, 0 once either is so, 2 if a
// step fails.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'events', now: '2026-12-26T10:35:00+11:00', blockImages: true });
  const { page } = s;
  await page.getByRole('button', { name: 'Tracks', exact: true }).tap();
  await page.waitForTimeout(500);

  /** How far the timeline has scrolled, and whether today's line is in sight. */
  const look = () =>
    page.evaluate(() => {
      const scroller = document.querySelector('.tracks-scroll');
      const box = scroller.getBoundingClientRect();
      const labels = document.querySelector('.track-label').getBoundingClientRect().width;
      const today = document.querySelector('.track-today').getBoundingClientRect();

      return {
        days: Math.round(scroller.scrollLeft / 40),
        today: today.left >= box.left + labels - 2 && today.left <= box.right,
        length: Math.round((scroller.scrollWidth - labels) / 40),
      };
    });

  const box = page.locator('input[type=search]');
  const before = await look();
  await box.fill('tour');
  await page.waitForTimeout(600);
  const found = await look();
  await box.fill('');
  await page.waitForTimeout(600);
  const after = await look();
  await page.evaluate(() => document.querySelector('.tracks-scroll').scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(200);
  await s.shot('others-tracks-clear-stays');

  const back = await page.getByRole('button', { name: 'Today', exact: true }).count();
  console.log(`Opened: ${before.days} days along, today ${before.today ? 'in sight' : 'out of sight'}`);
  console.log(`After "tour": ${found.days} days along`);
  console.log(`Search cleared: ${after.days} days along, today ${after.today ? 'in sight' : 'out of sight'}. Today buttons: ${back}`);
  console.log('Wanted: the timeline back where it was, or a Today button.');

  if (!before.today || found.days < 10) {
    throw new Error('the search did not move the timeline');
  }

  process.exitCode = !after.today && back === 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
