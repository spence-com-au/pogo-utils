// A link to the "Missing shiny" list on the Pokédex shows the friend who opens it a different list, and the page does
// not say so. Exits 1 while that is so, 0 once it is gone, 2 if a step could not be done.
import { BASE, open } from '../harness/h.mjs';

// Every form shiny but those of 12 species: made from every-form-shiny.json.
const EXPORT = new URL('../data/more/nearly-complete-shiny.json', import.meta.url).pathname;

const count = async (page) => (await page.locator('.dexhead .count').innerText()).replace(/\s+/g, ' ').trim();
const species = async (page) => page.locator('ul.grid li:not([hidden])').count();
let sender;
let friend;

try {
  sender = await open({ size: 'desktop', route: 'pokedex', exportFile: EXPORT, blockImages: !process.env.PICTURES });

  const { page } = sender;

  await page.waitForTimeout(2500);
  await page.locator('.modes .mode', { hasText: 'Shiny' }).click();
  await page.locator('.round.search').click();
  await page.locator('dialog[open] .chip', { hasText: 'Missing shiny' }).click();
  await page.locator('dialog[open] button.done').click();
  await page.waitForTimeout(800);

  const link = page.url();
  const [listed, says] = [await species(page), await count(page)];
  const footer = (await page.locator('footer').innerText()).replace(/\s+/g, ' ');

  await sender.shot('links-missing-list-sender');
  await sender.close();
  sender = undefined;

  friend = await open({ size: 'desktop', blockImages: !process.env.PICTURES });
  await friend.page.goto(link);
  await friend.page.waitForTimeout(1500);

  const [seen, seenSays] = [await species(friend.page), await count(friend.page)];

  // Whatever the page might say about it: any line on it that speaks of marks not being in the link.
  const told = /link[^.]*\b(not|without|never)\b[^.]*\bmark|marks?[^.]*\b(not|stays?|only)\b[^.]*\b(link|browser)/i.test(
    (await friend.page.locator('body').innerText()).replace(/\s+/g, ' '),
  );

  await friend.shot('links-missing-list-friend');
  console.log(`Link: ${link.replace(BASE, '')}`);
  console.log(`The sender's list: ${listed} species (${says}). The friend's list from the same link: ${seen} (${seenSays}).`);
  console.log(`The page says: "${/The link updates[^.]*\./.exec(footer)?.[0] ?? '(nothing about the link)'}"`);
  console.log(`It says the marks are not in the link: ${told ? 'yes' : 'no'} (want the same list, or a line that says so)`);
  process.exitCode = listed !== seen && !told ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await sender?.close();
  await friend?.close();
}
