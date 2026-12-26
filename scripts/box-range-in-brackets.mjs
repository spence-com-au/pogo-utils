// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// A number put in brackets after `cp`, `hp`, `age`, `year` or `buddy` is searched as a Pokédex number, with nothing
// said, although `iv(40-)`, `level(50)` and `attack(14)` are written just that way. The IV for HP is the likeliest slip:
// `hp(15)` beside `attack(15)` and `defense(15)`, where the site's own word for it is `stamina(15)`.
import { open, SYN } from '../harness/h.mjs';

/** What was typed, and the search it means. */
const TRIES = [
  ['cp(1500-)', 'cp1500-'],
  ['cp(-1500)', 'cp-1500'],
  ['hp(100-)', 'hp100-'],
  ['age(0-7)', 'age0-7'],
  ['year(2025)', 'year2025'],
  ['hp(15) & attack(15) & defense(15)', 'stamina(15) & attack(15) & defense(15)'],
];

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;

  /** Types a search as a reader does, leaves the box, and answers what the page made of it. */
  const search = async (text) => {
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.locator('.builder .add').waitFor();
    await page.locator('.builder .add').click();
    await page.keyboard.type(text);
    await page.locator('#query').blur();
    await page.waitForTimeout(500);

    return page.evaluate(() => {
      const shown = (el) => el !== null && !el.hidden;
      const refusal = document.querySelector('.output > p.broken[role=alert]');

      return {
        pill: (document.querySelector('.pill .face')?.innerText ?? '').replace(/\s+/g, ' ').replace(/^. /, ''),
        refusal: shown(refusal) ? refusal.innerText.trim() : '',
        count: (document.querySelector('#resultsLabel')?.innerText ?? '').replace(/\s+/g, ' ').trim(),
      };
    });
  };

  const control = await search('cp1500-');

  if (!/^CP/.test(control.pill)) throw new Error(`cp1500- should be a CP pill: ${JSON.stringify(control)}`);

  let wrong = 0;

  for (const [typed, meant] of TRIES) {
    const got = await search(typed);

    if (typed === 'cp(1500-)') await s.shot('box-range-in-brackets');
    if (typed.startsWith('hp(15)')) await s.shot('box-range-in-brackets-hp');

    const right = await search(meant);
    const bad = got.refusal === '' && (/^Dex Number/.test(got.pill) || got.count !== right.count);

    wrong += bad ? 1 : 0;
    console.log(
      `${bad ? 'BUG' : 'ok '} ${typed}: pill "${got.pill}", ${got.count}, message "${got.refusal}"` +
        ` (want a message, or what ${meant} finds: ${right.count})`,
    );
  }

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
