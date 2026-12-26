// A link to a search that uses one of your own filters by name finds other Pokémon in a browser whose own filter of
// that name is different, and nothing says so. Exits 1 while that is so, 0 once it is gone, 2 if a step could not be
// done.
import { BASE, open, SYN } from '../harness/h.mjs';

const EXPORT = `${SYN}/casual-300.json`;
const NAME = 'Transfer';
let s;

const heading = async (page) => (await page.locator('#resultsLabel').innerText()).replace(/\s+/g, ' ').trim();
const matches = (text) => /^([\d,]+) of/.exec(text)?.[1];

async function type(page, text) {
  await page.goto('about:blank');
  await page.goto(`${BASE}#/search`);
  await page.waitForTimeout(1200);
  await page.locator('.builder .add').first().click();
  await page.locator('#query').fill(text);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
}

/** Save the search in the box as a filter of the reader's own, as the star button does. */
async function save(page, text) {
  await type(page, text);
  await page.locator('.output .save').click();
  await page.locator('dialog[open]').getByLabel('Name').fill(NAME);
  await page.locator('dialog[open] button[type=submit], dialog[open] button.confirm').last().click();
  await page.waitForTimeout(400);
}

try {
  // On the computer: the filter as it is now, and a search that uses it by name.
  s = await open({ size: 'desktop', route: 'search', exportFile: EXPORT, blockImages: !process.env.PICTURES });
  await s.page.waitForTimeout(2000);
  await save(s.page, '0*,1* & !shiny & !favorite & !legendary');
  await type(s.page, `filter(${NAME}) & !traded`);

  const link = s.page.url();
  const sent = await heading(s.page);

  await s.shot('links-same-filter-name-computer');
  await s.close();

  // On the phone: an earlier version of the same filter, and the link opened.
  s = await open({ size: 'phone', route: 'search', exportFile: EXPORT, blockImages: !process.env.PICTURES });
  await s.page.waitForTimeout(2000);
  await save(s.page, '0*,1*,2*,3*');
  await s.page.goto('about:blank');
  await s.page.goto(link);
  await s.page.waitForTimeout(1500);

  const got = await heading(s.page);
  const pills = await s.page.locator('.pills .pill .name').allInnerTexts();
  const said = (await s.page.locator('.output p:not([hidden])').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  const copy = await s.page.locator('.output .copy, .output button').first().isEnabled();

  await s.shot('links-same-filter-name-phone');
  console.log(`Link: ${link.replace(BASE, '')}`);
  console.log(`Sent from the computer: ${sent}. Opened on the phone: ${got}, pills ${pills.join(' & ')}.`);
  console.log(`Said under the box: ${said.length ? said.join(' | ') : 'nothing'}. Copy is ${copy ? 'on' : 'off'}.`);
  console.log('Want the same Pokémon, or a line saying that this browser has its own filter of that name.');

  const told = said.some((line) => line.includes(NAME));

  process.exitCode = matches(sent) !== matches(got) && !told ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
