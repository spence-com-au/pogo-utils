// Saving under a name already used replaces that filter. The dialog shows a line that says so, but does not tell a
// screen reader, which then hears the same "Saved" as for a new filter.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open, SYN } from '../harness/h.mjs';

const LIVE = '[aria-live]:not([aria-live=off]), [role=status], [role=alert], [role=log], output';
let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/three.json`, blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(5000);

  const openSave = async (search) => {
    await s.search(search);
    await page.waitForTimeout(400);
    await page.locator('.builder .save').focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
  };

  await openSave('shiny');
  await page.keyboard.type('Keepers');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1800);

  // A second search, saved under the same name.
  await page.locator('.meta .ghost').last().click();
  await openSave('4*');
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
  await page.keyboard.type('Keepers');
  await page.waitForTimeout(600);

  const seen = await page.evaluate((LIVE) => {
    const dialog = document.querySelector('dialog.naming[open]');
    const line = [...dialog.querySelectorAll('p')].find((p) => p.checkVisibility() && /replaces/i.test(p.textContent));
    const field = document.activeElement;
    const tied = [field.getAttribute('aria-describedby'), field.getAttribute('aria-errormessage')]
      .filter(Boolean)
      .flatMap((ids) => ids.split(/\s+/))
      .map((id) => document.getElementById(id)?.textContent ?? '');
    return {
      field: field.tagName,
      line: line?.textContent.trim() ?? null,
      live: line?.closest(LIVE) != null,
      tied,
      said: [...new Set(window.__said)],
    };
  }, LIVE);
  await s.shot('access-save-replaces');

  if (seen.field !== 'INPUT' || seen.line === null) throw new Error(`No such line on screen: ${JSON.stringify(seen)}`);

  await page.evaluate(() => (window.__said.length = 0));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  const after = await page.evaluate(() => ({
    said: [...new Set(window.__said)],
    named: [...document.querySelectorAll('.filters .saved')].filter((f) => /Keepers/.test(f.textContent)).length,
  }));

  console.log('On screen while typing the name:', seen.line);
  console.log('Said while typing it:', seen.said, '- tied to the name field:', seen.tied);
  console.log('Said after Enter:', after.said, '- filters named Keepers now:', after.named);
  console.log('Wanted: the line about replacing said, or read out with the name field.');
  const told = [...seen.said, ...seen.tied].some((words) => /replaces/i.test(words));
  process.exitCode = told ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
