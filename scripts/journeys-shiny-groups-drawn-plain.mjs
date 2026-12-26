// A search for shinies, grouped by species: every Pokémon on the cards is shiny, and every card is drawn in the
// ordinary colours with no sparkle. Exits 1 while that holds, 0 once such a group is drawn shiny, 2 if a step could not
// be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json` });
  s.page.setDefaultTimeout(8000);

  const pictures = async (query) => {
    await s.page.getByRole('button', { name: 'Clear', exact: true }).click().catch(() => {});
    await s.search(query);
    await s.page.waitForTimeout(1500);

    return s.page.locator('.results ul.mons li').evaluateAll((all) =>
      all.map((li) => ({
        name: li.innerText.replace(/\s+/g, ' ').trim(),
        shiny: [...li.querySelectorAll('img')].some((img) => /\.s\.icon|shiny/i.test(img.currentSrc || img.src)),
      })),
    );
  };

  const cards = await pictures('shiny | sort by pokedex');

  await s.shot('journeys-shiny-groups-drawn-plain-cards');

  const groups = await pictures('shiny | group by species | sort by pokedex');

  await s.shot('journeys-shiny-groups-drawn-plain');
  console.log(`Ungrouped: ${cards.filter(({ shiny }) => shiny).length} of ${cards.length} cards drawn shiny.`);
  console.log(`Grouped by species: ${groups.filter(({ shiny }) => shiny).length} of ${groups.length} groups drawn shiny (want all ${groups.length}).`);

  if (groups.length === 0 || !cards.some(({ shiny }) => shiny)) {
    throw new Error('no shiny pictures to compare');
  }

  process.exitCode = groups.every(({ shiny }) => shiny) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
