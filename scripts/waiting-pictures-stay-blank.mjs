// The connection drops while a reader scrolls, then comes back. The pictures asked for meanwhile stay blank for good:
// waiting, scrolling on and scrolling back brings none of them. Nothing says so. Pokédex, Search and Events in turn.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { BASE, open, SYN } from '../harness/h.mjs';

// A small grey square in place of every picture, so that the check needs no other site. REAL_PICTURES=1 fetches the
// Pokémon's own.
const square = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGNoaGjAgxhGpbEhAAJHgsG15O5NAAAAAElFTkSuQmCC',
  'base64',
);

let s;
let down = false;

/** How many of the tiles or cards in view that should have a picture have one. */
const seen = (tiles, picture) =>
  s.page.evaluate(
    ([all, img]) => {
      const inView = [...document.querySelectorAll(all)].filter((tile) => {
        const box = tile.getBoundingClientRect();

        return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight;
      });
      const drawn = inView.filter((tile) => [...tile.querySelectorAll(img)].some((one) => one.complete && one.naturalWidth > 0));

      return [drawn.length, inView.length];
    },
    [tiles, picture],
  );

const cut = async (off) => {
  down = off;
  await s.context.setOffline(off);
};

async function check(name, tiles, picture, by) {
  const { page } = s;
  const said = [];
  const count = async (when) => {
    const [drawn, of] = await seen(tiles, picture);

    said.push(`${when} ${drawn}/${of}`);

    return { drawn, of };
  };

  await page.waitForTimeout(process.env.REAL_PICTURES ? 3500 : 1200);
  await count('at first');
  await cut(true);

  for (let i = 0; i < 4; i += 1) {
    await page.mouse.wheel(0, by / 4);
    await page.waitForTimeout(200);
  }

  await page.waitForTimeout(800);
  await count('connection lost, scrolled on');
  await cut(false);
  await page.waitForTimeout(4000);

  const after = await count('connection back for 4 s');

  await s.shot(`waiting-pictures-${name}`);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(700);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(1200);
  await count('scrolled a little and back');
  console.log(`${name}: with a picture: ${said.join(', ')}`);

  return after.of > 0 && after.drawn < after.of;
}

try {
  s = await open({ size: 'phone', route: 'integrations', exportFile: `${SYN}/typical-2000.json` });
  await s.context.route((url) => url.origin !== new URL(BASE).origin && /\.(png|webp|jpe?g)$/.test(url.pathname), (route) =>
    down
      ? route.abort('internetdisconnected')
      : process.env.REAL_PICTURES
        ? route.continue()
        : route.fulfill({ contentType: 'image/png', body: square, headers: { 'access-control-allow-origin': '*' } }),
  );
  await s.page.waitForTimeout(1500);
  await s.go('pokedex');

  const pokedex = await check('pokedex', 'ul.grid .tile', 'img', 8000);

  await s.go('search');

  const search = await check('search', 'ul.mons li', 'img', 8000);

  await s.go('events');

  const events = await check('events', 'article.card', '.thumb', 6000);

  console.log('Screenshots: out/waiting-pictures-{pokedex,search,events}.png');
  console.log('Wanted: the pictures asked for while the connection was down are fetched once it is back.');
  process.exitCode = pokedex || search || events ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
