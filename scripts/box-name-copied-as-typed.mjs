// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// A name typed without its sign or accent (`mrmime`, `farfetchd`, `hooh`, `flabebe`) finds its species on the page, but
// Copy hands over the text as typed, which the site's own notes say finds nothing in the game: `src/search/species.ts`,
// "the constant's own `farfetchd` reaches nothing, as it does in the game".
import { open, SYN } from '../harness/h.mjs';

/** What a reader types, and what the game can read for it: the name as the game writes it, or its Pokédex number. */
const TRIES = [
  ['farfetchd', ["farfetch'd", '83']],
  ['mrmime', ['mr. mime', '122']],
  ['hooh', ['ho-oh', '250']],
  ['flabebe', ['flabébé', '669']],
  ['porygonz', ['porygon-z', '474']],
];

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/typical-2000.json`, blockImages: true });
  const { page } = s;

  /** Types a search, leaves the box, and answers how many match and what Copy writes. */
  const search = async (text) => {
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.locator('.builder .add').click();
    await page.keyboard.type(text);
    await page.locator('#query').blur();
    await page.waitForTimeout(600);
    await page.locator('.output .copy').click();
    await page.waitForTimeout(200);

    return {
      count: (await page.locator('#resultsLabel').innerText()).replace(/\s+/g, ' ').trim(),
      copied: await page.evaluate(() => navigator.clipboard.readText()),
      notes: await page.evaluate(() =>
        [...document.querySelectorAll('.output > p')].filter((p) => !p.hidden).map((p) => p.innerText.trim()),
      ),
    };
  };

  const control = await search("farfetch'd");

  if (control.copied !== "farfetch'd" || /^0 /.test(control.count)) {
    throw new Error(`the name as the game writes it should be copied so: ${JSON.stringify(control)}`);
  }

  let wrong = 0;

  for (const [typed, readable] of TRIES) {
    const got = await search(typed);

    if (typed === 'mrmime') await s.shot('box-name-copied-as-typed');

    // Fine where Copy writes a spelling the game reads, or the page says the name has to be spelled the game's way.
    const bad = !/^0 /.test(got.count) && !readable.includes(got.copied.toLowerCase()) && got.notes.length === 0;

    wrong += bad ? 1 : 0;
    console.log(
      `${bad ? 'BUG' : 'ok '} ${typed}: ${got.count}, copied "${got.copied}" (want one of ${readable.join(' or ')})`,
    );
  }

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
