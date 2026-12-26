// Importing a backup says "Restored 8 saved items.", counting the site's own records rather than anything the reader
// saved: 8 for a backup with 2,000 Pokémon in it, 3 for one made on a first visit with nothing saved.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { readFileSync } from 'node:fs';
import { open, SYN } from '../harness/h.mjs';

const OUT = new URL('../out/out', import.meta.url).pathname;
let s;

/** The names of the records in a backup, which is what the message counts. */
const records = (file) => {
  const { keys, databases } = JSON.parse(readFileSync(file, 'utf8'));
  const names = (node, path = []) =>
    typeof node === 'object' && node !== null && !Array.isArray(node) && !('$value' in node) && path.length < 3
      ? Object.entries(node).flatMap(([name, inner]) => names(inner, [...path, name]))
      : [path.join(' ')];

  return [...names(keys), ...Object.keys(databases)];
};

/** Opens `exportFile` where there is one, presses Export and saves the backup as `name`. */
async function backup(name, exportFile) {
  s = await open({ size: 'phone', route: 'search', exportFile, blockImages: true });
  await s.page.waitForTimeout(1500);
  await s.page.locator('.menu.settings .menu-toggle').click();

  const [download] = await Promise.all([
    s.page.waitForEvent('download'),
    s.page.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);

  await download.saveAs(`${OUT}/${name}.json`);
  await s.close();

  return `${OUT}/${name}.json`;
}

/** Imports `file` into another browser, and answers what ⚙️ says. */
async function restored(file) {
  s = await open({ size: 'phone', route: 'search', blockImages: true });
  await s.page.locator('.menu.settings .menu-toggle').click();

  const [chooser] = await Promise.all([
    s.page.waitForEvent('filechooser'),
    s.page.getByRole('button', { name: 'Import', exact: true }).click(),
  ]);

  await chooser.setFiles(file);
  await s.page.waitForFunction(() => document.querySelector('#settings-panel .menu-status').innerText !== '');
  await s.page.waitForTimeout(1500);

  return (await s.page.locator('#settings-panel .menu-status').innerText()).trim();
}

try {
  const nothing = await backup('first-visit-backup');
  const first = await restored(nothing);

  console.log(`A backup made on a first visit, nothing saved: "${first}" (${records(nothing).join(', ')})`);
  await s.close();

  const pokemon = await backup('synthetic-backup', `${SYN}/typical-2000.json`);
  const second = await restored(pokemon);
  const heading = (await s.page.locator('main').innerText()).replace(/\s+/g, ' ').match(/[\d,]+ of [\d,]+ match/)?.[0];

  console.log(`A backup with 2,000 Pokémon: "${second}" (${records(pokemon).join(', ')})`);
  console.log('Search then says:', heading);
  console.log('Screenshot:', await s.shot('export-import-counts-items'));
  console.log('Wanted: what came back in the reader’s words, such as "Restored your 2,000 Pokémon and your Pokédex marks."');
  process.exitCode = [first, second].some((said) => /Restored \d+ saved items?\./.test(said)) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
