// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// One press of Delete on a saved PGSharp filter, beside Rename, throws its name and search away: no question, nothing
// said and no Undo. Search offers "Removed X. Undo" for the same slip.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex?m=xxl&g=1', blockImages: true });

  const { page } = s;
  const sheet = page.locator('dialog.pgsharp');
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('pogo-utils:pgsharp:filters') ?? '[]').map(({ name }) => name));

  await page.getByRole('button', { name: 'PGSharp filters' }).tap();
  await sheet.getByRole('textbox', { name: 'Filter name' }).fill('Big ones for the weekend');
  await sheet.getByRole('button', { name: 'Save', exact: true }).tap();
  await page.waitForTimeout(400);

  const before = await saved();

  // Made from another search, so that the sheet's own Save cannot stand in for an undo.
  await page.keyboard.press('Escape');
  await s.go('pokedex?s=pgsharp');
  await sheet.waitFor();
  await sheet.getByRole('button', { name: /^Delete/ }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await s.shot('pokedex-filter-delete-before');
  await sheet.getByRole('button', { name: /^Delete/ }).tap();
  await page.waitForTimeout(600);
  await s.shot('pokedex-filter-delete-after');

  const after = await saved();
  const asked = await page.locator('dialog[open]:not(.pgsharp)').count();
  const undo = await page.getByRole('button', { name: /^undo/i }).count();
  const said = (await sheet.locator('[role="status"]').allInnerTexts()).join(' ').trim();

  console.log(`Saved filters before Delete: ${JSON.stringify(before)}; after one press: ${JSON.stringify(after)}`);
  console.log(`It asked: ${asked > 0}. It said: "${said}". Undo buttons: ${undo} (want a question or an Undo)`);

  if (before.length === 0) {
    throw new Error('the filter was not saved');
  }

  process.exitCode = after.length === 0 && asked === 0 && undo === 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
