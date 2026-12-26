// Group Unown by species and form to see which letters are held, and sort by Name: the letters come in the order each
// was last caught, not A to Z, so a missing one is hard to spot. The same goes for All Pokémon, whose cards are "in
// Pokédex order". Exits 1 while the letters are out of order, 0 once they run A to Z, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/every-form.json` });
  s.page.setDefaultTimeout(8000);

  let wrong = 0;

  for (const query of ['unown | group by species, form | sort by name', 'unown & filter(All Pokémon)']) {
    await s.page.getByRole('button', { name: 'Clear', exact: true }).click().catch(() => {});
    await s.search(query);
    await s.page.waitForTimeout(700);

    const seen = new Set();

    for (let step = 0; step < 14; step += 1) {
      for (const text of await s.page.locator('ul.mons li').allInnerTexts()) {
        const letter = /\((.+?)\)/.exec(text)?.[1];

        if (letter) {
          seen.add(letter);
        }
      }

      await s.page.evaluate(() => scrollBy(0, 400));
      await s.page.waitForTimeout(60);
    }

    await s.page.evaluate(() => scrollTo(0, 0));

    const letters = [...seen].filter((letter) => /^[A-Z]$/.test(letter));
    const inOrder = letters.join('') === letters.toSorted().join('');

    if (letters.length !== 26) {
      throw new Error(`saw ${letters.length} letters of 26`);
    }

    console.log(`${query}: ${[...seen].join(' ')}`);
    wrong += inOrder ? 0 : 1;
    await s.page.waitForTimeout(800);
    await s.shot(`journeys-forms-in-no-order${query.includes('filter') ? '-all' : ''}`);
  }

  console.log('Want: A B C D … Z.');
  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
