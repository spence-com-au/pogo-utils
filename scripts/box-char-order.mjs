// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Typing the start of a Pokémon's name offers terms that only hold those letters further in ahead of the Pokémon: `char`
// lists three kinds of charged move before Charmander, and Tab takes the first of them.
import { open, SYN } from '../harness/h.mjs';

/** What is typed, and the row whose name starts with it that a reader is most likely after. */
const TRIES = [
  ['char', 'Charmander'],
  ['cha', 'Charmander'],
  ['gen', 'Gen 1'],
];

let s;

try {
  s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/casual-300.json` });
  const { page } = s;

  const offered = async (text) => {
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.locator('.builder .add').click();
    await page.keyboard.type(text);
    await page.waitForTimeout(250);

    return page.locator('#suggestions:not([hidden]) li[role=option] .called').allInnerTexts();
  };

  const control = await offered('pika');

  if (control[0] !== 'Pikachu') throw new Error(`pika should offer Pikachu first: ${control.join(' | ')}`);

  let wrong = 0;

  for (const [typed, wanted] of TRIES) {
    const rows = await offered(typed);

    if (typed === 'char') await s.shot('box-char-order');

    const at = rows.indexOf(wanted);
    const bad = at !== 0;

    wrong += bad ? 1 : 0;
    console.log(`${bad ? 'BUG' : 'ok '} ${typed}: ${wanted} is row ${at + 1} of ${rows.length}: ${rows.join(' | ')}`);
  }

  await offered('char');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  console.log(`char, Tab, Enter writes: ${await page.locator('#query').inputValue().catch(() => '(left the box)')}`);

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
