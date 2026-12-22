#!/usr/bin/env node

/**
 * Screenshots of the site for a pull request, a desktop and a phone of one page, so that a pair of them is taken the
 * same way every time rather than by a script written for the occasion.
 *
 * Usage, from the repository root, after `pnpm build`:
 *
 *   pnpm shot [ROUTE] [OPTIONS]
 *     Shoot ROUTE, a fragment route such as `search` or `pokedex?q=pika`, at 1280 and at 390 wide, in en-AU and
 *     Sydney time. The branch's `dist/` is served for it and stopped after; `--before` shoots master where it is
 *     deployed instead. ROUTE is the Events page where it is left out. Each file is NAME-STATE-SIZE.png, as in
 *     `search-after-phone.png`, so a before and an after never write over each other. Prints each file's path.
 *
 *     --before       shoot master at https://spence.com.au/pogo-utils/ rather than the local build
 *     --demo         hold the demo phone first, so the page has Your Pokémon to show and no real account
 *     --search TEXT  type TEXT into the Search box and leave it as pills (Search page only)
 *     --open PANEL   press PANEL's fold button open where it is folded, as `--open filters` for the Search page's
 *                    Filters panel; given again for another panel. A panel the page has none of is refused, naming
 *                    the ones it has
 *     --name NAME    the files' name, letters, digits and dashes; the page's name by default
 *     --out DIR      where the files go, made if missing; a pogo-utils-shots directory under the system's
 *                    temporary directory by default, never the checkout
 *     --dark         the dark theme, its files ending -dark.png
 *     --full         the whole page rather than one screen of it
 *
 * Playwright is not one of this repository's packages: the one installed globally is used, and its Chromium. Where
 * there is none, `npm install -g playwright` and `npx playwright install chromium` put them there.
 *
 * `--help` prints this.
 */

import { said } from '../src/errors.ts';
import { DEPLOYED, foldOf, LOCALE, plan, SIZES, ZONE, type Shot } from '../src/tools/shot/plan.mts';
import { usageOf } from '../src/core/node/usage.mts';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** The synopsis out of this file's own header. */
const USAGE = usageOf(import.meta.url);

/** The local server, which prints the addresses it listens on once it is up. */
const SERVE = fileURLToPath(new URL('serve.mts', import.meta.url));

/** How long the server and each page get to come up before the run gives up on them. */
const WAIT = 30_000;

/*
 * The little of Playwright's API this uses. Written out because Playwright is not a dependency, so `tsc` has no
 * declarations to read; the globally installed one is reached at run time through `require`, which, unlike `import`,
 * looks in `NODE_PATH` and the global folders.
 */
interface Locator {
  click(): Promise<void>;
  fill(text: string): Promise<void>;
  blur(): Promise<void>;
  waitFor(options?: { state?: 'visible' | 'hidden'; timeout?: number }): Promise<void>;
  filter(options: { hasText: RegExp }): Locator;
  getAttribute(name: string): Promise<string | null>;
  count(): Promise<number>;
}

interface Page {
  goto(url: string, options?: { waitUntil?: 'load' | 'networkidle'; timeout?: number }): Promise<unknown>;
  locator(selector: string): Locator;
  getByRole(role: string, options: { name: string | RegExp; exact?: boolean }): Locator;
  waitForLoadState(state: 'networkidle', options?: { timeout?: number }): Promise<void>;
  evaluate(expression: string): Promise<unknown>;
  screenshot(options: { path: string; fullPage: boolean; animations: 'disabled' }): Promise<unknown>;
}

interface Context {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}

interface Browser {
  newContext(options: {
    viewport: { width: number; height: number };
    isMobile: boolean;
    hasTouch: boolean;
    locale: string;
    timezoneId: string;
    colorScheme: 'light' | 'dark';
  }): Promise<Context>;
  close(): Promise<void>;
}

interface Playwright {
  chromium: { launch(): Promise<Browser> };
}

/** The local server while one is running. */
let server: ChildProcess | undefined;

/*
 * A run stopped with Ctrl-C or killed still stops the server and the browser rather than leaving them behind. Both go
 * on `'exit'`, which runs whichever way the process ends but runs nothing asynchronous: the server is killed here, and
 * Playwright kills its browser from its own `'exit'` handler. A signal is turned into an exit so that those run, since
 * a process a signal ends by default never gets to `'exit'` at all.
 */
for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
] as const) {
  process.once(signal, () => process.exit(code));
}

process.once('exit', () => server?.kill());

/** The globally installed Playwright, or an error saying how to install it. */
function playwright(): Playwright {
  try {
    return createRequire(import.meta.url)('playwright') as Playwright;
  } catch (error) {
    throw new Error('Playwright is not installed: npm install -g playwright, then npx playwright install chromium', {
      cause: error,
    });
  }
}

/** `scripts/serve.mts` started on the build, and the loopback address it listens on once it says so. */
async function serve(): Promise<string> {
  const started = spawn(process.execPath, [SERVE], { stdio: ['ignore', 'pipe', 'pipe'] });

  server = started;

  return new Promise((done, fail) => {
    let printed = '';
    const timer = setTimeout(() => fail(new Error(`the server did not start: ${printed.trim()}`)), WAIT);

    const heard = (chunk: Buffer) => {
      printed += chunk.toString();

      // The loopback address comes first, the server sorting the internal interfaces ahead of the LAN ones.
      const url = /Serving .* at (http:\/\/\S+)/.exec(printed)?.[1];

      if (url !== undefined) {
        clearTimeout(timer);
        done(url);
      }
    };

    started.stdout.on('data', heard);
    started.stderr.on('data', heard);
    started.once('exit', () => {
      clearTimeout(timer);
      fail(new Error(`the server stopped: ${printed.trim()}`));
    });
  });
}

/** Hold the demo phone through the phone button, and wait for its Pokémon to be read before closing the panel. */
async function holdDemo(page: Page) {
  const toggle = page.locator('.menu.phone .menu-toggle');

  await toggle.click();
  await page.getByRole('button', { name: 'Try the demo phone' }).click();
  await page.getByRole('button', { name: 'Using the demo phone' }).waitFor({ timeout: WAIT });
  await page
    .locator('.menu.phone .menu-note')
    .filter({ hasText: /Pokémon, read/ })
    .waitFor({ timeout: WAIT });
  await toggle.click();
}

/** Type `text` into the Search box and leave it, which reads it into pills as a reader's leaving it does. */
async function search(page: Page, text: string) {
  await page.locator('.builder .add').click();

  const box = page.locator('#query');

  await box.fill(text);
  await box.blur();
  await page.locator('#query').waitFor({ state: 'hidden', timeout: WAIT });
}

/** The panels the page draws a fold button for, by the name `--open` takes. */
const PANELS = `[...document.querySelectorAll('button.fold[aria-controls$="Body"]')]
  .map((fold) => fold.getAttribute('aria-controls').slice(0, -'Body'.length))`;

/**
 * Open `panel` by pressing its fold button, as a reader would, unless it is open already, when a press would fold it.
 * A page drawn without the panel is refused rather than shot folded.
 */
async function open(page: Page, panel: string) {
  const fold = page.locator(foldOf(panel));

  if ((await fold.count()) === 0) {
    const panels = (await page.evaluate(PANELS)) as string[];

    throw new Error(
      `the page has no panel called ${JSON.stringify(panel)}` +
        (panels.length === 0 ? ', nor any other to open' : `, only ${panels.join(', ')}`),
    );
  }

  if ((await fold.getAttribute('aria-expanded')) === 'false') {
    await fold.click();
  }

  await page.locator(`${foldOf(panel)}[aria-expanded="true"]`).waitFor({ timeout: WAIT });
}

/*
 * Every picture on the page loaded and decoded before the shot, and two frames drawn after, a picture that cannot load
 * being left as the page leaves it. The network going quiet is not enough: a sprite is a lazy `<img>`, which a card
 * drawn just before the quiet has not started fetching, and a card's art is a CSS background, which was caught half
 * painted. A string rather than a function because this project has no DOM types for one to be checked against.
 */
const PAINTED = `(async () => {
  const pictures = [...document.images].map((image) => {
    image.loading = 'eager';

    return image.decode();
  });

  for (const element of document.querySelectorAll('*')) {
    for (const [, url] of getComputedStyle(element).backgroundImage.matchAll(/url\\("?([^"]*)"?\\)/g)) {
      pictures.push(Object.assign(new Image(), { src: url }).decode());
    }
  }

  await Promise.race([
    Promise.all(pictures.map((picture) => picture.catch(() => undefined))),
    new Promise((done) => setTimeout(done, ${WAIT})),
  ]);

  for (let frame = 0; frame < 2; frame += 1) {
    await new Promise(requestAnimationFrame);
  }
})()`;

async function shoot(
  browser: Browser,
  shot: Shot,
  out: string,
  options: { demo: boolean; search?: string; open: string[]; dark: boolean; full: boolean },
) {
  const { width, height, mobile } = SIZES[shot.size];
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    locale: LOCALE,
    timezoneId: ZONE,
    colorScheme: options.dark ? 'dark' : 'light',
  });

  try {
    const page = await context.newPage();

    await page.goto(shot.url, { waitUntil: 'networkidle', timeout: WAIT });

    if (options.demo) {
      await holdDemo(page);
    }

    if (options.search !== undefined) {
      await search(page, options.search);
    }

    for (const panel of options.open) {
      await open(page, panel);
    }

    await page.waitForLoadState('networkidle', { timeout: WAIT });
    await page.evaluate(PAINTED);

    const path = join(out, shot.file);

    await page.screenshot({ path, fullPage: options.full, animations: 'disabled' });
    console.log(path);
  } finally {
    await context.close();
  }
}

// Everything that can throw, `parseArgs` on a bad flag included, runs in here so the one `catch` below reports it.
async function run() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      before: { type: 'boolean', default: false },
      demo: { type: 'boolean', default: false },
      search: { type: 'string' },
      open: { type: 'string', multiple: true, default: [] },
      name: { type: 'string' },
      out: { type: 'string', default: join(tmpdir(), 'pogo-utils-shots') },
      dark: { type: 'boolean', default: false },
      full: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });

  if (options.help || positionals.length > 1) {
    (options.help ? console.log : console.error)(USAGE);
    process.exitCode = options.help ? 0 : 1;

    return;
  }

  const route = positionals[0] ?? (options.search === undefined ? '' : 'search');
  const state = options.before ? 'before' : 'after';

  // Planned against the deployed address first, which refuses a bad route, name or panel before anything is started.
  plan({ base: DEPLOYED, route, name: options.name, state, dark: options.dark });
  options.open.forEach(foldOf);

  if (options.search !== undefined && !/^#?\/?search(\?|$)/.test(route)) {
    throw new Error('--search types into the Search box, which only the search route has');
  }

  const out = resolve(options.out);

  mkdirSync(out, { recursive: true });

  const { chromium } = playwright();
  const base = options.before ? DEPLOYED : await serve();
  const browser = await chromium.launch();

  try {
    for (const shot of plan({ base, route, name: options.name, state, dark: options.dark })) {
      await shoot(browser, shot, out, options);
    }
  } finally {
    await browser.close();
  }
}

try {
  await run();
} catch (error) {
  console.error(said(error));
  process.exitCode = 1;
} finally {
  server?.kill();
}
