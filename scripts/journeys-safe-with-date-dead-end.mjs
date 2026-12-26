// "What did I catch this month that can go?" Safe to transfer joined to a catch date gives neither a list of Pokémon
// nor a search to copy, and says nothing about what to do. Exits 1 while that holds, 0 once either is offered or the
// page says which part to change, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  s.page.setDefaultTimeout(8000);
  await s.search('caught(2016-01-01..2027) & filter(Safe to transfer)');

  const results = (await s.page.locator('.results').innerText()).replace(/\s+/g, ' ').trim();
  const cards = await s.page.locator('.results ul.mons li').count();
  const copyOff = await s.page.locator('.copy').isDisabled();
  const builder = (await s.page.locator('.builder').innerText()).replace(/\s+/g, ' ');
  const standIn = await s.page.locator('button', { hasText: 'Copy a search for these' }).count();

  console.log(`Under the box: ${results}`);
  console.log(`Cards: ${cards}. Copy: ${copyOff ? 'off' : 'on'}. Copy a search for these: ${standIn > 0 ? 'offered' : 'not offered'}.`);
  console.log(`About Copy: ${/This search uses.*?save it\./.exec(builder)?.[0] ?? 'nothing'}`);
  console.log('Want: a list of the ones that match but for the tag, or Copy on, or words on which part to change.');
  await s.shot('journeys-safe-with-date-dead-end');

  const helped = cards > 0 || !copyOff || standIn > 0 || /remove|take out|instead|open the filter/i.test(results);

  process.exitCode = helped ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
