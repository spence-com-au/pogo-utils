/**
 * The Organise page: the changes that would put the reader's storage in order, worked out from their export by the
 * Default strategy and the settings at the top, for them to make by hand in the game. Each group of changes has a
 * search to copy that finds its Pokémon there, and a box to tick it off by.
 */

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import type { GameData } from '../core/game-master.mts';
import { useCopy } from '../copy.js';
import { copyWhenReady } from '../dom.js';
import { said } from '../errors.js';
import { keepFocus } from '../focus.js';
import { POKEMON_ICONS } from '../generated.js';
import { useInventory } from '../inventory-store.js';
import { LOCALE } from '../locale.js';
import { dayOf } from '../notices.js';
import { defaultStrategy, type Inputs } from '../organise/default-strategy.js';
import { sectionsOf, transferOf, type Group } from '../organise/groups.js';
import { metaOf } from '../organise/meta.js';
import {
  DONE_KEY,
  exportPrint,
  isQuantity,
  loadDone,
  loadFolded,
  loadSettings,
  printOf,
  SETTINGS_KEY,
  storeDone,
  storeFolded,
  storeSettings,
  type Done,
} from '../organise/saved.js';
import { searchesFor, stillFind, type Found, type Searches } from '../organise/searches.js';
import { RULE_IDS, type FavouriteRuleId, type RuleId, type Settings } from '../organise/settings.js';
import { tradeValueOf } from '../organise/trade-values.js';
import { copyHint } from '../platform.js';
import type { Icons } from '../pokedex/icons.js';
import { sprites } from '../pokedex/pictures.js';
import { useTable } from '../pokedex/tables.js';
import { wornTitles } from '../pokemon/costumes.js';
import { remembered } from '../remembered.js';
import { writeTitle } from '../router.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import { badgesOf, movesOf } from '../search/detail.js';
import { levelText, shownName, sorted, withForm } from '../search/results.js';
import { bySlices, type Judge } from '../search/stand-in.js';
import type { SortKey } from '../search/view.js';
import { Sprite } from '../sprite.js';
import { REMOTE_TRADE, type Row } from '../inventory/snapshot.mts';
import { useExport } from './search-hooks.js';
import { asOf, NoRows } from './unread-export.js';

/** What each rule asks of a Pokémon, as the settings name it. */
const RULE_NAMES: Record<RuleId, string> = {
  perfect: 'Perfect IVs',
  livingShiny: 'Best shiny of each form',
  livingCostume: 'Best of each costume',
  livingBackground: 'Best of each background',
  maxLevel: 'Level 50 and up',
  bestBuddy: 'Best Buddy',
  reserved: 'Promised to a trainer',
  trade: 'Worth trading',
  shadow: 'Shadow',
  purified: 'Purified',
  dynamax: 'Dynamax',
  gigantamax: 'Gigantamax',
};

const VALUE_NAMES: Record<keyof Settings['quantities'], string> = {
  high: 'High value',
  medium: 'Medium value',
  low: 'Low value',
};

/** How many of a group's Pokémon are drawn until the reader asks for them all: a row of them on a wide window. */
const FEW = 3;

/** The order a group's Pokémon are listed in: the Pokédex's, the strongest first of each species. */
const ORDER: readonly SortKey[] = (['number', 'cp'] as const).map((by) => ({ by, reversed: false }));

const counted = (count: number) => `${count.toLocaleString(LOCALE)} Pokémon`;

/** What a Pokémon is beyond its name and its figures, so far as it bears on what to do with it. */
function wordsOf(row: Row): string {
  const { fast, charged } = movesOf(row);

  return [
    ...(row.nickname !== null && row.species !== null ? [withForm(row.species, row.form)] : []),
    ...badgesOf(row).map(({ label }) => label),
    ...wornTitles(row),
    ...(row.lucky ? ['Lucky'] : []),
    ...([...fast, ...charged].some(({ legacy }) => legacy) ? ['Legacy move'] : []),
  ].join(' · ');
}

type Pictures = (row: Row) => string | null;

/** Some Pokémon, a few of them until the rest are asked for. `says` goes ahead of what is said of each. */
function Mons({ rows, pictures, says }: { rows: readonly Row[]; pictures: Pictures; says?: (row: Row) => string }) {
  const [all, setAll] = useState(false);

  return (
    <>
      <ul class={all ? 'mons all' : 'mons'}>
        {rows.slice(0, all ? undefined : FEW).map((row) => {
          const picture = pictures(row);

          return (
            <li key={row.index}>
              {picture === null ? <span class="unknown" /> : <Sprite src={picture} size={48} />}
              <span class="about">
                <span class="mon-name">{shownName(row)}</span>
                <span>
                  CP {row.cp} · Level {levelText(row.level)} · {row.iv.attack}/{row.iv.defense}/{row.iv.stamina}
                </span>
                <span>{[says?.(row), wordsOf(row)].filter(Boolean).join(' · ')}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {rows.length > FEW && (
        <button type="button" class="more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length.toLocaleString(LOCALE)}`}
        </button>
      )}
    </>
  );
}

/** The button that copies one search, and the search to copy by hand where the browser refuses. */
function SearchCopy({ found, already }: { found: Found; already: boolean | undefined }) {
  const { label, refused, ref, copy } = useCopy<HTMLTextAreaElement>(found.query, already);
  const [ever, setEver] = useState(already === true);
  const name = found.name === null ? 'Copy search' : `Copy ${found.name} (${found.rows.length.toLocaleString(LOCALE)})`;

  return (
    <li>
      <button
        type="button"
        class="copy"
        aria-live="polite"
        onClick={async () => {
          if (await copy()) {
            setEver(true);
          }
        }}
      >
        {label === 'Copy' ? name : label}
        {ever && label === 'Copy' && found.name !== null && ' ✓'}
      </button>
      {refused && (
        <label class="by-hand">
          {copyHint(navigator)}.
          <textarea ref={ref} value={found.query} rows={3} readOnly spellcheck={false} />
        </label>
      )}
    </li>
  );
}

/**
 * The button that works out the searches for a group and copies the one there is, or a button for each where the group
 * takes several. Worked out once it is pressed, since each takes the judging of a good many terms over every Pokémon,
 * and kept for as long as it finds the group.
 */
function GroupSearch({ rows, group, others, judge, pictures }: { group: Group } & Context) {
  const [busy, setBusy] = useState(false);
  const working = useRef<AbortController | null>(null);
  const id = useId();

  // What was found, and how copying the one search went, or undefined where the reader has several to copy.
  const [searches, setSearches] = useState<(Searches & { copied: boolean | undefined }) | null>(null);

  // How far it has got, once it has taken longer than a slice.
  const [share, setShare] = useState<number | null>(null);

  const besides = others.filter((other) => other !== group);

  useEffect(() => () => working.current?.abort(), []);

  // Asked of the search rather than taken from the judge being another, as the page makes one about once an hour, which
  // can be while the reader is in the game with a search still to come back for.
  useLayoutEffect(() => {
    if (searches !== null && !stillFind(searches, rows, group, besides, judge)) {
      keepFocus(`#${id} .copy`);
      setSearches(null);
    }
  }, [searches, rows, group.rows, others, judge]);

  async function find() {
    if (working.current !== null) {
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;

    working.current = controller;
    setBusy(true);

    const finding = bySlices(searchesFor(rows, group, besides, judge), { onShare: setShare, signal });

    // The clipboard is asked at once, while the press is fresh, and given the search when it lands.
    const landed = await copyWhenReady(
      finding.then(({ found: [only, ...rest] }) => (rest.length > 0 ? null : (only?.query ?? null))),
    );

    try {
      const made = await finding;

      keepFocus(`#${id} .copy`);
      setSearches({ ...made, copied: made.found.length === 1 ? landed : undefined });
    } catch (error) {
      if (!signal.aborted) {
        console.error(`the searches for ${group.key}: ${said(error)}`);
      }
    }

    working.current = null;
    setBusy(false);
    setShare(null);
  }

  const found = searches?.found ?? [];

  return (
    <div class="searches" id={id}>
      <ul>
        {searches === null ? (
          <li>
            <button type="button" class="copy" aria-disabled={busy} onClick={find}>
              Copy search
            </button>
          </li>
        ) : (
          found.map((one) => <SearchCopy key={one.query} found={one} already={searches.copied} />)
        )}
      </ul>
      {share !== null && <progress value={share} aria-label="Finding a search" />}
      <p role="status">
        {found.length === 1 && 'Paste it into the search box in the game.'}
        {found.length > 1 && `This takes ${found.length} searches. Copy one, use it in the game, then the next.`}
        {found.some(({ aging }) => aging) && ' Use it today, as it goes by how long ago each was caught.'}
      </p>
      {searches !== null && searches.byHand.length > 0 && (
        <>
          <p>No search finds {searches.byHand.length === 1 ? 'this one' : 'these'} alone, so look by hand.</p>
          <Mons rows={searches.byHand} pictures={pictures} />
        </>
      )}
    </div>
  );
}

/** What every group on the page is drawn with. */
interface Context {
  rows: readonly Row[];
  judge: Judge;
  pictures: Pictures;
  ticked: (group: Pick<Group, 'key' | 'rows'>) => boolean;
  onTick: (group: Pick<Group, 'key' | 'rows'>, on: boolean) => void;

  /** Every group on the page. A search for one goes by nothing that doing the rest changes. */
  others: readonly Group[];
}

/** The heading of a group with the box that ticks it off, which `count` follows. */
function Tick({
  group,
  title,
  count,
  ticked,
  onTick,
}: { group: Pick<Group, 'key' | 'rows'>; title: string; count?: string } & Pick<Context, 'ticked' | 'onTick'>) {
  return (
    <h3>
      <label class="tick">
        <input
          type="checkbox"
          checked={ticked(group)}
          onChange={(event) => onTick(group, event.currentTarget.checked)}
        />
        <span class="what">{title}</span>
        {count !== undefined && <span class="count">{count}</span>}
      </label>
    </h3>
  );
}

/** A group to do: its box, the button for a search that finds it and its Pokémon, folded away once it is ticked. */
function GroupCard({ group, ...context }: { group: Group } & Context) {
  const done = context.ticked(group);
  const ordered = useMemo(() => sorted(group.rows, ORDER), [group.rows]);

  return (
    <div class={done ? 'panel done' : 'panel'}>
      <Tick group={group} title={group.title} count={counted(group.rows.length)} {...context} />
      <div class="todo" hidden={done}>
        {group.help !== undefined && <p class="help">{group.help}</p>}
        <GroupSearch group={group} {...context} />
        <Mons rows={ordered} pictures={context.pictures} />
      </div>
    </div>
  );
}

/**
 * The changes the reader is to make, from their export and `settings`, which the page draws afresh for a change of
 * either. A judge made since for its age is no such change: it has the plan worked out again, and each group keeps the
 * searches found by the one before while they still find it.
 */
function Changes({
  rows,
  data,
  judge,
  isMeta,
  tradeValue,
  settings,
  prints,
  onPrints,
}: Pick<Inputs, 'rows' | 'isMeta' | 'tradeValue' | 'settings'> & {
  data: GameData;
  judge: Judge;
  onPrints: (prints: Done['prints']) => void;

  /** The print of each group that is ticked off, by its key. */
  prints: Done['prints'];
}) {
  const { exportedOn, madeUp, tagNames } = useInventory();
  const icons = useTable<Icons>(POKEMON_ICONS, 'some Pokémon will show no picture');
  const [folded, setFolded] = useState(true);
  const pictures = useMemo(() => sprites(data, icons), [data, icons]);

  const plan = useMemo(
    () => defaultStrategy({ rows, settings, tags: tagNames, now: Date.now(), isMeta, tradeValue }),
    [rows, settings, tagNames, isMeta, tradeValue],
  );

  const sections = useMemo(() => sectionsOf(plan), [plan]);
  const others = useMemo(() => sections.flatMap(({ groups }) => groups), [sections]);
  const transfer = useMemo(() => transferOf(plan), [plan]);

  const context: Context = {
    rows,
    judge,
    pictures,
    others,
    ticked: (group) => prints[group.key] === printOf(group),
    onTick: (group, on) => {
      const kept = Object.entries(prints).filter(([key]) => key !== group.key);

      onPrints(Object.fromEntries(on ? [...kept, [group.key, printOf(group)]] : kept));
    },
  };

  // The names are in its key, so that it is no longer ticked once there is another to create.
  const create = { key: `create ${plan.create.join()}`, rows: [] };

  const from = new Map(plan.tooNew.map(({ row, from: day }) => [row, day]));
  const waiting = useMemo(
    () => plan.tooNew.toSorted((one, two) => one.from - two.from).map(({ row }) => row),
    [plan.tooNew],
  );

  return (
    <>
      <p class="summary">
        {counted(rows.length)}
        {asOf(exportedOn)}
        {madeUp ? ', from the demo' : ''}.{' '}
        {plan.create.length + sections.length === 0
          ? 'Nothing to change.'
          : 'Make these changes in the game, then tick them off here.'}
      </p>

      {plan.create.length > 0 && (
        <section aria-labelledby="createLabel">
          <h2 id="createLabel">Create tags</h2>
          <div class={context.ticked(create) ? 'panel done' : 'panel'}>
            <Tick group={create} title={plan.create.join(', ')} {...context} />
          </div>
        </section>
      )}

      {sections.map(({ title, help, groups }, at) => (
        <section key={title} aria-labelledby={`section${at}`}>
          <h2 id={`section${at}`}>{title}</h2>
          {help !== undefined && <p class="help">{help}</p>}
          {groups.map((group) => (
            <GroupCard key={group.key} group={group} {...context} />
          ))}
        </section>
      ))}

      {waiting.length > 0 && (
        <section aria-labelledby="tooNewLabel">
          <h2 id="tooNewLabel">Too new to tag</h2>
          <p class="help">A Remote Trade takes a Pokémon 30 days after you catch it. Add the tag from the day shown.</p>
          <div class="panel">
            <Mons
              rows={waiting}
              pictures={pictures}
              says={(row) => `From ${dayOf(new Date(from.get(row) ?? 0), new Date())}`}
            />
          </div>
        </section>
      )}

      {transfer.rows.length > 0 && (
        <section aria-labelledby="transferLabel">
          <h2 id="transferLabel">
            <button
              type="button"
              class="fold"
              aria-expanded={!folded}
              aria-controls="transferBody"
              onClick={() => setFolded(!folded)}
            >
              {transfer.title} ({transfer.rows.length.toLocaleString(LOCALE)})
            </button>
          </h2>
          <div id="transferBody" class="folds" hidden={folded}>
            <p class="help">
              Check each one before you transfer it. This is everything the settings give no reason to keep, so it can
              hold the only one you have of a form, Lucky Pokémon and ones with a legacy move.
            </p>
            <GroupCard group={{ ...transfer, title: 'Checked and transferred' }} {...context} />
          </div>
        </section>
      )}

      {plan.unknown.length > 0 && (
        <p class="empty">Not checked: {counted(plan.unknown.length)} the site doesn't know yet.</p>
      )}
    </>
  );
}

/** The settings, folded away after the first visit. A box is read once the reader leaves it, not at each letter. */
function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (settings: Settings) => void }) {
  const { tagNames } = useInventory();
  const [folded, setFolded] = useState(loadFolded);

  const fold = () => {
    setFolded(!folded);
    storeFolded(!folded);
  };

  return (
    <section class="panel" aria-labelledby="settingsLabel">
      <h2 id="settingsLabel">
        <button type="button" class="fold" aria-expanded={!folded} aria-controls="settingsBody" onClick={fold}>
          Settings
        </button>
      </h2>
      <div id="settingsBody" class="folds" hidden={folded}>
        <p class="help">
          Only these tags are added and removed. Clear a tag to turn it off. A Pokémon with any other tag of yours is
          kept.
        </p>
        <datalist id="ownTags">
          {[...new Set([...tagNames, REMOTE_TRADE])].map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
        <table>
          <thead>
            <tr>
              <th scope="col">Pokémon</th>
              <th scope="col">Tag</th>
              <th scope="col">Favourite</th>
            </tr>
          </thead>
          <tbody>
            {RULE_IDS.map((rule) => (
              <tr key={rule}>
                <th scope="row">{RULE_NAMES[rule]}</th>
                <td>
                  <input
                    type="text"
                    list="ownTags"
                    placeholder="Off"
                    aria-label={`Tag for ${RULE_NAMES[rule]}`}
                    value={settings.tags[rule]}
                    onChange={({ currentTarget: { value } }) =>
                      onChange({ ...settings, tags: { ...settings.tags, [rule]: value.trim() } })
                    }
                  />
                </td>
                <td>
                  {rule in settings.favourites && (
                    <input
                      type="checkbox"
                      aria-label={`Favourite for ${RULE_NAMES[rule]}`}
                      checked={settings.favourites[rule as FavouriteRuleId]}
                      onChange={({ currentTarget: { checked } }) =>
                        onChange({ ...settings, favourites: { ...settings.favourites, [rule]: checked } })
                      }
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <fieldset>
          <legend>How many of each to keep for trade</legend>
          {(Object.keys(VALUE_NAMES) as (keyof Settings['quantities'])[]).map((value) => (
            <label key={value}>
              {VALUE_NAMES[value]}
              <input
                type="number"
                min={0}
                value={settings.quantities[value]}
                onChange={({ currentTarget }) => {
                  if (currentTarget.value !== '' && isQuantity(currentTarget.valueAsNumber)) {
                    onChange({
                      ...settings,
                      quantities: { ...settings.quantities, [value]: currentTarget.valueAsNumber },
                    });
                  } else {
                    currentTarget.value = String(settings.quantities[value]);
                  }
                }}
              />
            </label>
          ))}
        </fieldset>
      </div>
    </section>
  );
}

export default function Organise() {
  const { rows, data, judge } = useExport(false);
  const [settings, setSettings] = useState(loadSettings);
  const [done, setDone] = useState(loadDone);

  useLayoutEffect(() => writeTitle('organise'), []);

  useEffect(
    () =>
      onSavedElsewhere([SETTINGS_KEY, DONE_KEY], () => {
        setSettings(loadSettings());
        setDone(loadDone());
      }),
    [],
  );

  // Kept here rather than in `Changes`, which a change of settings draws afresh, since neither goes by the settings.
  // The answers go with the export they are of.
  const isMeta = useMemo(() => data && remembered(metaOf(data)), [data, rows]);
  const tradeValue = useMemo(() => judge && remembered(tradeValueOf(judge)), [judge]);

  // What was ticked off of another export's plan says nothing of this one's.
  const print = useMemo(() => exportPrint(rows ?? []), [rows]);
  const prints = done?.export === print ? done.prints : {};

  const tick = (ticked: Done['prints']) => {
    const next = { export: print, prints: ticked };

    setDone(next);
    storeDone(next);
  };

  return (
    <>
      <header class="page">
        <h1 class="sr">Organise</h1>
        <p class="sub">
          Put your Pokémon storage in order. This page checks your Pokémon against a set of rules, then lists which to
          tag, favourite or nickname and which you could trade or transfer. It changes nothing in the game for you.
        </p>
      </header>
      <main class="organise" tabIndex={-1}>
        {rows === null || data === null || judge === null || isMeta === null || tradeValue === null ? (
          <NoRows held={rows !== null} to="see what to tag, favourite and trade" button="copy" focus=".organise" />
        ) : (
          <>
            <SettingsPanel
              settings={settings}
              onChange={(changed) => {
                setSettings(changed);
                storeSettings(changed);
              }}
            />
            <Changes
              key={`${print} ${JSON.stringify(settings)}`}
              rows={rows}
              data={data}
              judge={judge}
              isMeta={isMeta}
              tradeValue={tradeValue}
              settings={settings}
              prints={prints}
              onPrints={tick}
            />
          </>
        )}
      </main>
    </>
  );
}
