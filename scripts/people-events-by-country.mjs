// Searching Events for a country says "No events to show", though the site lists an event there and knows the country.
//
// The search looks at an event's name and nothing else. The Map keeps the country of each place an event is tied to,
// and finds "Pokémon Fossil Museum — Gwangju" under South Korea.
//
// Types each country that holds an event's place into the Events search, then into the Map's filter.
//
// Exits 1 while a country with an event on the Map finds no card on Events, 0 once each finds one, and 2 where the
// Map ties no event to any of these countries, so that there is nothing to check.
import { open } from '../harness/h.mjs';

const COUNTRIES = ['South Korea', 'Japan', 'Taiwan', 'Philippines', 'United States', 'Thailand', 'Hong Kong'];

let s;

try {
  s = await open({ size: 'phone', route: 'events', context: { deviceScaleFactor: 2 } });

  const { page } = s;
  await page.waitForTimeout(1500);

  const cards = new Map();
  const box = page.locator('input[type=search]').first();

  for (const country of COUNTRIES) {
    await box.fill(country);
    await page.waitForTimeout(350);
    cards.set(country, await page.locator('.card').count());

    if (country === 'South Korea') {
      await s.shot('people-events-by-country');
    }
  }

  await s.go('map');
  await page.waitForTimeout(1500);

  const filter = page.locator('input[placeholder^="Filter routes"]');
  let wrong = 0;
  let tied = 0;

  for (const country of COUNTRIES) {
    await filter.fill(country);
    await page.waitForTimeout(350);

    const events = [...new Set(await page.locator('.eventline:visible').allInnerTexts())].map((text) => text.trim());
    const found = cards.get(country);

    tied += events.length > 0 ? 1 : 0;
    wrong += events.length > 0 && found === 0 ? 1 : 0;
    console.log(`${country}: ${found === 0 ? 'No events to show' : `${found} card${found === 1 ? '' : 's'}`} on Events. The Map has ${events.length}: ${events.join('; ')}`);
  }

  if (tied === 0) {
    throw new Error('the Map ties no event to any of these countries, so there is nothing to check');
  }

  console.log(`Want: every one of the ${tied} countries with an event finds it. Got: ${wrong} find none.`);
  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
