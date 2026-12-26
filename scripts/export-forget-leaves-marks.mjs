// Forget says the Pokémon "go from this browser", yet every shiny, XXL, XXS and 100% they marked stays on the Pokédex
// and out of the filters. The question does not say so, and nothing takes the marks off together.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex', blockImages: true });

  /** The Pokédex's four counts, as "904 SHINY 960 XXL …". */
  const counts = async () => {
    await s.go('pokedex');
    await s.page.waitForTimeout(1200);

    const text = (await s.page.locator('body').innerText()).replace(/\s+/g, ' ');

    return text.match(/[\d,]+ SHINY [\d,]+ XXL [\d,]+ XXS [\d,]+ ★ 100%/i)?.[0] ?? '';
  };

  /** How many species the Shiny Hunting filter in the PGSharp backup watches for. */
  const hunted = async () => {
    await s.go('integrations?tab=pgsharp');
    await s.page.waitForTimeout(900);

    return (await s.page.locator('main').innerText()).match(/Shiny Hunting\s+([\d,]+) species/)?.[1] ?? '?';
  };

  console.log(`A first visit: ${await counts()}; Shiny Hunting watches ${await hunted()} species.`);

  // Somebody else's export, opened by mistake. With none kept yet, nothing asks.
  await s.openExport(`${SYN}/complete-dex.json`);
  await s.page.waitForTimeout(2000);
  console.log(`An export opened: ${await counts()}`);

  await s.page.locator('.menu.phone .menu-toggle').click();
  await s.page.getByRole('button', { name: 'Forget', exact: true }).click();
  await s.page.waitForTimeout(200);

  const question = (await s.page.locator('dialog[open] form').innerText()).replace(/\s+/g, ' ');

  console.log('Forget asks:', question);
  console.log('Screenshot:', await s.shot('export-forget-question'));
  await s.page.locator('dialog[open] .replace-accept').click();
  await s.page.waitForTimeout(600);
  await s.page.keyboard.press('Escape');

  const after = await counts();

  console.log('Screenshot:', await s.shot('export-forget-leaves-marks'));
  console.log(`Forgotten: ${after}; Shiny Hunting watches ${await hunted()} species.`);
  console.log('Wanted: the marks go too, or the question says that the Pokédex keeps them, as the one about replacing does.');
  process.exitCode = /^0 SHINY/.test(after) || /Pokédex|marks/i.test(question) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
