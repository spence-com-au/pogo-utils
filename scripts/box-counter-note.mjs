// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// `@counter` is how a player asks for the move Counter. The page finds the Pokémon that know it, and warns that the game
// reads the search as `count2-`. It does not say in words what that lists: every species you have two or more of.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/typical-2000.json` });
  const { page } = s;

  const search = async (text) => {
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.locator('.builder .add').click();
    await page.keyboard.type(text);
    await page.waitForTimeout(250);

    await page.locator('#query').blur();
    await page.waitForTimeout(700);

    const note = await page.evaluate(() =>
      [...document.querySelectorAll('.output > p')].filter((p) => !p.hidden).map((p) => p.innerText.trim()).join(' '),
    );
    const count = (await page.locator('#resultsLabel').innerText()).replace(/\s+/g, ' ').trim();

    if (text === '@counter') await s.shot('box-counter-note');

    await page.locator('.output .copy').click();
    await page.waitForTimeout(200);

    return { count, note, copied: await page.evaluate(() => navigator.clipboard.readText()) };
  };

  const span = await search('count2-');
  const bare = await search('@counter');

  if (/^0 /.test(bare.count) || /^0 /.test(span.count)) throw new Error(`Both should find some: ${JSON.stringify({ bare, span })}`);

  console.log(`@counter: page ${bare.count}, copied "${bare.copied}", note "${bare.note}"`);
  console.log(`count2-: page ${span.count}`);

  const told = bare.copied !== '@counter' || /two or more|2 or more|more than one/i.test(bare.note);

  console.log(told ? 'The note says what the game will list' : 'The note gives only the code (want "two or more" of a species said)');
  process.exitCode = told ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
