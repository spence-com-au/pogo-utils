// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Typing a type into the Pokédex search answers with Arceus and Silvally, whose forms are named after types and neither
// of which is in Pokémon GO, and with none of the species of that type.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex' });

  const { page } = s;
  let wrong = 0;

  await page.getByRole('button', { name: 'Search and filter' }).tap();

  const box = page.locator('dialog[open] input[type="search"]');

  for (const [type, one] of [['fire', 'Charmander'], ['water', 'Squirtle'], ['dragon', 'Dratini'], ['fairy', 'Clefairy']]) {
    await box.fill(type);
    await page.waitForTimeout(400);

    const found = await page
      .locator('.grid > li:not([hidden]) .tile')
      .evaluateAll((all) => all.map((tile) => tile.getAttribute('aria-label').replace(/^\d+ /, '')));

    console.log(`"${type}" finds ${found.length}: ${found.slice(0, 6).join('; ')} (want ${one} among them, or nothing)`);

    if (found.length > 0 && !found.some((name) => name.startsWith(one))) {
      wrong += 1;
    }

    if (type === 'fire') {
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1200);
      await s.shot('pokedex-type-search-fire');
      await page.getByRole('button', { name: /^Search and filter/ }).tap();
    }
  }

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
