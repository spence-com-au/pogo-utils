// The notes under the Search box say why a search cannot be copied, or that the game reads it another way. None is told
// to a screen reader, and Copy leaves the Tab order without a word.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open, SYN } from '../harness/h.mjs';

const LIVE = '[aria-live]:not([aria-live=off]), [role=status], [role=alert], [role=log], output';
const CASES = [
  { search: 'level(50) & shiny', note: /can't be copied/i },
  { search: 'filter(nosuch) & shiny', note: /can't be copied/i },
  { search: '!counter', note: /the game reads this/i },
  { search: '!pikachu & !charizard', compact: true, note: /matches only the species/i },
];
let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/three.json`, blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(5000);
  await page.waitForTimeout(500);
  await page.evaluate((LIVE) => {
    window.__said = [];
    new MutationObserver((records) => {
      for (const { target, addedNodes } of records) {
        for (const node of [target, ...addedNodes]) {
          const live = (node.nodeType === 1 ? node : node.parentElement)?.closest?.(LIVE);
          const words = live?.textContent.trim();
          if (words && live.checkVisibility()) window.__said.push(words);
        }
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  }, LIVE);

  let silent = 0;

  for (const { search, note, compact } of CASES) {
    if (compact) await page.locator('.meta input[type=checkbox]').check();
    await page.evaluate(() => (window.__said.length = 0));
    await s.search(search);
    await page.waitForTimeout(900);
    const shown = await page.evaluate(
      () =>
        [...document.querySelectorAll('section[aria-label="The search"] :is(p, .rewritten)')]
          .filter((p) => p.checkVisibility() && p.textContent.trim() !== '')
          .map((p) => p.textContent.trim().replace(/\s+/g, ' ')),
    );
    const said = await page.evaluate(() => [...new Set(window.__said)]);
    // Where Tab goes from the box, and whether what it lands on is described by the note.
    await page.locator('.builder .add').first().focus();
    await page.keyboard.press('Tab');
    const next = await page.evaluate(() => {
      const it = document.activeElement;
      const about = (it.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      return {
        name: it.getAttribute('aria-label') ?? it.textContent.trim(),
        about: about.map((id) => document.getElementById(id)?.textContent ?? ''),
      };
    });

    if (!shown.some((words) => note.test(words))) throw new Error(`No note on screen for ${search}: ${shown}`);

    const told = [...said, ...next.about].some((words) => note.test(words));
    if (!told) silent++;
    console.log(`${search}\n  on screen: ${shown.join(' / ')}\n  said: ${JSON.stringify(said)}\n  the first Tab lands on: ${next.name}\n  the note is told: ${told}`);
    if (search.startsWith('level')) await s.shot('access-search-note', { clip: { x: 200, y: 60, width: 880, height: 220 } });
  }

  console.log(`\n${silent} of ${CASES.length} notes were not told to a screen reader. Wanted: none.`);
  process.exitCode = silent === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
