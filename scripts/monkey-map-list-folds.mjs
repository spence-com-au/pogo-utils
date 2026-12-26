// On the Map, opening an event from a row of the list and coming back with Back folds the whole list up again.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'map', blockImages: true });
  const { page } = s;
  const seen = () => page.evaluate(() => ({
    open: [...document.querySelectorAll('#list [aria-expanded=true]')].filter((e) => e.checkVisibility()).map((e) => e.textContent.replace(/[^\p{L} ]/gu, '').trim()),
    rows: [...document.querySelectorAll('#list button.name')].filter((e) => e.checkVisibility()).length,
    scrolled: Math.round(document.querySelector('#sidebar').scrollTop),
  }));

  await page.waitForTimeout(2500);
  await page.locator('#list button.continent', { hasText: 'Asia' }).tap();
  await page.locator('#list button.country', { hasText: 'Japan' }).tap();
  await page.waitForTimeout(300);

  const links = await page.locator('#list a.event').count();
  const link = page.locator('#list a.event').filter({ visible: true }).last();

  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);

  const before = await seen();

  await s.shot('monkey-map-list-folds-before');
  await link.tap();
  await page.waitForFunction(() => location.hash.startsWith('#/events'), undefined, { timeout: 5000 });
  await page.waitForTimeout(700);
  await page.goBack();
  await page.waitForTimeout(1500);

  const after = await seen();

  await s.shot('monkey-map-list-folds-after');
  console.log(`Event links in the list: ${links}`);
  console.log('Before the event:', JSON.stringify(before));
  console.log('After Back:      ', JSON.stringify(after), '(want the same groups open)');
  process.exitCode = before.open.every((name) => after.open.includes(name)) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
