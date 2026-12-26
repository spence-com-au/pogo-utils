// The Pokédex's Import button: does anything a visitor can see or read say what file it takes and how to get one?
// Exits 1 while nothing does, 0 once something does, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;
try {
  s = await open({ route: 'pokedex', blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(8000);
  await page.getByRole('tab', { name: 'Shiny' }).or(page.getByRole('button', { name: 'Shiny', exact: true })).first().click();
  await page.waitForTimeout(500);
  const button = page.getByRole('button', { name: /^Import/ }).first();
  const tip = await button.getAttribute('title');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await chooser.setFiles(`${SYN}/casual-300.json`);
  await page.waitForTimeout(700);
  const said = await page.evaluate(() => [...document.querySelectorAll('[role=status], [role=alert], .error, dialog[open]')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / '));
  const words = await page.evaluate(() => document.body.innerText);
  console.log('Tooltip:', tip, '\nAnswer to an export:', said);
  process.exitCode = /pnpm inventory dex|command.line|how to (make|get)/i.test(`${tip} ${said} ${words}`) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
