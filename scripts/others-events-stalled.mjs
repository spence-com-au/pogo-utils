// One of the two event lists never answers, as on a weak connection. Events waits for it with no limit: no event is
// drawn, though the site's own list has arrived, and Refresh does nothing. The Map gives each file 15 seconds.
// Exits 1 while nothing is drawn after 25 seconds, 0 once the events that came are, 2 if a step fails.
import { BASE, open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'integrations', blockImages: true });
  const { page, context } = s;
  let held = 0;
  let arrived = false;

  // Opened afresh, with the list held from the first.
  await context.route(/data\/events-feed\.json/, () => {
    held += 1;
  });
  page.on('response', (response) => (arrived ||= /data\/events\.json/.test(response.url()) && response.ok()));
  await page.goto(`${BASE}?x=3#/events`);
  await page.waitForTimeout(25_000);

  const count = async () => (await page.locator('p.count').first().innerText()).trim();
  const cards = () => page.locator('article.card').count();
  console.log(`After 25 seconds: "${await count()}", ${await cards()} events. The other list has arrived: ${arrived}`);
  await s.shot('others-events-stalled');

  await page.locator('button.refresh').tap();
  await page.waitForTimeout(3000);
  console.log(`After pressing Refresh: "${await count()}", ${await cards()} events. The held list was asked for ${held} time(s)`);
  console.log('Wanted: "Some events could not be loaded", with the events that came, as when the list fails outright.');

  if (held === 0) {
    throw new Error('the list was never asked for');
  }

  process.exitCode = (await cards()) === 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
