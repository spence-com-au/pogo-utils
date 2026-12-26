// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// On a phone, dismisses an event that has a place on the Map, then taps the struck-out eye on that place, as one does to
// put it back, and looks for any word on the page about why nothing happens.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'map', blockImages: true, context: { deviceScaleFactor: 2 } });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(2000);

  // A place that belongs to an event.
  const { place, event, tied, all } = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.route')];
    const row = rows.find((one) => one.querySelector('.eventline'));
    return { place: row.querySelector('.name').textContent, event: row.querySelector('.eventline a').textContent, tied: rows.filter((one) => one.querySelector('.eventline')).length, all: rows.length };
  });
  console.log(`${tied} of the ${all} rows on the Map belong to an event. This one: ${place}, for ${event}`);

  await s.go('events');
  await page.waitForTimeout(1200);
  await page.locator('.toolbar input[type=search]').fill(event);
  await page.waitForTimeout(700);
  const folded = page.getByRole('button', { name: 'Show them' });
  if (await folded.count()) await folded.tap();
  await page.locator('.dismiss').first().tap();
  await page.waitForTimeout(600);

  await s.go('map');
  await page.waitForTimeout(1500);
  await page.locator('input[type=search]').first().fill(place);
  await page.waitForTimeout(600);

  const row = page.locator('.route:not(.hidden)').first();
  const eye = row.locator('.eye');
  const words = () => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const before = { words: await words(), faded: await row.evaluate((one) => one.classList.contains('faded')) };
  const box = await eye.boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(800);
  await s.shot('hands-map-eye-silent');

  const after = await words();
  const changed = after !== before.words || (await row.evaluate((one) => one.classList.contains('faded'))) !== before.faded;
  const told = /dismiss|restore|backup/i.test(after);

  console.log(`The row is faded: ${before.faded}. After a tap on its eye ${changed ? 'something changed' : 'nothing changed'}, and the page ${told ? 'says why' : 'says nothing about it'}`);
  console.log(`The only words about it are in a tooltip, which a finger cannot open: "${await eye.getAttribute('title')}"`);
  console.log('Want: a message after the tap, or a line in the row, saying that the event was dismissed on Events');
  process.exitCode = told ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
