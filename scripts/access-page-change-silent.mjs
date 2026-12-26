// After a link inside a page opens another page, a screen reader is told "Loading…" and never which page opened. The
// keyboard is on nothing until the next Tab, which does start in the new page.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open, SYN } from '../harness/h.mjs';

const LIVE = '[aria-live]:not([aria-live=off]), [role=status], [role=alert], [role=log], output';
let s;

try {
  s = await open({ size: 'desktop', route: 'pokedex', exportFile: `${SYN}/three.json`, blockImages: true, offlineExternal: true });
  const { page } = s;
  page.setDefaultTimeout(6000);

  const watch = () =>
    page.evaluate((LIVE) => {
      window.__said = [];
      window.__watch?.disconnect();
      window.__watch = new MutationObserver((records) => {
        for (const { target, addedNodes } of records) {
          for (const node of [target, ...addedNodes]) {
            const live = (node.nodeType === 1 ? node : node.parentElement)?.closest?.(LIVE);
            const words = live?.textContent.trim();
            if (words && live.checkVisibility()) window.__said.push(words);
          }
        }
      });
      window.__watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    }, LIVE);

  const STEPS = [
    { from: 'pokedex?n=6', link: 'dialog.detail a[href*="search"]', to: 'Search', what: '"Search for it" in a Pokédex entry' },
    { from: 'integrations', tab: 'Live PokeMap', link: 'main a[href*="pokedex"]:visible', to: 'Pokédex', what: '"Pokédex" on Integrations' },
    { from: 'pokedex?s=pgsharp', link: 'dialog[open] a[href*="integrations"]', to: 'Integrations', what: '"Integrations" in the PGSharp filters' },
  ];
  let lost = 0;

  for (const { from, tab, link, to, what } of STEPS) {
    await s.go(from);
    await page.waitForTimeout(1200);
    if (tab) await page.getByRole('tab', { name: tab }).click();
    const it = page.locator(link).first();
    await it.waitFor({ state: 'visible' });
    await it.focus();
    await watch();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1500);
    const now = await page.evaluate(() => ({
      title: document.title,
      focus: document.activeElement === document.body ? 'nothing' : document.activeElement.outerHTML.slice(0, 80),
      said: [...new Set(window.__said)],
    }));
    if (!now.title.startsWith(to)) throw new Error(`${what} did not open ${to}: ${now.title}`);
    const named = now.focus !== 'nothing' || now.said.some((words) => words.includes(to));
    if (!named) lost++;
    console.log(`${what}: the page is now "${now.title}"; the focus is on ${now.focus}; said: ${JSON.stringify(now.said)}`);
  }

  console.log(`\n${lost} of ${STEPS.length} links left the keyboard on nothing and said no word of the new page. Wanted: none.`);
  process.exitCode = lost === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
