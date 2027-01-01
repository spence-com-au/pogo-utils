/**
 * The Organise page: the changes that would put the reader's storage in order, worked out from their export by the
 * Default strategy and the settings at the top, for them to make by hand in the game. Each group of changes has a
 * search to copy that finds its Pokémon there, and a box to tick it off by. Under the settings the reader can pick
 * species to see the changes for those alone.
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
import { narrowed, sectionsOf, transferOf, type Group } from '../organise/groups.js';
import { metaOf } from '../organise/meta.js';
import {
  countTicked,
  DONE_KEY,
  exportPrint,
  isQuantity,
  loadDone,
  loadFolded,
  loadSettings,
  loadSpecies,
  SETTINGS_KEY,
  SPECIES_KEY,
  storeDone,
  storeFolded,
  storeSettings,
  storeSpecies,
  withTick,
  type Done,
  type Tickable,
} from '../organise/saved.js';
import { searchesFor, stillFind, type Found, type Searches } from '../organise/searches.js';
import { RULE_IDS, type FavouriteRuleId, type RuleId, type Settings } from '../organise/settings.js';
import { tradeValueOf } from '../organise/trade-values.js';
import { copyHint } from '../platform.js';
import type { Icons } from '../pokedex/icons.js';
import { sprites } from '../pokedex/pictures.js';
import { useTable } from '../pokedex/tables.js';
import { wornTitles } from '../pokemon/costumes.js';
import { foldKeepingSymbols } from '../pokemon/names.js';
import { pressAgain } from '../press.js';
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

  // By key, since the group can be the part of one of them that is of the species picked.
  const besides = others.filter(({ key }) => key !== group.key);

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
  ticked: Done['ticked'];
  onTick: (box: Tickable, on: boolean) => void;

  /**
   * Every group of the whole plan, whichever species are picked. A search for one goes by nothing that doing the rest
   * changes.
   */
  others: readonly Group[];
}

/**
 * The heading of a group with the box that ticks it off, which `count` follows. The box is neither on nor off where
 * only some of its items are, as after ticking a group off for one species and picking another as well.
 */
function Tick({
  box,
  title,
  count,
  ticked,
  onTick,
}: { box: Tickable; title: string; count?: string } & Pick<Context, 'ticked' | 'onTick'>) {
  const done = countTicked(ticked, box);

  return (
    <h3>
      <label class="tick">
        <input
          type="checkbox"
          checked={done === box.items.length}
          indeterminate={done > 0 && done < box.items.length}
          onChange={(event) => onTick(box, event.currentTarget.checked)}
        />
        <span class="what">{title}</span>
        {count !== undefined && <span class="count">{count}</span>}
      </label>
    </h3>
  );
}

/** A group to do: its box, the button for a search that finds it and its Pokémon, folded away once it is ticked. */
function GroupCard({ group, ...context }: { group: Group } & Context) {
  const box = { key: group.key, items: group.rows.map(({ index }) => index) };
  const done = countTicked(context.ticked, box) === box.items.length;
  const ordered = useMemo(() => sorted(group.rows, ORDER), [group.rows]);

  return (
    <div class={done ? 'panel done' : 'panel'}>
      <Tick box={box} title={group.title} count={counted(group.rows.length)} {...context} />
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
 *
 * The plan is worked out from every Pokémon whichever `species` are picked, and only those are shown, since a search
 * looks through all of them in the game and a change done for another species still counts.
 */
function Changes({
  rows,
  data,
  judge,
  isMeta,
  tradeValue,
  settings,
  species,
  ticked,
  onTicked,
}: Pick<Inputs, 'rows' | 'isMeta' | 'tradeValue' | 'settings'> & {
  data: GameData;
  judge: Judge;
  ticked: Done['ticked'];
  onTicked: (ticked: Done['ticked']) => void;

  /** The names of the species to show the changes for, or none for them all. */
  species: readonly string[];
}) {
  const { exportedOn, madeUp, tagNames } = useInventory();
  const icons = useTable<Icons>(POKEMON_ICONS, 'some Pokémon will show no picture');
  const [folded, setFolded] = useState(true);
  const pictures = useMemo(() => sprites(data, icons), [data, icons]);

  const whole = useMemo(
    () => defaultStrategy({ rows, settings, tags: tagNames, now: Date.now(), isMeta, tradeValue }),
    [rows, settings, tagNames, isMeta, tradeValue],
  );

  const isShown = (row: Row) => species.length === 0 || (row.species !== null && species.includes(row.species));
  const shown = useMemo(() => rows.filter(isShown).length, [rows, species]);
  const plan = useMemo(() => narrowed(whole, isShown), [whole, species]);

  const sections = useMemo(() => sectionsOf(plan), [plan]);
  const others = useMemo(() => sectionsOf(whole).flatMap(({ groups }) => groups), [whole]);
  const transfer = useMemo(() => transferOf(plan), [plan]);

  const context: Context = {
    rows,
    judge,
    pictures,
    others,
    ticked,
    onTick: (box, on) => onTicked(withTick(ticked, box, on)),
  };

  // A card is drawn afresh for other species, which stops a search it was finding for the ones before.
  const cardKey = ({ key }: Group) => [key, ...species].join('\n');

  const create: Tickable = { key: 'create', items: plan.create };

  const from = new Map(plan.tooNew.map(({ row, from: day }) => [row, day]));
  const waiting = useMemo(
    () => plan.tooNew.toSorted((one, two) => one.from - two.from).map(({ row }) => row),
    [plan.tooNew],
  );

  return (
    <>
      <p class="summary" aria-live="polite" aria-atomic="true">
        {species.length > 0 && `${shown.toLocaleString(LOCALE)} of `}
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
          <div class={countTicked(ticked, create) === create.items.length ? 'panel done' : 'panel'}>
            <Tick box={create} title={plan.create.join(', ')} {...context} />
          </div>
        </section>
      )}

      {sections.map(({ title, help, groups }, at) => (
        <section key={title} aria-labelledby={`section${at}`}>
          <h2 id={`section${at}`}>{title}</h2>
          {help !== undefined && <p class="help">{help}</p>}
          {groups.map((group) => (
            <GroupCard key={cardKey(group)} group={group} {...context} />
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
            <GroupCard key={cardKey(transfer)} group={{ ...transfer, title: 'Checked and transferred' }} {...context} />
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

/**
 * The species the page is narrowed to, each with a ✕, and a box to add another by its name. The box offers the species
 * the reader has, and takes one as its suggestion is picked or once the reader presses Enter or leaves it.
 */
function SpeciesPanel({
  rows,
  species,
  onChange,
}: {
  rows: readonly Row[];
  species: readonly string[];
  onChange: (species: readonly string[]) => void;
}) {
  // What was typed that names no species the reader has.
  const [unheld, setUnheld] = useState<string | null>(null);

  const held = useMemo(
    () => [...new Set(rows.toSorted((one, two) => one.number - two.number).flatMap((row) => row.species ?? []))],
    [rows],
  );

  function add(box: HTMLInputElement) {
    const typed = box.value.trim();
    const name = held.find((one) => foldKeepingSymbols(one) === foldKeepingSymbols(typed));

    setUnheld(typed === '' || name !== undefined ? null : typed);

    if (name !== undefined) {
      box.value = '';

      if (!species.includes(name)) {
        onChange([...species, name]);
      }
    }
  }

  return (
    <div class="panel species">
      <label>
        Show only these species
        <input
          type="text"
          list="ownSpecies"
          placeholder={species.length === 0 ? 'All species' : 'Add another'}
          autocomplete="off"
          spellcheck={false}
          onChange={({ currentTarget }) => add(currentTarget)}
        />
      </label>
      <datalist id="ownSpecies">
        {held
          .filter((name) => !species.includes(name))
          .map((name) => (
            <option key={name} value={name} />
          ))}
      </datalist>
      <p role="status">{unheld !== null && `You have no species called ${unheld}.`}</p>
      {species.length > 0 && (
        <ul>
          {species.map((name) => (
            <li key={name}>
              <button
                type="button"
                class="drop"
                aria-label={`Remove ${name}`}
                onClick={(event) => {
                  pressAgain(event, '.species .drop');
                  keepFocus('.species :is(input, .drop)');
                  onChange(species.filter((one) => one !== name));
                }}
              >
                {name} <span aria-hidden="true">✕</span>
              </button>
            </li>
          ))}
          {species.length > 1 && (
            <li>
              <button
                type="button"
                class="more"
                onClick={() => {
                  keepFocus('.species input');
                  onChange([]);
                }}
              >
                Show all species
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

export default function Organise() {
  const { rows, data, judge } = useExport(false);
  const [settings, setSettings] = useState(loadSettings);
  const [species, setSpecies] = useState<readonly string[]>(loadSpecies);
  const [done, setDone] = useState(loadDone);

  useLayoutEffect(() => writeTitle('organise'), []);

  useEffect(
    () =>
      onSavedElsewhere([SETTINGS_KEY, SPECIES_KEY, DONE_KEY], () => {
        setSettings(loadSettings());
        setSpecies(loadSpecies());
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
  const ticked = done?.export === print ? done.ticked : {};

  const tick = (now: Done['ticked']) => {
    const next = { export: print, ticked: now };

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
            <SpeciesPanel
              rows={rows}
              species={species}
              onChange={(changed) => {
                setSpecies(changed);
                storeSpecies(changed);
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
              species={species}
              ticked={ticked}
              onTicked={tick}
            />
          </>
        )}
      </main>
    </>
  );
}
