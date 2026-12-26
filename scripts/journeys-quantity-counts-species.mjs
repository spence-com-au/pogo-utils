// "Shinies I hold more than one of": Shiny and Quantity 2+ lists shinies the reader has only one of, since Quantity
// counts every Pokémon of the species. Nothing in the list, on the pill or over the results says so.
// Exits 1 while nothing says so, 0 once something does, 2 if a step could not be done.
import { readFileSync } from 'node:fs';
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  const file = `${SYN}/casual-300.json`;

  // How many shinies of each species the made-up export holds.
  const shinies = new Map();

  for (const { pokemonId, pokemonDisplay, isEgg } of JSON.parse(readFileSync(file, 'utf8')).pokemons) {
    if (!isEgg && pokemonDisplay?.shiny) {
      shinies.set(pokemonId, (shinies.get(pokemonId) ?? 0) + 1);
    }
  }

  s = await open({ size: 'phone', route: 'search', exportFile: file, blockImages: true });
  s.page.setDefaultTimeout(8000);
  await s.page.locator('.builder .add').tap();
  await s.page.keyboard.type('shiny & quant');
  await s.page.waitForTimeout(400);

  const row = (await s.page.locator('.suggestions').innerText()).replace(/\s+/g, ' ');

  await s.shot('journeys-quantity-counts-species-offered');
  await s.page.locator('.suggestions li').first().tap();
  await s.page.waitForTimeout(300);

  const footer = (await s.page.locator('.popup .help').first().innerText().catch(() => '')).replace(/\s+/g, ' ');

  await s.page.keyboard.type('2-');
  await s.page.keyboard.press('Enter');
  await s.page.waitForTimeout(600);

  const heading = (await s.page.locator('#resultsLabel').innerText()).replace(/\s+/g, ' ');
  const title = await s.page.locator('.pills .pill').last().evaluate((pill) => [...pill.querySelectorAll('[title]'), pill].map((one) => one.title).join(' '));
  const builder = (await s.page.locator('.builder').innerText()).replace(/\s+/g, ' ');
  const names = await s.page.locator('.results ul.mons li').count();
  const lone = [...shinies.values()].filter((count) => count === 1).length;

  console.log(`Row: "${row}". Under the box after picking it: "${footer}".`);
  console.log(`${heading}, ${names} cards, though ${lone} of its ${shinies.size} shiny species have one shiny only and none has more than ${Math.max(...shinies.values())}.`);
  console.log('Want: words saying Quantity counts every one you hold of the species, shiny or not.');
  await s.shot('journeys-quantity-counts-species');

  const said = [row, footer, title, builder].join(' ');

  process.exitCode = /species|every one|shiny or not/i.test(said) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
