// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Every species and shiny in the game is held, and most regions still cannot reach "Complete!", since their totals count
// species that are not in the game or whose shiny is not out.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex?m=xxl', exportFile: `${SYN}/complete-dex.json`, blockImages: true });

  const { page } = s;
  let short = 0;

  for (const [mode, label] of [['xxl', 'XXL'], ['shiny', 'Shiny']]) {
    await s.go(`pokedex?m=${mode}`);
    await page.locator('.round.regions').tap();

    const cards = page.locator('dialog.regionlist .regioncard');

    await cards.first().waitFor();

    const read = await cards.evaluateAll((all) =>
      all.map((card) => ({
        name: card.querySelector('.name').innerText,
        tally: card.querySelector('.tally').innerText.replace(/\s+/g, ' '),
        done: card.querySelector('.done') !== null,
      })),
    );

    for (const { name, tally, done } of read) {
      console.log(`${label}, ${name}: ${tally}${done ? ' Complete!' : ''}`);
    }

    short += read.slice(1).filter(({ done }) => !done).length;

    if (mode === 'xxl') {
      await cards.nth(4).scrollIntoViewIfNeeded();
      await s.shot('pokedex-region-never-complete');
    }

    await page.keyboard.press('Escape');
  }

  console.log(`Region cards short of "Complete!" with everything held: ${short} of 18 (want 0)`);
  process.exitCode = short > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
