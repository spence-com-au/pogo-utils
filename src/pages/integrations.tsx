/**
 * The Integrations page: handing this collection's own data to the third-party tools that will take it, a tab each.
 * The open tab is in the link, as `?tab=coin-bag`, so a link can hand a reader one tool rather than the page. The bare
 * link opens the tab last picked and names it. Before the first pick it opens none, and says what each tool is instead.
 *
 * The PGSharp panel builds a PGSharp backup from the repository's GPX files and the nearby-feed filters in
 * `pgsharp/filters.ts`, which the reader switches on and off, and adds to, on the Pokédex page. The file is PGSharp's
 * HLXBKUP format: a gzip of a JSON object inside an envelope, carrying the three sections — `points` from `<wpt>`,
 * `routes` from `<trk>` and `pokemon` from the feed filters. This synthesizes a partial backup from scratch, so
 * importing it leaves the rest of the profile be, apart from the three sections written in and the feed menu's two
 * quick slots the format has to carry. The Live PokeMap panel writes a display filter for the shinies not marked there;
 * `livepokemap/` says why that is the only one of the four hunts worth sending. The Coin Bag panel hands nothing over
 * at all — it only links the app, versioned as the PGSharp download is — but this is the page for the third-party tools
 * the game is played beside, and it is one.
 */

import { useEffect, useLayoutEffect, useState } from 'preact/hooks';

import { useBrieflySaid } from '../copy.js';
import { copyText, download } from '../dom.js';
import { said } from '../errors.js';
import { eventStore } from '../event-store.js';
import { greyed, keepFocus } from '../focus.js';
import { fetchOrCached, PATIENCE_MS } from '../core/fetch-ok.mts';
import { GPX_PATHS, FORM_TYPES } from '../generated.js';
import { loadManifest, parseGpxDocument } from '../gpx.js';
import { loadHidden } from '../hidden-entries.js';
import { storeTool, toolOf, TOOLS, type Tool } from '../integration-tools.js';
import { displayFilterText, shinyHuntFilter } from '../livepokemap/display-filter.js';
import { LOCALE } from '../locale.js';
import { ALL_MARK_KEYS, loadMarks } from '../pokedex/marks.js';
import { loadTable, useTable } from '../pokedex/tables.js';
import type { Types } from '../pokedex/types.js';
import { gpxFavourites, type Point, type Route } from '../pgsharp/favourites.js';
import { feedFilters, isWritten } from '../pgsharp/filters.js';
import { CHOICE_KEYS, loadChoices } from '../pgsharp/own-filters.js';
import { backupFileName, backupSummary, buildBackup, DEFAULT_BACKUP_PASSWORD } from '../pgsharp/pgsdata.js';
import { coinBagReleaseStore } from '../coin-bag/release-store.js';
import { APK_ASSET, assetUrl, IPA_ASSET, LATEST_URL, REPO_URL, WEB_APP_URL } from '../coin-bag/release.js';
import { pgsharpReleaseStore } from '../pgsharp/release-store.js';
import { DOWNLOAD_URL } from '../pgsharp/release.js';
import { currentPlatform } from '../platform.js';
import { replaceQuery, toHash, writeTitle } from '../router.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import { useStore } from '../store.js';
import { Tabs } from '../tabs.js';

/**
 * Build the favourite lists by re-parsing every GPX file, so the result is decided by each file's own elements and
 * metadata rather than by how the map viewer happened to load them. Every file is fetched and parsed before the backup
 * is touched, so a bad or nameless file aborts instead of writing a half-built backup, and the console says why. The
 * readers name the element at fault; the file is added here, where it is known, so a failure reads there as
 * "England/West End, London.gpx: <trk> has no <pgr:country>".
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
        return [file, await (await fetchOrCached(encodeURI(file), PATIENCE_MS)).text()];
      } catch (e) {
        throw new Error(`${file}: ${said(e)}`, { cause: e });
      }
    }),
  );

  const points: Point[] = [];

  const routes: Route[] = [];
  const hide = loadHidden();

  /*
   * The events are loaded again, as the GPX files are, since a file can name an event by an ID it was given after this
   * tab last loaded them. The store's own set rather than a bare `loadPrefs()`, so a dismissal whose storage write the
   * browser refused — a full quota or blocked storage — is still carried: the store keeps it in memory and a fresh
   * `loadPrefs` read would not see it. It takes in what another tab saves as well.
   */
  await eventStore.load();

  const dismissed = eventStore.dismissedIDs;
  let hidden = 0;

  for (const [file, text] of texts) {
    let parsed;

    try {
      parsed = gpxFavourites(parseGpxDocument(text), hide, dismissed);
    } catch (e) {
      throw new Error(`${file}: ${said(e)}`, { cause: e });
    }

    points.push(...parsed.points);
    routes.push(...parsed.routes);
    hidden += parsed.hidden;
  }

  return { points, routes, hidden };
}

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

/** What the reader has marked and chosen, which the feed filters are built from. */
const loadSaved = () => ({ marks: loadMarks(), choices: loadChoices() });

export default function IntegrationsPage({ query }: { query: string }) {
  const [tool, setTool] = useState(() => toolOf(query));
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState(false);
  const [filterStatus, setFilterStatus] = useState<Status | null>(null);
  const [copyLabel, setCopyLabel] = useBrieflySaid('Copy to clipboard');
  const [{ marks, choices }, setSaved] = useState(loadSaved);

  // Without the types a filter that searches for one is short of species here. In the file it never is: `run` asks for
  // them again, and builds nothing without them.
  const types: Types = useTable<Types>(FORM_TYPES, 'a filter for a type will be missing or watch too few here');

  /** The feed filters a backup built now would carry. */
  const filters = feedFilters(marks, choices, types).filter(isWritten);

  // Read once: a device does not change platform while the page is open.
  const [platform] = useState(currentPlatform);

  const [allBuilds, setAllBuilds] = useState(false);
  const builds = COIN_BAG_BUILDS[allBuilds ? 'other' : platform];

  // The top bar has usually asked for both already, in which case this is handed the same loads.
  const { release } = useStore(pgsharpReleaseStore);
  const { release: coinBag } = useStore(coinBagReleaseStore);

  // A link followed while this page is open hands it a new query rather than building it again. The tab is written back
  // to the address, which names none when the tab is the one last picked.
  useLayoutEffect(() => {
    const next = toolOf(query);

    setTool(next);

    if (next !== null) {
      replaceQuery('integrations', `tab=${next}`);
    }
  }, [query]);

  useLayoutEffect(() => writeTitle('integrations'));

  useEffect(() => onSavedElsewhere([...ALL_MARK_KEYS, ...CHOICE_KEYS], () => setSaved(loadSaved())), []);

  /**
   * Take the word of a copy that worked down again, so that the next press has something to say. A failure stays until
   * then, as it says what to do.
   */
  useEffect(() => {
    if (filterStatus?.kind !== 'ok') {
      return;
    }

    const clear = setTimeout(() => setFilterStatus(null), 2000);

    return () => clearTimeout(clear);
  }, [filterStatus]);

  useEffect(() => {
    void pgsharpReleaseStore.ensureLoaded();
    void coinBagReleaseStore.ensureLoaded();
  }, []);

  /**
   * Put the display filter on the clipboard, which is where Live PokeMap's own filter import reads one from — it offers
   * no file picker for this format. `copyText` reports a refusal, as on an insecure origin, as `false` rather than
   * throwing, so it shows in the status line rather than reaching Chrome's console.
   *
   * The count comes off the list that was actually copied, as the backup's summary does. An empty one is not copied:
   * nobody has checked that Live PokeMap reads an allowlist of nothing as no species rather than every one.
   */
  async function runFilter() {
    const filter = shinyHuntFilter(loadMarks());
    const listed = filter.config.speciesFilterList.length;

    if (listed === 0) {
      setFilterStatus({ message: 'Nothing to copy: you have marked every shiny that spawns in the wild.' });

      return;
    }

    const copied = await copyText(displayFilterText(filter));

    if (copied) {
      setCopyLabel('Copied');
    }

    setFilterStatus(
      copied
        ? { message: `Copied ${listed} species.`, kind: 'ok' }
        : { message: 'Could not copy. This page needs HTTPS, or a browser that allows copying.', kind: 'err' },
    );
  }

  /**
   * Build the file and hand it over. Everything between the favourites and the bytes is `buildBackup`'s, so what is
   * left here is the two things only a page can do: offer the result as a download, and say how it went.
   */
  async function run() {
    setRunning(true);
    setStatus({ message: 'Building backup…' });

    try {
      const repo = await buildRepoFavourites();
      const known = await loadTable<Types>(FORM_TYPES, PATIENCE_MS);
      const backup = await buildBackup(repo, loadMarks(), loadChoices(), known, DEFAULT_BACKUP_PASSWORD);

      download(backup.bytes, backupFileName(new Date()), 'application/octet-stream');
      setStatus({ message: backupSummary(backup), kind: 'ok' });
    } catch (e) {
      console.error(said(e));
      setStatus({
        message: 'Could not build the backup. Check your connection and press Download again.',
        kind: 'err',
      });
    } finally {
      setRunning(false);
    }
  }

  /** `replaceQuery` rather than a link, so Back leaves the page rather than stepping back through the tabs. */
  function open(next: Tool) {
    setTool(next);
    storeTool(next);
    replaceQuery('integrations', `tab=${next}`);
  }

  /** The tabpanel `Tabs` asks for. Hidden rather than unmounted, so a status line outlives a look at another tab. */
  const pane = (id: Tool) => ({
    'class': 'pane',
    'role': 'tabpanel' as const,
    'id': `panel-${id}`,
    'aria-labelledby': `pane-${id}`,
    'hidden': tool !== id,
  });

  return (
    <>
      <header class="page">
        <h1 class="sr">Integrations</h1>
      </header>

      <main class="backup">
        <Tabs tabs={TOOLS} open={tool} onOpen={open} label="Tools" />

        {tool === null && (
          <ul class="body tools">
            {TOOLS.map(({ id, label, about }) => (
              <li key={id}>
                <strong>{label}</strong>: {about}
              </li>
            ))}
          </ul>
        )}

        <div {...pane('pgsharp')}>
          {/*
           * A panel of its own rather than a button in the backup's, since getting the app is not part of building a
           * backup. First, so a reader who has yet to install PGSharp meets it before the panel that assumes they have.
           */}
          <div class="body">
            <h2>PGSharp</h2>

            <p>A modified Pokémon GO app, for Android only.</p>

            <a class="run" href={release?.url ?? DOWNLOAD_URL} target="_blank" rel="noopener">
              {release ? `Download PGSharp ${release.version}` : 'Download PGSharp'}
            </a>
          </div>

          <div class="body">
            <h2>PGSharp backup</h2>

            <p>
              The file holds this site’s routes and waypoints from the Map and its nearby-feed filters from the Pokédex.
              Importing it replaces your routes, waypoints and nearby-feed filters in PGSharp, and resets the feed
              menu’s two quick slots. The rest of your PGSharp profile is left alone. Password on import:{' '}
              <code>{DEFAULT_BACKUP_PASSWORD}</code>.
            </p>

            {filters.length > 0 ? (
              <>
                <p>The nearby-feed filters in the file:</p>
                <ul class="feeds">
                  {filters.map(({ name, watches }) => (
                    <li key={name}>
                      {name} <span>{watches.length.toLocaleString(LOCALE)} species</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>No filters go in the file: each one is off or has nothing to watch.</p>
            )}

            <p>
              <a href={toHash('pokedex', 's=pgsharp')}>Choose or add filters</a>
            </p>

            <button class="run" type="button" {...greyed(running, run)}>
              Download
            </button>

            <div class={statusClass(status)} role="status">
              {status?.message ?? ''}
            </div>
          </div>
        </div>

        <div {...pane('livepokemap')}>
          <div class="body">
            <h2>Live PokeMap display filters</h2>

            <p>
              A{' '}
              <a href="https://livepokemap.com" target="_blank" rel="noopener">
                Live PokeMap
              </a>{' '}
              display filter for every wild species with a shiny you have not marked on the{' '}
              <a href={toHash('pokedex', 'm=shiny')}>Pokédex</a>. It hides every other species, apart from XXL, XXS, 0%,
              100% and rare ones, which Live PokeMap always shows.
            </p>

            <p class="note">
              Press <strong>Import</strong> under Live PokeMap’s display filters to paste it. This replaces every
              display filter and resets everything else, IV and level bounds included.
            </p>

            <button
              class={copyLabel === 'Copied' ? 'run worked' : 'run'}
              type="button"
              onClick={() => void runFilter()}
            >
              {copyLabel}
            </button>

            <div class={statusClass(filterStatus)} role="status">
              {filterStatus?.message ?? ''}
            </div>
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
                <button
                  type="button"
                  class="more"
                  onClick={() => {
                    keepFocus('.actions a:first-child');
                    setAllBuilds(true);
                  }}
                >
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
