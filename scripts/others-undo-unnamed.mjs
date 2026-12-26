// Dismissing two events or more leaves a row "Undo Dismissed" for each, all the same: nothing on the page says which
// event a row brings back. A screen reader is told the name, so the page has it to show.
// Exits 1 while the rows cannot be told apart, 0 once they can, 2 if a step fails.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'events', now: '2026-12-26T10:35:00+11:00', blockImages: true });
  const { page } = s;
  await page.locator('article.card').first().waitFor();

  for (let i = 0; i < 3; i += 1) {
    await page.locator('article.card .dismiss').first().tap();
    await page.waitForTimeout(400);
  }

  const rows = await page.$$eval('.undo-row', (all) =>
    all.map((row) => ({
      shown: row.innerText.replace(/\s+/g, ' ').trim(),
      told: row.querySelector('button').getAttribute('aria-label'),
      title: row.querySelector('button').title || row.title,
    })),
  );
  await s.shot('others-undo-unnamed');

  if (rows.length < 2) {
    throw new Error(`${rows.length} undo rows were drawn`);
  }

  for (const { shown, told } of rows) {
    console.log(`On the page: "${shown}". To a screen reader: ${told}`);
  }

  console.log('Wanted: each row names its event, such as "Undo · Dismissed Winter Holiday 2026".');
  process.exitCode = new Set(rows.map(({ shown }) => shown)).size < rows.length ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
