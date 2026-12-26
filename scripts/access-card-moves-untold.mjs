// A card on Search prints the Pokémon's moves, but what a screen reader is told of the card leaves them out, even after
// the Special moves filter, where a move is why the card is on the list.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/typical-2000.json`, blockImages: true, offlineExternal: true });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(800);

  const fold = page.locator('button.fold', { hasText: /filters/i });
  if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
  await page.locator('button').filter({ hasText: /^Special moves/ }).first().click();
  await page.waitForTimeout(700);
  const heading = (await page.locator('#resultsLabel').innerText()).replace(/\s+/g, ' ');

  const shown = await page.locator('.slot > button').evaluateAll((cards) =>
    cards.map((card) => [...card.querySelectorAll('.move')].map((move) => move.textContent.replace(/^[\s/]+|\s*\(legacy\)/g, '').trim())),
  );

  // What each card is called and described as, as the browser hands it to a screen reader.
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const told = nodes
    .filter((node) => !node.ignored && node.role?.value === 'button' && /\bCP \d/.test(node.name?.value ?? ''))
    .map((node) => [node.name.value, node.description?.value].filter(Boolean).join('. '));

  if (shown.length === 0 || told.length !== shown.length) throw new Error(`${shown.length} cards on the page and ${told.length} told.`);
  const untold = shown.filter((moves, at) => moves.length > 0 && !moves.every((move) => told[at].includes(move)));
  console.log(`${heading}. ${shown.length} cards drawn.`);
  for (let at = 0; at < 3; at++) console.log(`  On screen: ${shown[at].join(' / ')}. Told: ${told[at]}`);
  console.log(`Cards whose moves are on screen and not told: ${untold.length} of ${shown.length}. Wanted: 0.`);
  await page.locator('#resultsLabel').scrollIntoViewIfNeeded();
  await s.shot('access-card-moves');
  process.exitCode = untold.length === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
