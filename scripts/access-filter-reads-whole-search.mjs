// Pressing a filter puts one pill in the Search box, but a screen reader is read the whole search the filter stands for:
// over 500 characters for Legacy moves.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open, SYN } from '../harness/h.mjs';

const LIVE = '[aria-live]:not([aria-live=off]), [role=status], [role=alert], [role=log], output';
const LONG = 200;
let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(5000);
  await page.waitForTimeout(500);
  await page.locator('#filtersLabel button.fold').click();
  await page.waitForTimeout(400);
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

  const names = await page.evaluate(() => [...document.querySelectorAll('.filters .saved')].map((f) => f.querySelector('button:not(.grip):not(.drop)')?.innerText.split('\n')[0]));
  let longest = 0;

  for (const name of names) {
    await page.locator('.meta .ghost').last().click();
    await page.waitForTimeout(400);
    await page.evaluate(() => (window.__said.length = 0));
    await page.locator('.filters .saved', { hasText: name }).locator('button:not(.grip):not(.drop)').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    const { said, pills } = await page.evaluate(() => ({
      said: [...new Set(window.__said)],
      pills: [...document.querySelectorAll('.pills .pill')].map((p) => p.innerText.replace(/\s+/g, ' ').trim()),
    }));
    const most = Math.max(0, ...said.map((words) => words.length));
    longest = Math.max(longest, most);
    console.log(`${name}: the box shows ${pills.join(' ')}; said: ${said.map((words) => (words.length > 60 ? `${words.slice(0, 57)}... (${words.length} characters, ${words.split(/[,&|]/).length} terms)` : words)).join(' | ')}`);
    if (name === 'Legacy moves') await s.shot('access-legacy-one-pill', { clip: { x: 200, y: 60, width: 880, height: 560 } });
  }

  console.log(`\nThe longest thing read out is ${longest} characters. Wanted: what the box shows, under ${LONG}.`);
  process.exitCode = longest > LONG ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
