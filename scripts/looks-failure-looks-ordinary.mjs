// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens a good export and then a damaged one through the phone panel, and restores a good and a bad backup in Settings.
// Is the line that says it failed drawn any differently from the lines that say all is well? Search's own refusal, in a
// red box, is shown beside them.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, context: { deviceScaleFactor: 2 } });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(1500);

  /** How the last words under `root` are painted: their colour, weight, ground and edge, up to the panel around them. */
  const look = (root) =>
    page.locator(root).first().evaluate((node) => {
      const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let last = null;
      while (walk.nextNode()) if (walk.currentNode.data.trim()) last = walk.currentNode;
      const paints = [];
      for (let at = last.parentElement; at !== null && !at.matches('.menu-section'); at = at.parentElement) {
        const { backgroundColor, borderLeftWidth, borderLeftColor } = getComputedStyle(at);
        paints.push(/rgba\(0, 0, 0, 0\)/.test(backgroundColor) ? '' : backgroundColor, borderLeftWidth === '0px' ? '' : borderLeftColor);
      }
      const { color, fontWeight, fontSize } = getComputedStyle(last.parentElement);
      return { says: last.data.trim(), paint: [color, fontWeight, fontSize, ...paints].filter(Boolean).join(' ') };
    });
  const pick = async (button, file) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: button }).first().click()]);
    await chooser.setFiles(file);
    await page.waitForTimeout(1200);
  };
  const crop = async (name, one) => {
    const box = await page.locator(one).first().boundingBox();
    await s.shot(name, { clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } });
  };
  let alike = 0;
  const tell = (where, good, bad) => {
    const same = good.paint === bad.paint;
    alike += same ? 1 : 0;
    console.log(`${where}\n  went well: "${good.says.slice(0, 76)}"\n  failed:    "${bad.says.slice(0, 76)}"\n  ${same ? `both drawn alike: ${bad.paint}` : `drawn apart: ${good.paint} against ${bad.paint}`}`);
  };

  await page.locator('.menu.phone .menu-toggle').click();
  await page.waitForTimeout(300);
  const good = await look('.menu.phone section[aria-labelledby="phone-yours"] .menu-note');
  await crop('looks-failure-1-well', '#phone-panel, .menu.phone .menu-panel');
  await pick(/^Open PGSStats\.json$/, `${SYN}/truncated.json`);
  tell('📱', good, await look('.menu.phone section[aria-labelledby="phone-yours"] .menu-note'));
  await crop('looks-failure-2-failed', '#phone-panel, .menu.phone .menu-panel');
  await page.keyboard.press('Escape');

  // Settings answers under its own buttons: a backup just made here goes back in, and another site's is refused.
  await page.locator('.menu.settings .menu-toggle').click();
  await page.waitForTimeout(300);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  await pick('Import', await download.path());
  const restored = await look('.menu.settings .menu-status');
  await pick('Import', `${SYN}/backup-other-site.json`);
  tell('Settings', restored, await look('.menu.settings .menu-status'));
  await crop('looks-failure-4-settings', '#settings-panel');
  await page.keyboard.press('Escape');

  await s.search('shiny & (4*');
  const refusal = page.locator('.broken').first();
  await refusal.waitFor();
  console.log(`Search refuses a search it cannot read in ${await refusal.evaluate((one) => getComputedStyle(one).backgroundColor)} with a bar of ${await refusal.evaluate((one) => getComputedStyle(one).borderLeftColor)}`);
  await crop('looks-failure-3-search', '.output');

  console.log(`Failures drawn just as a success is: ${alike} of 2 (want 0)`);
  process.exitCode = alike === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
