// Copy on a phone whose browser refuses the clipboard. The refusal is the browser's own: Chromium's clipboard
// permission is set to denied, and nothing on the page is replaced. Copy a search for these, on the same page, is the
// control: it falls back on the older way to copy. Exits 1 while Copy copies nothing and leaves nothing to copy by
// hand, 0 once it does either, 2 if a step could not be done.
import { BASE, open, SYN } from '../harness/h.mjs';

let s;

async function deny({ page, context, browser }) {
  await context.clearPermissions();
  const cdp = await browser.newBrowserCDPSession();
  const { browserContextIds } = await cdp.send('Target.getBrowserContexts');

  for (const browserContextId of browserContextIds) {
    for (const permission of [{ name: 'clipboard-write' }, { name: 'clipboard-write', allowWithoutSanitization: true }]) {
      await cdp.send('Browser.setPermission', { permission, setting: 'denied', origin: new URL(BASE).origin, browserContextId });
    }
  }

  const state = await page.evaluate(async () => (await navigator.permissions.query({ name: 'clipboard-write' })).state);

  if (state !== 'denied') {
    throw new Error(`the clipboard is ${state}, not denied`);
  }
}

try {
  // The control: the other way to copy on this page works where the clipboard is refused.
  s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  await deny(s);
  await s.search('level(50)');
  await s.page.waitForTimeout(600);
  await s.page.getByRole('button', { name: 'Copy a search for these' }).tap();
  await s.page.waitForTimeout(1500);

  const other = (await s.page.locator('.stand-in').innerText()).replace(/\s+/g, ' ');

  await s.close();

  s = await open({ size: 'phone', ua: 'android', route: 'search', blockImages: true });
  await deny(s);
  await s.search('shiny & (4*, lucky)');

  const copy = s.page.locator('.output .buttons .copy');

  await copy.tap();
  await s.page.waitForTimeout(300);

  const label = await copy.getAttribute('aria-label');
  const colour = await copy.evaluate((button) => getComputedStyle(button).backgroundColor);

  await s.shot('verify-box-words-refused-phone');

  const seen = await s.page.evaluate(() => {
    const at = getSelection()?.anchorNode;
    const element = at?.nodeType === Node.TEXT_NODE ? at.parentElement : at;
    const box = element?.getBoundingClientRect?.();

    return box === undefined ? 'nothing' : `${Math.round(box.width)} by ${Math.round(box.height)} pixels`;
  });

  await s.page.waitForTimeout(1500);

  const later = await copy.getAttribute('aria-label');

  console.log(`Copy a search for these: ${other}`);
  console.log(`Copy: says "${label}" on ${colour}, then "${later}". What it selected measures ${seen}.`);
  process.exitCode = label !== 'Copied' && /^1 by 1 /.test(seen) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
