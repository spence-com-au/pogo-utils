/**
 * What the check scripts share: it opens the site, reads an export, types a search and takes a picture.
 *
 *   import { open, SYN } from '../harness/h.mjs';
 *
 *   const s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/casual-300.json` });
 *   await s.search('shiny & 4*');       // type into the Search box and leave it, as a reader would
 *   await s.shot('search-shiny-phone'); // -> out/search-shiny-phone.png
 *   console.log(s.problems);               // console errors, page errors, failed requests seen so far
 *   await s.close();
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

// Node exits 1 on a crash, which here would say that the problem is there.
process.on('uncaughtException', (error) => {
  console.error('Could not run the check:', error);
  process.exit(2);
});

/** The checkout's own, found from the folder the script is run in, so that this folder can be kept outside it. */
function playwright() {
  try {
    return createRequire(`${process.cwd()}/`)('playwright');
  } catch {
    console.error('Playwright is not here. Run this from the root of a pogo-utils checkout, after `pnpm install`.');
    process.exit(2);
  }
}

const { chromium } = playwright();

const S = new URL('..', import.meta.url).pathname.replace(/\/$/, '');

export const BASE = process.env.SITE ?? 'http://localhost:8000/';

/** An export of your own, named in `EXPORT`, or a made-up one of 2,000 Pokémon. */
export const REAL = process.env.EXPORT ?? `${S}/data/synthetic/typical-2000.json`;
export const SYN = `${S}/data/synthetic`;
export const SHOTS = `${S}/out`;

export const SIZES = {
  desktop: { viewport: { width: 1280, height: 900 } },
  wide: { viewport: { width: 1920, height: 1080 } },
  tablet: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  small: { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true },
  landscape: { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
};

const ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';

/**
 * @param {object} o
 * @param {keyof typeof SIZES} [o.size]       default desktop
 * @param {string} [o.route]                  fragment route such as `search?q=shiny`, default the Events page
 * @param {string} [o.exportFile]             an export to open through the phone panel, as a reader does
 * @param {'light'|'dark'} [o.scheme]
 * @param {string} [o.locale]                 default en-AU
 * @param {string} [o.zone]                   default Australia/Sydney
 * @param {'android'|'iphone'|string} [o.ua]  a user agent, by name or in full
 * @param {boolean} [o.blockImages]           refuse the hotlinked artwork, for speed or to test its absence
 * @param {boolean} [o.offlineExternal]       refuse every host but the local one
 * @param {string} [o.now]                    an ISO time to set the clock to, else the one in NOW
 * @param {object} [o.context]                anything more for browser.newContext
 * @param {string[]} [o.args]                 anything more for chromium's command line
 */
export async function open(o = {}) {
  await fetch(BASE).catch((cause) => {
    throw new Error(`Nothing answers at ${BASE}. Run \`pnpm build\` and \`pnpm serve\`, or name the site in SITE.`, { cause });
  });

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: o.args ?? [] });
  const ua = o.ua === 'android' ? ANDROID : o.ua === 'iphone' ? IPHONE : o.ua;
  const context = await browser.newContext({
    ...SIZES[o.size ?? 'desktop'],
    locale: o.locale ?? 'en-AU',
    timezoneId: o.zone ?? 'Australia/Sydney',
    colorScheme: o.scheme ?? 'light',
    ...(ua ? { userAgent: ua } : {}),
    ...(o.context ?? {}),
  });

  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE }).catch(() => {});

  if (o.blockImages) {
    await context.route(/\.(png|webp|jpg|jpeg|gif)(\?|$)/, (route) =>
      route.request().url().startsWith(BASE) ? route.continue() : route.abort(),
    );
  }

  if (o.offlineExternal) {
    await context.route(
      (url) => !url.href.startsWith(BASE) && !url.href.startsWith('blob:') && !url.href.startsWith('data:'),
      (route) => route.abort(),
    );
  }

  const page = await context.newPage();
  const problems = [];

  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      problems.push(`console.${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.stack ?? error}`));
  page.on('requestfailed', (request) =>
    problems.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ''}`),
  );
  page.on('response', (response) => {
    if (response.status() >= 400) {
      problems.push(`http ${response.status()}: ${response.url()}`);
    }
  });

  const now = o.now ?? process.env.NOW;

  if (now) {
    await page.clock.install({ time: new Date(now) });
  }

  const s = {
    browser,
    context,
    page,
    problems,

    /** Go to a fragment route, as a press on a link does. */
    async go(route) {
      await page.goto(`${BASE}#/${route}`, { waitUntil: 'load' });
      await page.waitForTimeout(400);
    },

    /** Open an export through the phone panel's file button, and answer what the panel then says. */
    async openExport(file, { timeout = 60_000, keepPanel = false } = {}) {
      const toggle = page.locator('.menu.phone .menu-toggle');

      if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
        await toggle.click();
      }

      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('button', { name: /^Open PGSStats\.json$/ }).click(),
      ]);

      const note = page.locator('.menu.phone section[aria-labelledby="phone-yours"] .menu-note');
      const before = Date.now();

      await chooser.setFiles(file);

      // Reading, then landed or failed. A replace prompt also ends the wait.
      await page.waitForTimeout(150);
      await page
        .waitForFunction(
          () => {
            const text = document.querySelector(
              '.menu.phone section[aria-labelledby="phone-yours"] .menu-note',
            )?.textContent;

            return document.querySelector('dialog[open]') !== null || (text !== undefined && !/Reading/.test(text));
          },
          undefined,
          { timeout },
        )
        .catch(() => problems.push(`openExport: still reading after ${timeout}ms`));

      const said = (await note.count()) ? (await note.innerText()).trim() : '';

      if (!keepPanel && (await toggle.getAttribute('aria-expanded')) === 'true') {
        const dialog = await page.locator('dialog[open]').count();

        if (dialog === 0) {
          await toggle.click();
        }
      }

      return { said, ms: Date.now() - before };
    },

    /** Type `text` into the Search box and leave it, which lays it out as pills. */
    async search(text) {
      await page.locator('.builder .add').first().click();

      const box = page.locator('#query');

      await box.fill(text);
      await box.blur();
      await page.waitForTimeout(500);
    },

    /** A screenshot under `out/`; answers its path. */
    async shot(name, options = {}) {
      mkdirSync(SHOTS, { recursive: true });
      const path = `${SHOTS}/${name}.png`;

      await page.screenshot({ path, animations: 'disabled', ...options });

      return path;
    },

    /** Elements wider than the viewport, which make the page scroll sideways. */
    async overflow() {
      return page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const out = [];

        if (document.documentElement.scrollWidth <= width) {
          return out;
        }

        for (const element of document.querySelectorAll('body *')) {
          const box = element.getBoundingClientRect();

          if (box.right > width + 1 && box.width > 0) {
            out.push(`${element.tagName.toLowerCase()}.${String(element.className).split(' ').join('.')} right=${Math.round(box.right)}`);
          }
        }

        return out.slice(0, 15);
      });
    },

    async close() {
      await browser.close();
    },
  };

  await s.go(o.route ?? '');

  if (o.exportFile) {
    s.opened = await s.openExport(o.exportFile);
  }

  return s;
}
