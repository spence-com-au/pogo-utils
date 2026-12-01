/**
 * The Integrations page: handing this collection's own data to the third-party tools that will take it, a tab each.
 * The open tab is in the link, as `?tab=coin-bag`, so a link can hand a reader one tool rather than the page.
 *
 * The PGSharp panel builds a backup from the repository's GPX files, ported from pgsedit. PGSData.dat is a serialized
 * `java.util.HashMap<String,Object>` whose two favourite keys hold JSON: `hlfavor` is Points, from `<wpt>`, and
 * `hlfavorRoute` is Routes, from `<trk>`. This synthesizes a partial backup from scratch, so importing it leaves the
 * rest of the profile be. The Live PokeMap panel writes a display filter off the shiny hunt list; `livepokemap/` says
 * why that is the only one of the four hunts worth sending. The Coin Bag panel hands nothing over at all — it only
 * links the app, versioned as the PGSharp download is — but this is the page for the third-party tools the game is
 * played beside, and it is one.
 *
 * The Java codec is nearly all of this chunk and nothing else uses it, which is why the page is reached through
 * `import()`. The display filter rides along rather than taking a chunk of its own: it is a kilobyte or so of JSON
 * beside a codec two orders of magnitude larger, and both panels are on this one page anyway, so whoever opens it loads
 * both however they are split. No byte count is quoted because nothing here would fail when one drifted.
 */

import { useEffect, useState } from 'preact/hooks';

import { copyText, download } from '../dom.js';
import { said } from '../errors.js';
import { fetchOk } from '../fetch-ok.js';
import { GPX_PATHS } from '../generated.js';
import { loadManifest, parseGpxDocument } from '../gpx.js';
import { loadHidden } from '../hidden-entries.js';
import { displayFilterText, shinyHuntFilter } from '../livepokemap/display-filter.js';
import { CONTROLS, CONTROL_LABELS, CONTROL_RESETS, type Control } from '../pgsharp/controls.js';
import { gpxFavourites, type Point, type Route } from '../pgsharp/favourites.js';
import { backupSummary, buildBackup } from '../pgsharp/pgsdata.js';
import { coinBagReleaseStore } from '../coin-bag/release-store.js';
import { CoinBagConnect } from '../coin-bag/connect.js';
import { APK_ASSET, assetUrl, IPA_ASSET, LATEST_URL, REPO_URL, WEB_APP_URL } from '../coin-bag/release.js';
import { pgsharpReleaseStore } from '../pgsharp/release-store.js';
import { DOWNLOAD_URL } from '../pgsharp/release.js';
import { currentPlatform } from '../platform.js';
import { useReleaseStore } from '../release-store.js';
import { replaceQuery } from '../router.js';
import { Tabs, type Tab } from '../tabs.js';

/**
 * Build the favourite lists by re-parsing every GPX file, so the result is decided by each file's own elements and
 * metadata rather than by how the map viewer happened to load them. Every file is fetched and parsed before the backup
 * is touched, so a bad or nameless file aborts with a clear message instead of writing a half-built backup. The readers
 * name the element at fault; the file is added here, where it is known, so a failure reads as "England/West End,
 * London.gpx: <trk> has no <pgr:country>".
 */
async function buildRepoFavourites() {
  /**
   * Read the list again rather than reuse what the map loaded, so a backup is built from every file the repository has,
   * not only the ones that drew.
   */
  let files;

  try {
    files = await loadManifest();
  } catch (e) {
    throw new Error(`${GPX_PATHS}: ${said(e)}`, { cause: e });
  }

  const texts = await Promise.all(
    files.map(async (file): Promise<[string, string]> => {
      try {
        return [file, await (await fetchOk(encodeURI(file))).text()];
      } catch (e) {
        throw new Error(`${file}: ${said(e)}`, { cause: e });
      }
    }),
  );

  const points: Point[] = [];

  const routes: Route[] = [];
  const hide = loadHidden();
  let hidden = 0;

  for (const [file, text] of texts) {
    let parsed;

    try {
      parsed = gpxFavourites(parseGpxDocument(text), hide);
    } catch (e) {
      throw new Error(`${file}: ${said(e)}`, { cause: e });
    }

    points.push(...parsed.points);
    routes.push(...parsed.routes);
    hidden += parsed.hidden;
  }

  return { points, routes, hidden };
}

/**
 * The count is parsed back out of the value that will actually be written, so adding a filter to `filters.js` cannot
 * leave a stale number on the page. The five controls above this one nudge a button back to a known position; this is
 * the only entry that can lose the reader something they set up, which is why it is the only one that says so.
 */
const FEED_COUNT = JSON.parse(CONTROL_RESETS.resetFeeds.hlfeeds).length;

/** What the last press of the button came to, and whether it is a failure the status line should colour red. */
interface Status {
  message: string;
  kind?: 'ok' | 'err';
}

/** Said once because both panels have a status line, and a third would be a third copy of this expression. */
const statusClass = (status: Status | null) => (status?.kind ? `status ${status.kind}` : 'status');

/**
 * Which of the Coin Bag's three ways in a platform is offered. iOS has no Web Bluetooth in any browser — every one of
 * them is WebKit underneath — so an iPhone gets the IPA alone. Android gets the web app and the APK. Anywhere else gets
 * all three, since a desktop is as likely to be fetching a build for a phone as running the web app itself.
 */
const COIN_BAG_BUILDS = {
  ios: { web: false, apk: false, ipa: true },
  android: { web: true, apk: true, ipa: false },
  other: { web: true, apk: true, ipa: true },
} as const;

const PLATFORM_NAMES = { ios: 'iOS', android: 'Android' } as const;

/** The tools, in tab order, which is alphabetical by label. */
const TOOLS = [
  { id: 'coin-bag', label: 'Coin Bag' },
  { id: 'livepokemap', label: 'Live PokeMap' },
  { id: 'pgsharp', label: 'PGSharp' },
] as const satisfies readonly Tab<string>[];

type Tool = (typeof TOOLS)[number]['id'];

/** The tool the bare link opens, being the one most of this page is for rather than the first in the row. */
const DEFAULT_TOOL: Tool = 'pgsharp';

/** The tool a query names, or the default when it names none or one that is not here. */
function toolOf(query: string): Tool {
  const named = new URLSearchParams(query).get('tab');

  return TOOLS.find((tool) => tool.id === named)?.id ?? DEFAULT_TOOL;
}

export default function IntegrationsPage({ query }: { query: string }) {
  const [tool, setTool] = useState(() => toolOf(query));
  const [ticked, setTicked] = useState<ReadonlySet<Control>>(() => new Set(CONTROLS));
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState(false);
  const [filterStatus, setFilterStatus] = useState<Status | null>(null);

  // Read once: a device does not change platform while the page is open.
  const [platform] = useState(currentPlatform);

  const [allBuilds, setAllBuilds] = useState(false);
  const builds = COIN_BAG_BUILDS[allBuilds ? 'other' : platform];

  // The top bar has usually asked for both already, in which case this is handed the same loads.
  const { release } = useReleaseStore(pgsharpReleaseStore);
  const { release: coinBag } = useReleaseStore(coinBagReleaseStore);

  // A link followed while this page is open hands it a new query rather than building it again.
  useEffect(() => setTool(toolOf(query)), [query]);

  useEffect(() => {
    void pgsharpReleaseStore.ensureLoaded();
    void coinBagReleaseStore.ensureLoaded();
  }, []);

  /**
   * Put the display filter on the clipboard, which is where Live PokeMap's own filter import reads one from — it offers
   * no file picker for this format. Nothing is caught: `species` can throw on a list holding something `pokemon.js`
   * does not define, but `pgsharp/controls.js` has already made the identical call at module scope, so that failure
   * arrives as a failed chunk load rather than here. Only the clipboard can fail at this point.
   *
   * The count comes off the list that was actually copied, as the backup's summary does.
   */
  async function runFilter() {
    const filter = shinyHuntFilter();
    const listed = filter.config.speciesFilterList.length;
    const copied = await copyText(displayFilterText(filter));

    setFilterStatus(
      copied
        ? {
            message: `Copied ${listed} species. Press Import under Live PokeMap's display filters.`,
            kind: 'ok',
          }
        : {
            message: 'Could not copy. This page needs HTTPS, or a browser that allows copying.',
            kind: 'err',
          },
    );
  }

  /**
   * Build the file and hand it over. Everything between the favourites and the bytes is `buildBackup`'s, so what is
   * left here is the three things only a page can do: read which boxes are ticked, offer the result as a download, and
   * say how it went.
   */
  async function run() {
    setRunning(true);
    setStatus({ message: 'Building backup…' });

    try {
      const repo = await buildRepoFavourites();
      const backup = buildBackup(repo, ticked);

      download(backup.bytes, 'PGSData.dat', 'application/octet-stream');
      setStatus({ message: backupSummary(backup), kind: 'ok' });
    } catch (e) {
      setStatus({ message: `Could not build the backup: ${said(e)}`, kind: 'err' });
    } finally {
      setRunning(false);
    }
  }

  /** `replaceQuery` rather than a link, so Back leaves the page rather than stepping back through the tabs. */
  function open(next: Tool) {
    setTool(next);
    replaceQuery('integrations', next === DEFAULT_TOOL ? '' : `tab=${next}`);
  }

  /** The tabpanel `Tabs` asks for. Hidden rather than unmounted, so a status line outlives a look at another tab. */
  const pane = (id: Tool) => ({
    'class': 'pane',
    'role': 'tabpanel' as const,
    'id': `panel-${id}`,
    'aria-labelledby': `pane-${id}`,
    'hidden': tool !== id,
  });

  const toggle = (control: Control) =>
    setTicked((was) => {
      const next = new Set(was);

      if (!next.delete(control)) {
        next.add(control);
      }

      return next;
    });

  return (
    <>
      <header class="page">
        <h1 class="sr">Integrations</h1>
      </header>

      <main class="backup">
        <Tabs tabs={TOOLS} open={tool} onOpen={open} label="Tools" />

        <div {...pane('pgsharp')}>
          {/*
           * A panel of its own rather than a button in the backup's, since getting the app is not part of building a
           * backup. First, so a reader who has yet to install PGSharp meets it before the panel that assumes they have.
           */}
          <div class="body">
            <h2>PGSharp</h2>

            <p>PGSharp is not in any app store. Open this page on your phone and download the APK there.</p>

            <a class="run" href={release?.url ?? DOWNLOAD_URL} target="_blank" rel="noopener">
              {release ? `Download PGSharp ${release.version}` : 'Download PGSharp'}
            </a>
          </div>

          <div class="body">
            <h2>PGSharp backup</h2>

            <p>
              Build a PGSharp backup holding this site’s routes and waypoints and the options ticked below. Importing it
              replaces only those and leaves the rest of your PGSharp settings alone. Anything you hid on the Map page
              is left out. Everything runs in your browser.
            </p>

            <details class="subgroup" open>
              {/*
               * Say how many options the button will write, so collapsing the list leaves a number behind rather than a
               * label that gives no sign anything under it is ticked.
               */}
              <summary>
                Include controls &amp; filters
                <span class={ticked.size > 0 ? 'tally' : 'tally off'}>
                  {ticked.size > 0 ? `${ticked.size} of ${CONTROLS.length}` : 'none'}
                </span>
              </summary>

              <div class="group">
                {/*
                 * The input sits inside its label, so neither needs an id — which is the whole of what the ids in the
                 * hand-written markup were for, since the script found each checkbox by one to read its `checked`.
                 */}
                {CONTROLS.map((control) => (
                  <label key={control} class="opt">
                    <input type="checkbox" checked={ticked.has(control)} onChange={() => toggle(control)} />{' '}
                    {CONTROL_LABELS[control]}
                  </label>
                ))}

                <p class="note">Replaces every feed filter in your profile with these {FEED_COUNT}.</p>
              </div>
            </details>

            <button class="run" type="button" disabled={running} onClick={run}>
              Generate &amp; download
            </button>

            <div class={statusClass(status)}>{status?.message ?? ''}</div>
          </div>
        </div>

        <div {...pane('livepokemap')}>
          <div class="body">
            <h2>Live PokeMap display filters</h2>

            <p>
              Copy a{' '}
              <a href="https://livepokemap.com" target="_blank" rel="noopener">
                Live PokeMap
              </a>{' '}
              display filter for every wild species the shiny hunt still wants, the same list the PGSharp backup uses.
              XXL, XXS and 100% need no list, as Live PokeMap shows them for every species.
            </p>

            <p class="note">
              After copying, press <strong>Import</strong> under Live PokeMap&apos;s display filters, which reads the
              clipboard itself. This replaces all your display filters and resets anything not set here, including IV
              and level bounds.
            </p>

            <button class="run" type="button" onClick={() => void runFilter()}>
              Copy to clipboard
            </button>

            <div class={statusClass(filterStatus)}>{filterStatus?.message ?? ''}</div>
          </div>
        </div>

        {/*
         * Without a vended release the two builds fall back to GitHub's latest release page, which lists both, rather
         * than to a download URL guessed at. Only what installs on the reader's phone is offered, as `COIN_BAG_BUILDS`
         * sets out.
         */}
        <div {...pane('coin-bag')}>
          <div class="body">
            <h2>Pokémon GO Coin Bag</h2>

            <p>
              The{' '}
              <a href={REPO_URL} target="_blank" rel="noopener">
                Coin Bag
              </a>{' '}
              pretends to be a Nintendo Switch over Bluetooth, so Pokémon GO pairs with it and sends it postcards
              without a Switch. The web app runs in Chrome or Edge; the Android and iOS apps keep scanning and connect
              on their own.
            </p>

            <CoinBagConnect />

            {builds.ipa && <p class="note">The iOS build is unsigned: sideload it with AltStore or TrollStore.</p>}

            <div class="actions">
              {builds.web && (
                <a class="run" href={WEB_APP_URL} target="_blank" rel="noopener">
                  Open the web app
                </a>
              )}
              {builds.apk && (
                <a
                  class="run"
                  href={coinBag ? assetUrl(coinBag, APK_ASSET) : LATEST_URL}
                  target="_blank"
                  rel="noopener"
                >
                  {coinBag ? `Download APK ${coinBag.version}` : 'Download APK'}
                </a>
              )}
              {builds.ipa && (
                <a
                  class="run"
                  href={coinBag ? assetUrl(coinBag, IPA_ASSET) : LATEST_URL}
                  target="_blank"
                  rel="noopener"
                >
                  {coinBag ? `Download IPA ${coinBag.version}` : 'Download IPA'}
                </a>
              )}
            </div>

            {/*
             * The guess can be wrong, and a phone can be fetching a build for another one, so nothing is out of reach.
             */}
            {platform !== 'other' && !allBuilds && (
              <p class="note">
                Showing builds for {PLATFORM_NAMES[platform]}
                {platform === 'ios' ? ', since no iOS browser has the Bluetooth the web app needs' : ''}.{' '}
                <button type="button" class="more" onClick={() => setAllBuilds(true)}>
                  Show every build
                </button>
              </p>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
