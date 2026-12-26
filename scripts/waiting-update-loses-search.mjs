// A search is built, another page is looked at and Search pressed again: the search is still there. Not so once the
// site has been updated: it then loads itself again as the first page not opened before is pressed, and the Search tab
// opens an empty search. The one built is only in the browser's history, two steps back.
// The same happens where a phone loads a tab again that it threw away. That is printed too, and does not decide the exit
// code.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { BASE, open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true, offlineExternal: true });

  const { page } = s;
  const search = async () =>
    `${(await page.locator('#resultsLabel, section.results h2').first().innerText()).replace(/\s+/g, ' ')} (${await page.evaluate(() => location.hash)})`;
  const press = async (title) => {
    await page.locator(`a.tab[title="${title}"]`).click();
    await page.waitForTimeout(2000);
  };
  const build = async () => {
    await s.go('search');
    await page.waitForTimeout(800);
    await s.search('shiny & cp1000-');
  };

  await page.waitForTimeout(2000);
  await build();
  console.log('The search built:                             ', await search());
  await press('Integrations');
  await press('Search');
  console.log('Integrations opened, Search pressed:          ', await search());

  // A phone that threw the tab away loads the page it was on again.
  await press('Integrations');
  await page.reload();
  await page.waitForTimeout(1500);
  await press('Search');

  console.log('The same with the tab loaded again in between:', await search());

  // An update takes away the scripts this tab has not fetched yet, until the site's page itself is loaded again.
  await build();

  let updated = true;

  await s.context.route(`${BASE}**`, (route) => {
    const request = route.request();

    updated &&= request.resourceType() !== 'document';

    return updated && /\/src\/[a-z]+-[A-Z0-9]{8}\.js$/i.test(request.url())
      ? route.fulfill({ status: 404, body: 'Not Found' })
      : route.fallback();
  });
  await press('Battle');
  await press('Search');

  const after = await search();

  console.log('The site updated, Battle opened for the first time, Search pressed:', after);
  console.log('Screenshot:', await s.shot('waiting-update-loses-search'));
  console.log('Wanted: the search that was built, each time.');
  process.exitCode = /shiny/.test(after) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
