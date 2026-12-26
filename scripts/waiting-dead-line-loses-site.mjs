// The connection has gone while the browser still says it is online, as on a train or on a hotel's Wi-Fi. Pressing a
// page not opened before in this tab swaps the whole site for the browser's own error page, and the search that was on
// screen goes with it. With the connection switched off outright, the same press is answered in words.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

/** What is left of the site after a press on Map: the address the browser is at, its top bar and what it says. */
async function press(how) {
  const s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/three.json`, blockImages: true });

  try {
    await s.search('shiny');

    if (how === 'switched off') {
      await s.context.setOffline(true);
    } else {
      // Nothing answers from here on, and the browser has not noticed.
      await s.context.route('**/*', (route) => route.abort('internetdisconnected'));
    }

    const online = await s.page.evaluate(() => navigator.onLine);

    await s.page.locator('a.tab[title="Map"]').tap();
    await s.page.waitForTimeout(3500);

    const left = await s.page.evaluate(() => ({
      at: location.href.startsWith('chrome-error:') ? "the browser's own error page" : `the site, ${location.hash}`,
      tabs: document.querySelectorAll('a.tab').length,
      says: (document.querySelector('main, .unloaded') ?? document.body).innerText.replace(/\s+/g, ' ').trim().slice(0, 160),
    }));

    console.log(`Connection ${how}, the browser says ${online ? 'online' : 'offline'}. Map pressed: ${left.at}, ${left.tabs} tabs in the top bar.`);
    console.log(`  Under the bar: "${left.says || '(nothing of the site)'}"`);
    console.log('  Screenshot:', await s.shot(`waiting-dead-line-${how.replace(' ', '-')}`));

    return left;
  } finally {
    await s.close();
  }
}

try {
  await press('switched off');

  const { tabs } = await press('dead');

  console.log('Wanted: the site stays, with the same words as with the connection switched off.');
  process.exitCode = tabs === 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
}
