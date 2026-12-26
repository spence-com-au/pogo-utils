// The site is updated while a battle runs on a real phone, and a page not opened yet in this tab is pressed. The site
// reloads itself to get the page's new script, so the browser asks whether to leave. Leaving ends the battle. Staying
// leaves that page, and every other one not opened yet, at "Loading…" for as long as the tab is open.
// No real phone is used: as in issue #2060's script, the demo phone gets another serial, so that the page takes it for
// a real one, and a stand-in for the battle's Worker says that it is playing until it is stopped.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { BASE, open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'events', blockImages: true, offlineExternal: true });

  const { page, context } = s;

  await context.route('**/demo-phone*.js', async (route) => {
    const response = await route.fetch();

    await route.fulfill({ response, body: (await response.text()).replace(/serial:\s*[\w$]+/, 'serial:"pixel"') });
  });
  await context.route('**/src/battle/worker*.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `addEventListener('message', ({ data }) => {
        if (data.type === 'start') postMessage({ type: 'started' });
        if (data.type === 'stop') postMessage({ type: 'stopped' });
      });`,
    }),
  );
  await s.go('battle');
  await page.locator('.menu.phone .menu-toggle').click();
  await page.getByRole('button', { name: 'Try the demo phone' }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByText('Running. Leave the phone alone').waitFor({ timeout: 15_000 });

  const press = async (title, wait) => {
    await page.locator(`a.tab[title="${title}"]`).click();
    await page.waitForTimeout(wait);

    const words = page.locator('.status.loading, .unloaded');

    return (await words.count()) ? (await words.first().innerText()).trim() : 'the page is there';
  };
  const asked = [];

  // The battle is not over, so the reader stays.
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.dismiss();
  });
  console.log(`A battle is running. Events pressed, opened before:  "${await press('Events', 1200)}", the browser asked ${asked.length} times`);

  // An update takes away the scripts this tab has not fetched yet, until the site's page itself is loaded again.
  let updated = true;

  await context.route(`${BASE}**`, (route) => {
    const request = route.request();

    updated &&= request.resourceType() !== 'document';

    return updated && /\/src\/[a-z]+-[A-Z0-9]{8}\.js$/i.test(request.url())
      ? route.fulfill({ status: 404, body: 'Not Found' })
      : route.fallback();
  });

  const first = await press('Map', 12_000);

  console.log(`The site is updated. Map pressed, not opened before: the browser asked whether to leave ${asked.length} time. Stayed. 12 s later: "${first}"`);
  console.log('Screenshot:', await s.shot('waiting-battle-update-stuck'));
  console.log(`  Map pressed again: "${await press('Map', 4000)}". Search pressed: "${await press('Search', 4000)}"`);

  const last = await press('Map', 2000);

  await press('Battle', 800);
  console.log(`  Battle: "${(await page.locator('main .status').first().innerText()).trim().slice(0, 60)}"`);
  console.log('Wanted: the page opens and the battle goes on, or it says that the site has been updated and what to do.');
  process.exitCode = asked.length > 0 || /^Loading/.test(last) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
