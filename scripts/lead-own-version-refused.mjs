// Your own version of one of the site's filters, saved under the same name, is refused with words that do not help.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(8000);
  const dialog = page.locator('dialog.naming');

  await page.locator('#filtersLabel button').click();
  await page.locator('.filters .saved button:not(.grip)', { hasText: 'Tradeable' }).first().click();
  await page.waitForTimeout(400);
  await page.locator('.builder .add').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' & !legendary', { delay: 25 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  console.log('pills:', (await page.locator('.pills .pill').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).join(' | '));
  await page.locator('button.save').click();
  await dialog.getByLabel('Name').fill('Tradeable');
  await page.waitForTimeout(200);
  console.log('before Save:', (await dialog.locator('p:not([hidden])').allInnerTexts()).join(' / '));
  await dialog.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(400);
  const stillOpen = await dialog.evaluate((one) => one.open);
  console.log(stillOpen ? `refused: ${(await dialog.locator('p:not([hidden])').allInnerTexts()).join(' / ')}` : 'saved');
  await s.shot('lead-own-version-refused');
  process.exitCode = stillOpen ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
