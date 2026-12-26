// A reader who was last here on 1 December opens the notifications on 26 December 2026. PokéPark KANTO, on since
// February 2026, is "from 5 Feb". An event in February 2027 is "from 19 Feb". Nothing tells the two apart.
// Exits 1 while a notice for an event already on gives only its day and month, 0 once it does not, 2 if a step fails.
import { BASE, open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search', now: '2026-12-26T10:35:00+11:00', blockImages: true });
  const { page } = s;

  // What a visit on 1 December leaves behind.
  await page.evaluate(() => {
    localStorage['pogo-utils:events:seen'] = JSON.stringify({ ids: [], through: Date.parse('2026-12-01T00:00:00Z') });
    localStorage['pogo-utils:pgsharp:acknowledged'] = JSON.stringify('1.282.2');
    localStorage['pogo-utils:coin-bag:acknowledged'] = JSON.stringify('r9');
  });

  await page.goto(`${BASE}?x=1#/search`);
  await page.waitForTimeout(1500);
  await page.locator('.notices .menu-toggle').tap();
  await page.waitForTimeout(500);

  const notices = await page.$$eval('.notices li', (all) =>
    all.map((one) => one.innerText.replace(/\s+/g, ' ').replace(/ ×$/, '').trim()),
  );
  await s.shot('others-notice-no-year');

  // The same events as the site's own lists have them.
  const events = await page.evaluate(async () => {
    const lists = await Promise.all(
      ['data/events-feed.json', 'data/events.json'].map((file) => fetch(file).then((response) => response.json())),
    );

    return lists.flat().map(({ name, start }) => ({ name, start }));
  });

  const now = Date.parse('2026-12-26T10:35:00+11:00');
  const on = [];
  const nextYear = [];

  for (const { name, start } of events) {
    const notice = notices.find((one) => one.startsWith(name));

    if (notice === undefined || !start || /\b20\d\d\b|\bnow\b|\bsince\b|ends/i.test(notice.slice(name.length))) {
      continue;
    }

    if (Date.parse(start) < now) {
      on.push(`${notice}  (on since ${start.slice(0, 10)})`);
    } else if (start.startsWith('2027')) {
      nextYear.push(`${notice}  (begins ${start.slice(0, 10)})`);
    }
  }

  if (notices.length === 0) {
    throw new Error('no notices were listed');
  }

  console.log(`${notices.length} notices. ${on.length} are for events already on, and do not say so or give a year:`);
  console.log(on.map((one) => `  ${one}`).join('\n'));
  console.log(`${nextYear.length} are for events next year, and give no year either:`);
  console.log(nextYear.map((one) => `  ${one}`).join('\n'));
  console.log('Wanted: "on now" for an event that has begun, and the year for one in another year.');
  process.exitCode = on.length > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
