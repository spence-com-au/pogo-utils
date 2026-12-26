// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// The Pokédex says "Burmy (Plant Cloak)" is in your collection; form(plant cloak) on Search finds none, since Search
// calls the same form "Burmy (Plant)". 39 released species have forms named two ways.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'pokedex', exportFile: `${SYN}/every-form.json`, blockImages: true });

  const { page } = s;
  let lost = 0;

  for (const [dex, form] of [[412, 'Plant Cloak'], [483, 'Origin Forme'], [669, 'Blue Flower'], [849, 'Low Key Form']]) {
    await s.go(`pokedex?n=${dex}`);

    const row = page.locator('dialog.detail .variants tbody tr', { hasText: `(${form})` });

    await row.waitFor({ timeout: 15_000 });

    const said = (await row.innerText()).replace(/\s+/g, ' ').trim();

    if (dex === 412) {
      await s.shot('pokedex-form-names-differ-pokedex');
    }

    await page.goto('about:blank');
    await s.go('search');
    await page.waitForTimeout(400);
    await s.search(`form(${form.toLowerCase()})`);

    const heading = (await page.locator('main h2', { hasText: 'match' }).innerText()).replace(/\s+/g, ' ');

    if (dex === 412) {
      await s.shot('pokedex-form-names-differ-search');
    }

    console.log(`Pokédex: "${said.slice(0, 60)}". Search, form(${form.toLowerCase()}): ${heading} (want 1 or more)`);

    if (/in your collection/.test(said) && /^0 of/.test(heading)) {
      lost += 1;
    }
  }

  process.exitCode = lost > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
