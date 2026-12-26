// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Saves two filters whose names differ only by a sign or an emoji. Both should be kept, or the dialog should at least
// say by name which filter is about to go.
import { open } from '../harness/h.mjs';

const PAIRS = [
  ['Nidoran\u2640', 'Nidoran\u2642'],
  ['CP <1500', 'CP >1500'],
  ['\u{1F525} counters', '\u{1F4A7} counters'],
];

let s;
let lost = 0;

try {
  s = await open({ size: 'phone', route: 'search', blockImages: true });

  const { page } = s;
  const dialog = page.locator('dialog.naming');
  const labels = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('pogo-utils:search:favourites') ?? '[]').map((one) => one.label));

  for (const [first, second] of PAIRS) {
    await page.evaluate(() => localStorage.removeItem('pogo-utils:search:favourites'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(400);

    await s.search('shiny');
    await page.locator('button.save').click();
    await dialog.getByLabel('Name').fill(first);
    await dialog.getByLabel('Description').fill('What the first one is for');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await page.waitForTimeout(1800);

    await page.locator('.pills button.remove, .pills .x, .pills button[aria-label^="Remove"]').first().click();
    await page.waitForTimeout(300);
    await s.search('lucky');
    await page.locator('button.save').click();
    await dialog.getByLabel('Name').fill(second);
    await page.waitForTimeout(200);

    const note = (await dialog.locator('p:not([hidden])').allInnerTexts()).join(' ').trim();

    if (first === PAIRS[0][0]) {
      await s.shot('filters-sign-names-dialog');
    }

    await dialog.getByRole('button', { name: 'Save' }).click();
    await page.waitForTimeout(300);

    const kept = await labels();
    const told = note.includes(first);
    const both = kept.includes(first) && kept.includes(second);

    lost += both || told ? 0 : 1;
    console.log(`Saved ${first}, then ${second}: the dialog said "${note}" and the site keeps ${kept.join(' and ')} (want both, or the first one named)`);
  }

  process.exitCode = lost > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
