// A Pokédex entry has two on-off buttons called "Shiny": one draws the shiny picture, the other marks that you have the
// shiny. In the Shiny list, one that you lack reads as both on and off.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'pokedex', exportFile: `${SYN}/casual-300.json` });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await s.go('pokedex?m=shiny&n=6');
  await page.locator('dialog.detail[open]').waitFor();
  await page.waitForTimeout(1500);

  // What a screen reader is told of each button in the entry.
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const inDialog = (node) => {
    for (let at = node; at; at = byId.get(at.parentId)) if (at.role?.value === 'dialog') return true;
    return false;
  };
  const buttons = nodes
    .filter((node) => !node.ignored && node.role?.value === 'button' && inDialog(node))
    .map((node) => ({
      name: node.name?.value ?? '',
      about: node.description?.value ?? '',
      pressed: node.properties?.find(({ name }) => name === 'pressed')?.value.value,
    }));
  await s.shot('access-two-shiny');

  if (buttons.length === 0) throw new Error('No buttons read in the entry');

  const switches = buttons.filter(({ pressed }) => pressed !== undefined);
  for (const { name, about, pressed } of switches) {
    console.log(`"${name}", ${pressed === 'true' || pressed === true ? 'pressed' : 'not pressed'}${about && about !== name ? `, described as "${about}"` : ''}`);
  }

  const same = switches.filter(({ name }) => /^\W*shiny\W*$/i.test(name));
  console.log(`${same.length} on-off buttons are called just "Shiny". Wanted: one at most, the other named for what it does.`);
  process.exitCode = same.length > 1 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
