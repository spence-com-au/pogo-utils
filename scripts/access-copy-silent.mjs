// The main Copy button on Search says "Copied" on screen for a moment, but nothing tells a screen reader.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open, SYN } from '../harness/h.mjs';

const LIVE = '[aria-live]:not([aria-live=off]), [role=status], [role=alert], [role=log], output';
let s;

try {
  s = await open({
    size: 'desktop',
    route: 'search',
    exportFile: `${SYN}/three.json`,
    blockImages: true,
    context: { permissions: ['clipboard-read', 'clipboard-write'] },
  });
  const { page } = s;
  page.setDefaultTimeout(5000);
  await s.search('shiny');
  await page.waitForTimeout(1000);

  // Everything a live region comes to hold from here on is what a screen reader is told.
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

  const press = async (name) => {
    await page.evaluate(() => (window.__said.length = 0));
    await page.locator(name).focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    return page.evaluate((name) => ({
      label: document.querySelector(name)?.getAttribute('aria-label'),
      said: [...new Set(window.__said)],
    }), name);
  };

  const copy = await press('.builder .copy');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  await s.shot('access-copy-silent', { clip: { x: 200, y: 60, width: 880, height: 180 } });

  if (copy.label !== 'Copied' || clip !== 'shiny') throw new Error(`Copy did not work: ${JSON.stringify(copy)} ${clip}`);

  // The Save button beside it, for comparison.
  await page.waitForTimeout(1600);
  await page.locator('.builder .save').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.locator('dialog.naming input').first().fill('Mine');
  await page.evaluate(() => (window.__said.length = 0));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => [...new Set(window.__said)]);

  console.log('After Copy the button is labelled', copy.label, 'and a screen reader is told', copy.said);
  console.log('After Save a screen reader is told', saved);
  console.log('Wanted: the word "Copied" said after Copy, as "Saved" is after Save.');
  process.exitCode = copy.said.some((words) => /copied/i.test(words)) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
