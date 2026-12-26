// A Pokémon's details opened from inside a group, then the page reloaded: the details stand over all the groups, and
// both arrows are off. Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(8000);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Group/ }).click();
  await page.locator('.group-fields').getByLabel('Species', { exact: true }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const cards = page.locator('.mons button, .mons a, .mons li > *');
  const names = await page.locator('.mons > li').allInnerTexts();
  const many = names.findIndex((t) => /\b([3-9]|\d\d)\b/.test(t));
  await page.locator('.mons > li').nth(many).locator('button').first().click();
  await page.waitForTimeout(400);
  await page.locator('.mons > li').nth(1).locator('button').first().click();
  await page.waitForTimeout(500);
  const look = () => page.evaluate(() => ({
    open: Boolean(document.querySelector('dialog[open]')),
    arrows: [...document.querySelectorAll('dialog[open] button')].filter((b) => /previous|next/i.test(b.getAttribute('aria-label') ?? b.title ?? '')).map((b) => `${b.getAttribute('aria-label') ?? b.title}: ${b.disabled || b.getAttribute('aria-disabled') === 'true' ? 'off' : 'on'}`),
    behind: document.querySelector('.results')?.innerText.split('\n').slice(0, 6).join(' / '),
    cards: document.querySelectorAll('.mons > li').length,
  }));
  const before = await look();
  await page.reload();
  await page.waitForTimeout(2500);
  const after = await look();
  console.log('before the reload', JSON.stringify(before));
  console.log('after the reload ', JSON.stringify(after));
  await s.shot('lead-reload-in-group');
  process.exitCode = after.open && after.arrows.length > 0 && after.arrows.every((a) => a.endsWith('off')) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
