// In a Pokémon's details, stepping to one with the same name and the same CP tells a screen reader nothing, as if the
// press had not worked. Only the name and the CP are said at a step.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { open, SYN } from '../harness/h.mjs';

const LIVE = '[aria-live]:not([aria-live=off]), [role=status], [role=alert], [role=log], output';
const FOLDER = new URL('../out/access', import.meta.url).pathname;
let s;

try {
  // Three of one species: the first two with one CP and different IVs, the third with another CP.
  const made = JSON.parse(readFileSync(`${SYN}/three.json`, 'utf8'));
  const [one] = made.pokemons;
  const like = (n, change) => ({ ...structuredClone(one), id: `${BigInt(one.id) + BigInt(n)}`, nickname: '', ...change });
  made.pokemons = [
    like(0, { cp: 900, individualAttack: 15, individualDefense: 15, individualStamina: 15 }),
    like(1, { cp: 900, individualAttack: 1, individualDefense: 2, individualStamina: 3 }),
    like(2, { cp: 700 }),
  ];
  mkdirSync(FOLDER, { recursive: true });
  writeFileSync(`${FOLDER}/same-cp.json`, JSON.stringify(made));

  s = await open({ size: 'desktop', route: 'search', exportFile: `${FOLDER}/same-cp.json`, blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(800);

  // Order by CP, so the two with one CP are side by side whatever order they were caught in.
  const labels = () => page.evaluate(() => [...document.querySelectorAll('button.mon')].map((b) => b.getAttribute('aria-label')));
  if ((await labels()).length !== 3) throw new Error(`Expected three cards: ${await labels()}`);
  const order = await labels();
  const at = order.findIndex((label, i) => label === order[i + 1]);
  if (at === -1) throw new Error(`The two alike are not side by side: ${order.join(' | ')}`);

  await page.locator('button.mon').nth(at).focus();
  await page.keyboard.press('Enter');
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

  const read = () => page.evaluate(() => {
    const dialog = document.querySelector('dialog.mon-detail[open]');
    return { name: dialog.querySelector('#monName').textContent.trim(), cp: dialog.querySelector('.cp').textContent.trim(), ivs: [...dialog.querySelectorAll('.bar .value')].map((v) => v.textContent).join('/') };
  });
  const before = await read();
  await page.locator('dialog.mon-detail .step.next').focus();
  await page.evaluate(() => (window.__said.length = 0));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const after = await read();
  const said = await page.evaluate(() => [...new Set(window.__said)]);

  if (before.ivs === after.ivs) throw new Error('The step did not open another Pokémon');

  console.log(`Open: ${before.name}, ${before.cp}, IVs ${before.ivs}. After Next Pokémon: ${after.name}, ${after.cp}, IVs ${after.ivs}.`);
  console.log(`Said at the step: ${JSON.stringify(said)}. Wanted: something that says another Pokémon is now open, such as its place in the results.`);
  process.exitCode = said.length === 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
