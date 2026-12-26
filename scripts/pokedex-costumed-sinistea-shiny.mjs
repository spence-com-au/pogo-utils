// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// A shiny Sinistea and a shiny Polteageist in their Halloween 2026 look are held. The forms table ticks "Phony Form" as
// yours, the Shiny tab ticks both tiles as yours, and both shinies are still counted as missing.
import { readFileSync, writeFileSync } from 'node:fs';
import { open, SYN } from '../harness/h.mjs';

const TWO = new URL('../data/more/two-costumed-shinies.json', import.meta.url).pathname;

let s;

try {
  const all = JSON.parse(readFileSync(`${SYN}/every-form-shiny.json`, 'utf8'));

  all.pokemons = all.pokemons.filter(({ pokemonDisplay }) =>
    /^(Sinistea|Polteageist)PHalloween202601$/.test(pokemonDisplay.formName),
  );
  writeFileSync(TWO, JSON.stringify(all));

  s = await open({ size: 'desktop', route: 'pokedex?m=shiny', exportFile: TWO });

  const { page } = s;

  await page.waitForTimeout(1000);

  const count = (await page.locator('.dexhead .count').innerText()).replace(/\s+/g, ' ');
  const yours = (await page.locator('.round.mine .tag').innerText()).trim();

  console.log(`${all.pokemons.length} shiny Pokémon held. The card: "${count}"; the button: "${yours}" (want 2 registered)`);

  await s.go('pokedex?m=shiny&f=hunt-shiny&q=teageist');
  await page.waitForTimeout(400);
  await s.go('pokedex?m=shiny&n=854');
  await page.waitForTimeout(1500);

  const chips = await page
    .locator('dialog.detail .chip[aria-pressed]')
    .evaluateAll((chips) => chips.map((chip) => `${chip.innerText.trim()}: ${chip.getAttribute('aria-pressed') === 'true' ? 'on' : 'off'}`));
  const rows = await page
    .locator('dialog.detail .variants tbody tr')
    .evaluateAll((rows) => rows.map((row) => row.innerText.replace(/\s+/g, ' ').trim()));

  await s.shot('pokedex-costumed-sinistea-shiny');
  console.log('Sinistea switches:', JSON.stringify(chips));
  console.log('Sinistea forms table:', JSON.stringify(rows));

  if (all.pokemons.length !== 2) {
    throw new Error('the synthetic set no longer holds the two');
  }

  process.exitCode = /\b2 \/ /.test(count) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
