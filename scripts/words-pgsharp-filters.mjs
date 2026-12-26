// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Reads the two places that list the PGSharp filters for a word on what each one looks for.
import { open, SYN } from '../harness/h.mjs';

/** Any of these would tell a reader that a filter leaves out what they already have. */
const TELLS = /mark(ed)?\b|missing|do not have|don.t have|not yet|you lack|still need/i;
let s;

try {
  s = await open({ size: 'desktop', route: 'pokedex', exportFile: `${SYN}/typical-2000.json` });
  const { page } = s;
  let wrong = 0;

  await page.locator('button.round').filter({ hasText: /PGSharp/ }).or(page.locator('button[aria-label*="PGSharp"]')).first().click();
  await page.waitForTimeout(500);
  const sheet = (await page.locator('dialog[open]').innerText()).replace(/\s+/g, ' ').trim();
  await s.shot('words-pgsharp-filters-sheet');
  if (!TELLS.test(sheet)) wrong++;
  console.log(`The sheet: ${sheet}`);

  await s.go('integrations?tab=pgsharp');
  await page.locator('main', { hasText: 'Shiny Hunting' }).waitFor();
  await page.waitForTimeout(500);
  const tab = (await page.locator('main').innerText()).replace(/\s+/g, ' ').trim();
  await s.shot('words-pgsharp-filters-tab');
  if (!TELLS.test(tab)) wrong++;
  console.log(`The Integrations page: ${tab.slice(tab.indexOf('PGSharp backup'))}`);

  console.log(`${wrong} of 2 places do not say that the filters look only for what is not marked on the Pokédex (want 0)`);
  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
