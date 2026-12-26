// In the Calendar an event's type is told by the colour of a small square alone: not in words, not in the tooltip and
// not to a screen reader. Cards and Tracks both write it.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'events', offlineExternal: true });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(1200);

  // What Cards writes for each event: its name and its type.
  const typeOf = new Map(
    await page.evaluate(() =>
      [...document.querySelectorAll('article.card')].map((card) => {
        const badge = card.querySelector('.badge, .type');
        return [card.querySelector('h3')?.textContent.trim(), badge?.textContent.trim()];
      }),
    ),
  );
  if (typeOf.size === 0 || [...typeOf.values()].every((type) => !type)) throw new Error('No types read off the cards');

  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.waitForTimeout(700);

  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const links = nodes
    .filter((node) => !node.ignored && node.role?.value === 'link')
    .map((node) => `${node.name?.value ?? ''} | ${node.description?.value ?? ''}`);
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('a.agenda-row')]
      .filter((row) => row.checkVisibility())
      .map((row) => ({ text: row.innerText.replace(/\s+/g, ' ').trim(), title: row.title, colour: getComputedStyle(row, '::before').backgroundColor })),
  );

  let told = 0;
  let checked = 0;
  const colours = new Map();
  for (const { text, title, colour } of rows) {
    const [name, type] = [...typeOf].find(([known]) => known && text.startsWith(known)) ?? [];
    if (!type) continue;
    checked++;
    colours.set(colour, type);
    const spoken = links.find((link) => link.startsWith(name)) ?? '';
    // An event whose own name holds its type, as "Lugia in 5-star Raid Battles" does, is told by its name.
    if (`${text} ${title} ${spoken}`.toLowerCase().includes(type.toLowerCase())) told++;
  }
  if (checked === 0) throw new Error('No event was matched between Cards and Calendar');

  await s.shot('access-calendar-type');
  await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'achromatopsia' });
  await page.waitForTimeout(200);
  await s.shot('access-calendar-type-no-colour');

  console.log(`${checked} rows, ${colours.size} colours of square: ${[...colours].map(([colour, type]) => `${type} ${colour}`).join('; ')}`);
  console.log(`${told} of ${checked} rows say their type in words, on screen, in the tooltip or to a screen reader. Wanted: all.`);
  process.exitCode = told === checked ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
