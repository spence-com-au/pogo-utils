// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Every saved PGSharp filter has buttons called just "Open", "Rename" and "Delete", so a screen reader moving by button
// hears the same three words for each and cannot tell which filter one belongs to. Search names its own.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'pokedex', blockImages: true });

  const { page } = s;

  await page.evaluate(() =>
    localStorage.setItem(
      'pogo-utils:pgsharp:filters',
      JSON.stringify([
        { name: 'Kanto', search: 'g=1' },
        { name: 'Johto', search: 'g=2' },
        { name: 'Hoenn', search: 'g=3' },
      ]),
    ),
  );
  await page.reload();
  await s.go('pokedex?s=pgsharp');

  const sheet = page.locator('dialog.pgsharp');

  await sheet.waitFor();

  const tree = await sheet.ariaSnapshot();
  const buttons = [...tree.matchAll(/button "([^"]*)"/g)].map(([, name]) => name);
  const same = buttons.filter((name, i) => buttons.indexOf(name) !== i);

  console.log(`Buttons in the sheet, as a screen reader names them: ${JSON.stringify(buttons)}`);
  console.log(`Names used more than once: ${JSON.stringify([...new Set(same)])} (want none, such as "Delete Kanto")`);

  if (buttons.length < 9) {
    throw new Error('the three filters are not listed');
  }

  process.exitCode = same.length > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
