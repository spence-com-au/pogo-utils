// Where the browser will not save anything, 📱 still says the shiny, XXL, XXS and 100% ones "are marked on the Pokédex",
// and the Pokédex counts none of them.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  let wrong = 0;

  for (const how of ['full', 'blocked']) {
    s = await open({ size: 'phone', route: 'search', blockImages: true });
    await s.context.addInitScript((how) => {
      if (how === 'full') {
        Storage.prototype.setItem = () => {
          throw new DOMException('', 'QuotaExceededError');
        };
      } else {
        for (const store of ['localStorage', 'indexedDB']) {
          Object.defineProperty(window, store, {
            get() {
              throw new DOMException('Access is denied for this document.', 'SecurityError');
            },
          });
        }
      }
    }, how);
    await s.page.reload();
    await s.page.waitForTimeout(600);
    await s.openExport(`${SYN}/complete-dex.json`, { keepPanel: true });
    await s.page.waitForTimeout(1500);

    const note = (await s.page.locator('section[aria-labelledby="phone-yours"] .menu-note').innerText()).replace(/\s+/g, ' ');

    if (how === 'blocked') {
      console.log('Screenshot:', await s.shot('export-marks-not-saved-panel'));
    }

    await s.page.keyboard.press('Escape');
    await s.page.evaluate(() => (location.hash = '#/pokedex'));
    await s.page.waitForTimeout(1500);

    const counts = (await s.page.locator('body').innerText())
      .replace(/\s+/g, ' ')
      .match(/[\d,]+ SHINY [\d,]+ XXL [\d,]+ XXS [\d,]+ ★ 100%/i)?.[0];

    console.log(`Storage ${how}. 📱 says: ${note}`);
    console.log(`  The Pokédex says: ${counts} (904 shiny ones are in the file)`);

    if (/are marked on the Pokédex/.test(note) && /^0 SHINY/.test(counts ?? '')) {
      wrong += 1;
    }

    if (how === 'blocked') {
      console.log('Screenshot:', await s.shot('export-marks-not-saved-pokedex'));
    }

    await s.close();
    s = undefined;
  }

  console.log('Wanted: the sentence only where the marks were made.');
  process.exitCode = wrong === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
