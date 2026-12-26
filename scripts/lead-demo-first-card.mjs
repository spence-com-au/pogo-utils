// The demo phone, then Search: what is the first card a visitor sees? Exits 1 while it is a Pokémon the site cannot
// name, 0 once it is not, 2 if a step could not be done.
import { open } from '../harness/h.mjs';

let s;
try {
  s = await open({ size: 'phone', route: 'search', blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(8000);
  await page.locator('.menu.phone .menu-toggle').tap();
  await page.getByRole('button', { name: /demo phone/i }).tap();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const cards = await page.evaluate(() => [...document.querySelectorAll('.mons > li')].slice(0, 4).map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
  console.log(cards.join('\n'));
  await s.shot('lead-demo-first-card');
  process.exitCode = /unknown/i.test(cards[0] ?? '') ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
