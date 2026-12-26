// Does anything say that a saved filter stays in this browser? Saves one, reads the save window, the Filters panel and
// Settings. Exits 1 while none of them says it, 0 once one does, 2 if a step could not be done.
import { open } from '../harness/h.mjs';

let s;
try {
  s = await open({ route: 'search', blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await s.search('shiny & 4*');
  await page.waitForTimeout(300);
  const said = {};
  const words = (q) => page.evaluate((q) => [...document.querySelectorAll(q)].map((e) => e.innerText.replace(/\s+/g, ' ').trim()).join(' / '), q);
  await page.getByRole('button', { name: /Save/ }).first().click();
  await page.waitForTimeout(400);
  said.save = await words('dialog[open]');
  await page.locator('dialog[open] input').first().fill('Made-up filter');
  await page.locator('dialog[open]').getByRole('button', { name: /^Save/ }).click();
  await page.waitForTimeout(500);
  said.panel = (await words('.filters, [class*=filters]')).slice(-600);
  await page.getByRole('button', { name: /Settings/ }).first().click();
  await page.waitForTimeout(400);
  said.settings = await words('.menu.settings, [class*=settings]');
  for (const [k, v] of Object.entries(said)) console.log(`${k}: ${v.slice(0, 700)}\n`);
  process.exitCode = Object.values(said).some((t) => /this (browser|device|computer|phone)|other (browser|device)|another (browser|device)/i.test(t)) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
