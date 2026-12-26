// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// `14attack` asks for an attack IV of 14 and is quietly searched as `4attack`, the four full bars, which are an IV of
// 15 and nothing else. So the search finds no Pokémon with a 14, and nothing on the page says the number was changed.
import { readFileSync } from 'node:fs';
import { open, SYN } from '../harness/h.mjs';

const EXPORT = `${SYN}/casual-300.json`;
const { pokemons } = JSON.parse(readFileSync(EXPORT, 'utf8'));

/** A search as typed, the IV field it asks about and the values it asks for. */
const TRIES = [
  ['14attack', 'individualAttack', 14, 14],
  ['10defense', 'individualDefense', 10, 10],
  ['12-14hp', 'individualStamina', 12, 14],
];

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: EXPORT });
  const { page } = s;

  const search = async (text) => {
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.locator('.builder .add').click();
    await page.keyboard.type(text);
    await page.waitForTimeout(250);

    const tip = await page.locator('.popup > .help:not([hidden])').allInnerTexts();

    await page.locator('#query').blur();
    await page.waitForTimeout(600);

    return {
      tip: tip.join(' '),
      count: Number(/^([\d,]+) of/.exec((await page.locator('#resultsLabel').innerText()).trim())?.[1] ?? NaN),
      boxes: await page.locator('.pill .bounds input').evaluateAll((all) => all.map((one) => one.value)),
      notes: await page.evaluate(() =>
        [...document.querySelectorAll('.output > p')].filter((p) => !p.hidden).map((p) => p.innerText.trim()),
      ),
    };
  };

  const control = await search('4attack');
  const full = pokemons.filter((mon) => mon.individualAttack === 15).length;

  if (control.count !== full) throw new Error(`4attack should find the ${full} with 15, found ${control.count}`);

  let wrong = 0;

  for (const [typed, field, low, high] of TRIES) {
    const have = pokemons.filter((mon) => mon[field] >= low && mon[field] <= high).length;
    const fifteen = pokemons.filter((mon) => mon[field] === 15).length;
    const got = await search(typed);

    if (typed === '14attack') await s.shot('box-iv-over-four');

    const bad = got.count !== have && got.tip === '' && got.notes.length === 0;

    wrong += bad ? 1 : 0;
    console.log(
      `${bad ? 'BUG' : 'ok '} ${typed}: ${got.count} found, boxes ${JSON.stringify(got.boxes)}, said "${got.tip}${got.notes.join(' ')}"` +
        ` (${have} have it, ${fifteen} have 15)`,
    );
  }

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
