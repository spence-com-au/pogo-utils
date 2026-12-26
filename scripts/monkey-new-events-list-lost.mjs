// On Events, "N new events" narrows the page to the new ones. After a look at one of them on the Map, Back shows every
// event again, at another event. Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
// Finishes within 60 s.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'battle', blockImages: true });
  const { page } = s;

  // A reader who last looked twenty days ago.
  await page.evaluate(() => localStorage.setItem('pogo-utils:events:seen', JSON.stringify({ through: Date.now() - 20 * 86400000, ids: [] })));
  await page.reload();
  await page.waitForTimeout(500);
  await page.locator('nav.topnav a[href^="#/events"]').tap();
  await page.waitForSelector('.new-count');
  await page.waitForTimeout(1500);

  const look = (id) => page.evaluate((wanted) => {
    const card = document.querySelector(`article.card[data-event="${wanted}"]`)?.getBoundingClientRect();

    return {
      cards: document.querySelectorAll('article.card').length,
      onlyNew: document.querySelector('.new-count')?.getAttribute('aria-pressed') === 'true',
      cardInSight: card !== undefined && card.bottom > 0 && card.top < innerHeight,
    };
  }, id);

  await page.locator('.new-count').tap();
  await page.waitForTimeout(500);

  const link = page.locator('article.card a.routes').last();
  const id = await link.evaluate((a) => a.closest('article.card').dataset.event);

  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);

  const before = await look(id);

  if (!before.onlyNew || !before.cardInSight) {
    throw new Error(`The page is not where this starts from: ${JSON.stringify(before)}`);
  }

  await s.shot('monkey-new-events-list-lost-before');
  await link.tap();
  await page.waitForFunction(() => location.hash.startsWith('#/map'), undefined, { timeout: 5000 });
  await page.waitForTimeout(1000);
  await page.goBack();
  await page.waitForTimeout(1800);

  const after = await look(id);

  await s.shot('monkey-new-events-list-lost-after');
  console.log('Before the Map:', JSON.stringify(before));
  console.log('After Back:    ', JSON.stringify(after), '(want the same)');
  process.exitCode = JSON.stringify(before) === JSON.stringify(after) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
