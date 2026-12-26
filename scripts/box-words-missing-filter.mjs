// A filter that uses one the reader has since removed: the reason Send to phone gives, beside the reason the Search
// page gives, and beside a filter the game really cannot run. Then the page's note where two such filters are missing.
// Exits 1 while either is wrong, 0 once both are right, 2 if a step could not be done.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', blockImages: true });
  const { page } = s;
  const clear = async () => {
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.waitForTimeout(350);
  };
  const note = async () => (await page.locator('.output .broken:visible').allInnerTexts()).join(' ').replace(/\s+/g, ' ').trim();
  const save = async (query, name) => {
    await s.search(query);
    await page.locator('.output .buttons .save').click();
    await page.waitForTimeout(300);
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1700);
    await clear();
  };

  await s.search('filter(Raiders) & filter(Trade fodder)');
  const two = await note();
  await clear();

  await page.locator('#filtersLabel button').first().click();
  await page.waitForTimeout(300);
  await save('shiny & lucky', 'Keepers');
  await save('filter(Keepers) & pikachu', 'Pikachu to keep');
  await save('iv(40-)', 'Forty up');
  await page.getByRole('button', { name: 'Remove the Keepers filter' }).click();
  await page.waitForTimeout(400);

  await page.locator('.menu.phone .menu-toggle').click();
  await page.getByRole('button', { name: 'Try the demo phone' }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Send to phone' }).click();
  await page.waitForTimeout(500);

  const row = async (name) => (await page.locator('dialog[open] label', { hasText: name }).innerText()).replace(/\s+/g, ' ').trim();
  const gone = await row('Pikachu to keep');
  const local = await row('Forty up');

  await s.shot('verify-box-words-send-why-desktop');
  console.log(`Send to phone, a filter that uses a removed one: "${gone}"`);
  console.log(`Send to phone, a filter only the page can run:   "${local}"`);
  console.log(`The Search page, with two filters missing:       "${two}"`);

  const wrongReason = gone.replace('Pikachu to keep', '') === local.replace('Forty up', '');

  process.exitCode = wrongReason || /them under that name/.test(two) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
