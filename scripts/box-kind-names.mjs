// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Pressing the Search box lists the kinds of term there are: Status, Type, Region, Generation and so on. Typing one of
// those names, as a reader narrowing the list does, empties the list instead of leaving the row they were looking at.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;
  const labels = () => page.locator('#suggestions:not([hidden]) li[role=option] .called').allInnerTexts();

  /** Opens an empty box and types into it, and answers the rows on offer. */
  const offered = async (text) => {
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.locator('.builder .add').click();
    await page.waitForTimeout(150);
    await page.keyboard.type(text);
    await page.waitForTimeout(200);

    return labels();
  };

  const kinds = await offered('');

  if (kinds.length < 10 || !kinds.includes('Region')) throw new Error(`the list of kinds should show: ${kinds}`);

  const lost = [];

  for (const kind of kinds) {
    const rows = await offered(kind.toLowerCase());

    if (kind === 'Region') await s.shot('box-kind-names');
    if (rows.length === 0) lost.push(kind);
    console.log(`${rows.length === 0 ? 'BUG' : 'ok '} ${kind.toLowerCase()}: ${rows.slice(0, 4).join(', ') || 'nothing offered'}`);
  }

  console.log(`${lost.length} of the ${kinds.length} kinds listed are gone once their own name is typed (want 0)`);
  process.exitCode = lost.length > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
