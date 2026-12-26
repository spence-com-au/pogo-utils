// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// A term that still wants a number, such as `!buddy` or `year`, is taken out of the search when the box is left, and
// nothing says so. `!favorite & !shiny & !buddy` is searched, and copied, as `!favorite & !shiny`.
import { open, SYN } from '../harness/h.mjs';

/** What is typed, and how many pills it should leave, or else something said about the missing one. */
const TRIES = [
  ['!favorite & !shiny & !buddy', 3],
  ['shiny & year', 2],
  ['buddy', 1],
];

let s;

try {
  s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/casual-300.json` });
  const { page } = s;

  const search = async (text) => {
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.locator('.builder .add').click();
    await page.keyboard.type(text);
    await page.locator('#query').blur();
    await page.waitForTimeout(900);

    return page.evaluate(() => ({
      pills: [...document.querySelectorAll('.pills .pill')].map(
        (one) => `${one.classList.contains('out') ? '!' : ''}${one.querySelector('.name').innerText.trim()}`,
      ),
      said: [...document.querySelectorAll('.output > p')].filter((p) => !p.hidden).map((p) => p.innerText.trim()).join(' '),
      count: document.querySelector('#resultsLabel').innerText.replace(/\s+/g, ' ').trim(),
    }));
  };

  const control = await search('!favorite & !shiny & !buddy5');

  if (control.pills.length !== 3) throw new Error(`with its number it should be a pill: ${JSON.stringify(control)}`);

  let wrong = 0;

  for (const [typed, want] of TRIES) {
    const got = await search(typed);

    if (typed.startsWith('!favorite')) await s.shot('box-word-dropped');

    const bad = got.pills.length < want && got.said === '';

    wrong += bad ? 1 : 0;
    console.log(`${bad ? 'BUG' : 'ok '} ${typed}: pills [${got.pills.join(', ')}], ${got.count}, said "${got.said}"`);
  }

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
