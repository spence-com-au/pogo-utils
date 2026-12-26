// A search still being written, with a bracket open, is gone after a look at another tab, after Back and after a reload.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open, SYN } from '../harness/h.mjs';

const TEXT = '(pikachu, eevee, snorlax & shiny';
let s;

try {
  s = await open({ size: 'phone', route: 'events', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;

  /** What is left of the text on Search: in the box, on the pills' line, or quoted in a message. */
  const left = async () => {
    const box = page.locator('#query');

    return [
      (await box.isVisible()) ? await box.inputValue() : '',
      ...(await page.locator('.output .broken:visible').allInnerTexts()),
      ...(await page.locator('.pills').allInnerTexts()),
    ].join(' | ');
  };

  const tab = (name) => page.locator(`nav.topnav a[href^="#/${name}"]`).tap();
  let lost = 0;

  for (const [how, leave] of [
    ['a look at the Pokédex tab and back', async () => { await tab('pokedex'); await page.waitForTimeout(700); await tab('search'); }],
    ['Back and Forward', async () => { await page.goBack(); await page.waitForTimeout(500); await page.goForward(); }],
    ['a reload', async () => { await page.reload(); }],
  ]) {
    await tab('events');
    await page.waitForTimeout(400);
    await tab('search');
    await page.waitForTimeout(600);
    await page.locator('.builder .add').tap();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(TEXT);
    await page.waitForTimeout(1200);

    const before = await left();

    if (!before.includes(TEXT)) {
      throw new Error(`The text did not go in: ${before}`);
    }

    if (how.startsWith('a look')) {
      await s.shot('monkey-unread-search-lost-before');
    }

    await leave();
    await page.waitForTimeout(1500);

    const after = await left();
    const kept = after.includes(TEXT);

    if (how.startsWith('a look')) {
      await s.shot('monkey-unread-search-lost-after');
    }

    lost += kept ? 0 : 1;
    console.log(`After ${how}: ${kept ? 'kept' : 'gone'} - Search shows ${JSON.stringify(after.replace(/\s+/g, ' ').trim())}`);
  }

  console.log(`Lost ${lost} of 3 ways (want 0)`);
  process.exitCode = lost === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
