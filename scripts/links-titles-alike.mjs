// Every search has the same title, and so has every Pokédex view, event and place on the map, so tabs, bookmarks and
// the browser's history cannot be told apart. Exits 1 while that is so, 0 once it is gone, 2 if a step could not be
// done.
import { BASE, open } from '../harness/h.mjs';

const VIEWS = {
  Search: ['q=A1_Tshiny', 'q=A1_Tlegendary', 'q=A1_Npikachu', 'q=A1_Xfilter.Legacy%2520moves', 'q=A1_Rcp.1500.'],
  Pokédex: ['n=25', 'n=150', 'm=shiny&f=hunt-shiny', 'm=perfect&g=1'],
  Events: ['event=pokepark-kanto-2026', 'event=pokemon-run-30-hong-kong-2027', 'q=raid'],
  Map: ['route=Hibiya+Park%2C+Tokyo%2C+Japan', 'waypoint=Delhi%2C+India'],
};
const PATHS = { Search: 'search', Pokédex: 'pokedex', Events: 'events', Map: 'map' };
let s;

try {
  s = await open({ size: 'desktop', route: 'search', blockImages: true });

  let alike = 0;

  for (const [name, views] of Object.entries(VIEWS)) {
    const titles = [];

    for (const view of views) {
      const tab = await s.context.newPage();

      await tab.goto(`${BASE}#/${PATHS[name]}?${view}`);
      await tab.waitForFunction(() => document.title !== 'Pokémon GO Utilities', null, { timeout: 8000 });
      await tab.waitForTimeout(400);
      titles.push(await tab.title());
      await tab.close();
    }

    const different = new Set(titles).size;

    alike += different === 1 ? 1 : 0;
    console.log(`${name}: ${views.length} different links, ${different} title${different === 1 ? '' : 's'}: ${[...new Set(titles)].join(', ')}`);
  }

  console.log(`Pages where every link has one title: ${alike} of 4 (want 0)`);
  process.exitCode = alike > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
