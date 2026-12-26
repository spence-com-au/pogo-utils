// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Reads the two places that ask for a phone "with USB debugging on", then presses Connect with no phone to pick, which
// is what a reader whose phone has it off meets: the browser lists nothing, and the press ends as a cancelled one does.
import { open } from '../harness/h.mjs';

/** Any of these would tell a reader where the switch is, or what to look at when no phone is listed. */
const TELLS = /developer options|build number|settings\s*(>|→|,)|not (in the list|listed)|no phone (was )?(found|picked|listed)/i;
let s;

try {
  s = await open({ size: 'desktop', route: 'battle' });
  const { page } = s;

  const intro = page.locator('main p:visible, header p:visible', { hasText: 'USB debugging' }).first();
  await intro.waitFor();
  const battle = (await intro.innerText()).replace(/\s+/g, ' ');
  const links = await intro.locator('a').count();

  await page.locator('.menu.phone .menu-toggle').click();
  const panel = page.locator('.menu.phone .menu-panel');
  await panel.waitFor();
  const before = (await panel.innerText()).replace(/\s+/g, ' ');

  // Chrome answers a chooser closed with nothing picked with this error, an empty one included.
  await page.evaluate(() => {
    navigator.usb.requestDevice = () => Promise.reject(new DOMException('No device selected.', 'NotFoundError'));
  });
  await panel.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.waitForTimeout(2500);
  const after = (await panel.innerText()).replace(/\s+/g, ' ');
  await s.shot('words-usb-debugging');

  console.log(`Battle: ${battle} (${links} links)\n📱: ${before}\n📱 after an empty chooser: ${after === before ? 'the same as before' : after}`);

  const told = TELLS.test(battle) || links > 0 || TELLS.test(before) || TELLS.test(after);
  console.log(`${told ? 'It says' : 'Nothing says'} where USB debugging is, or why no phone was listed (want it said)`);
  process.exitCode = told ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
