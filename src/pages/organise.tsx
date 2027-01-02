/**
 * The Organise page: the changes that would put the reader's storage in order, worked out from their export by the
 * Default strategy and the settings at the top, for them to make by hand in the game. Each group of changes has a
 * search to copy that finds its Pokémon there, and a box to tick it off by. Under the settings the reader can pick
 * species to see the changes for those alone.
 */

import type { ComponentChildren, ComponentProps, TargetedInputEvent } from 'preact';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import type { GameData } from '../core/game-master.mts';
import { useCopy } from '../copy.js';
import { copyWhenReady } from '../dom.js';
import { said } from '../errors.js';
import { keepFocus } from '../focus.js';
import { POKEMON_ICONS } from '../generated.js';
import { COPY_ICON, DONE_ICON, icon } from '../icons.js';
import { useInventory } from '../inventory-store.js';
import { LOCALE } from '../locale.js';
import { dayOf } from '../notices.js';
import type { Inputs } from '../organise/default-strategy.js';
import { narrowed, sectionsOf, transferOf, type Group } from '../organise/groups.js';
import {
  countTicked,
  DONE_KEY,
  exportPrint,
  isQuantity,
  loadDemoDone,
  loadDone,
  loadFolded,
  loadSettings,
  loadSpecies,
  SETTINGS_KEY,
  SPECIES_KEY,
  storeDemoDone,
  storeDone,
  storeFolded,
  storeSettings,
  storeSpecies,
  withTick,
  type Done,
  type Tickable,
} from '../organise/saved.js';
import { searchesFor, stillFind, type Found, type Searches } from '../organise/searches.js';
import { RULE_IDS, RULES, type FavouriteRuleId, type Kind, type RuleId, type Settings } from '../organise/settings.js';
import { workingsOf, type Workings } from '../organise/workings.js';
import { copyHint } from '../platform.js';
import type { Icons } from '../pokedex/icons.js';
import { sprites } from '../pokedex/pictures.js';
import { useTable } from '../pokedex/tables.js';
import { wornTitles } from '../pokemon/costumes.js';
import { fold as foldName, foldKeepingSymbols } from '../pokemon/names.js';
import { pressAgain } from '../press.js';
import { writeTitle } from '../router.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import { badgesOf, movesOf } from '../search/detail.js';
import { levelText, shownName, sorted, withForm } from '../search/results.js';
import { AGING_NOTE, bySlices, type Judge } from '../search/stand-in.js';
import type { SortKey } from '../search/view.js';
import { Sprite } from '../sprite.js';
import { REMOTE_TRADE, type Row } from '../inventory/snapshot.mts';
import { Grid } from './card-grid.js';
import { useExport } from './search-hooks.js';
import { AsOf, NoRows } from './unread-export.js';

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

/** What a tag does for a Pokémon, as the settings name each kind of rule, in the order they list them. */
const KIND_NAMES: Record<Kind, string> = {
  keep: 'Tags that keep a Pokémon',
  label: 'Tags that only say what it is',
  trade: 'Tag for trades',
};

const VALUE_NAMES: Record<keyof Settings['quantities'], string> = {
  high: 'High value',
  medium: 'Medium value',
  low: 'Low value',
};

/** How many Pokémon are listed until the reader asks for them all: a row of them on a wide window. */
const FEW = 3;

/** How many pictures a folded group draws at most: what its line has room for on a wide window. */
const LINE = 9;

/** The order a group's Pokémon are listed in: the Pokédex's, the strongest first of each species. */
const ORDER: readonly SortKey[] = (['number', 'cp'] as const).map((by) => ({ by, reversed: false }));

const counted = (count: number) => `${count.toLocaleString(LOCALE)} Pokémon`;

/**
 * How many Pokémon a list draws whole. A longer one draws only those near the window, which is all that Find in page or
 * Select all then reaches.
 */
const WHOLE = 200;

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

/** A Pokémon's picture, or the room for it where there is none. */
function Picture({ row, pictures }: { row: Row; pictures: Pictures }) {
  const picture = pictures(row);

  return picture === null ? <span class="unknown" /> : <Sprite src={picture} size={48} />;
}

/**
 * A Pokémon's picture with three lines beside it, `says` going ahead of what it is. One whose lines may be `cut` short
 * has them whole in its title.
 */
function Mon({
  row,
  pictures,
  says,
  cut = false,
}: {
  row: Row;
  pictures: Pictures;
  says?: (row: Row) => string;
  cut?: boolean;
}) {
  const name = shownName(row);
  const figures = `CP ${row.cp} · Level ${levelText(row.level)} · ${row.iv.attack}/${row.iv.defense}/${row.iv.stamina}`;
  const rest = [says?.(row), wordsOf(row)].filter(Boolean).join(' · ');

  return (
    <>
      <Picture row={row} pictures={pictures} />
      <span class="about" title={cut ? [name, figures, rest].filter(Boolean).join('\n') : undefined}>
        <span class="mon-name">{name}</span>
        <span>{figures}</span>
        <span>{rest}</span>
      </span>
    </>
  );
}

/**
 * Some Pokémon, folded until the rest are asked for: to the first few, or to a line of pictures where `line` is set,
 * which is on the button that lists them. `says` goes ahead of what is said of each, and `name` tells a screen reader
 * which Pokémon the button is for.
 */
function Mons({
  rows,
  pictures,
  name,
  line = false,
  says,
}: {
  rows: readonly Row[];
  pictures: Pictures;
  name: string;
  line?: boolean;
  says?: (row: Row) => string;
}) {
  const [all, setAll] = useState(false);
  const folds = rows.length > FEW;
  const listed = all || !folds ? rows : rows.slice(0, line ? 0 : FEW);

  const more = folds && (
    <button type="button" class={line ? 'more line' : 'more'} aria-expanded={all} onClick={() => setAll(!all)}>
      {line && !all && (
        <span class="pictures">
          {rows.slice(0, LINE).map((row) => (
            <Picture key={row.index} row={row} pictures={pictures} />
          ))}
        </span>
      )}
      <span>
        {all ? 'Show fewer' : `Show all ${rows.length.toLocaleString(LOCALE)}`}
        <span class="sr">: {name}</span>
      </span>
    </button>
  );

  return (
    <>
      {line && more}
      {listed.length > WHOLE ? (
        <Grid
          items={listed}
          keyOf={({ index }) => index}
          card={(row, place, of) => (
            <li class="slot" aria-posinset={place} aria-setsize={of}>
              <Mon row={row} pictures={pictures} says={says} cut />
            </li>
          )}
        />
      ) : (
        listed.length > 0 && (
          <ul class="mons">
            {listed.map((row) => (
              <li key={row.index}>
                <Mon row={row} pictures={pictures} says={says} />
              </li>
            ))}
          </ul>
        )
      )}
      {!line && more}
    </>
  );
}

/**
 * A group as a button for it names it. A screen reader can list the buttons alone, without the headings that say if a
 * tag is to go on or come off.
 */
const spokenOf = ({ title, change }: Group) =>
  change?.tag === undefined ? title : `${change.on ? 'Add' : 'Remove'} ${title}`;

/** The button that copies one search of a group, and the search to copy by hand where the browser refuses. */
function SearchCopy({ found, group, already }: { found: Found; group: Group; already: boolean | undefined }) {
  const { label, copied, refused, ref, copy } = useCopy<HTMLTextAreaElement>(found.query, already);
  const [ever, setEver] = useState(already === true);

  // One of several stays marked once it is copied, as the reader goes to the game and back for each.
  const marked = ever && found.name !== null;

  return (
    <li>
      <button
        type="button"
        class={['copy', marked && 'used', copied && 'worked'].filter(Boolean).join(' ')}
        aria-live="polite"
        onClick={async () => {
          if (await copy()) {
            setEver(true);
          }
        }}
      >
        {icon(marked || copied ? DONE_ICON : COPY_ICON)}
        {label !== 'Copy' ? (
          label
        ) : found.name === null ? (
          <span>
            Copy search<span class="sr">: {spokenOf(group)}</span>
          </span>
        ) : (
          <span>
            <span class="sr">Copy </span>
            {found.name} ({found.rows.length.toLocaleString(LOCALE)})
            <span class="sr">
              : {spokenOf(group)}
              {marked && ', copied'}
            </span>
          </span>
        )}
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
              {icon(COPY_ICON)}
              <span>
                Copy search<span class="sr">: {spokenOf(group)}</span>
              </span>
            </button>
          </li>
        ) : (
          found.map((one) => <SearchCopy key={one.query} found={one} group={group} already={searches.copied} />)
        )}
      </ul>
      {share !== null && <progress value={share} aria-label="Finding a search" />}
      <p role="status">
        {found.length === 1 && 'Paste it into the search box in the game.'}
        {found.length > 1 && `This takes ${found.length} searches. Copy one, use it in the game, then the next.`}
        {found.some(({ aging }) => aging) && ` ${AGING_NOTE}`}
      </p>
      {searches !== null && searches.byHand.length > 0 && (
        <>
          <p>No search finds {searches.byHand.length === 1 ? 'this one' : 'these'} alone, so look by hand.</p>
          <Mons rows={searches.byHand} pictures={pictures} name={`${spokenOf(group)}, by hand`} />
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

/** What ticks a group off. */
const boxOf = ({ key, rows }: Group): Tickable => ({ key, items: rows.map(({ index }) => index) });

const isDone = (ticked: Done['ticked'], box: Tickable) => countTicked(ticked, box) === box.items.length;

/**
 * Something to do in the game: the box that ticks it off, its name, how many Pokémon it is for and what to do it with,
 * which is folded away once it is ticked. The box is neither on nor off where only some of its items are, as after
 * ticking a group off for one species and picking another as well. `tag` is set where the name is a tag's.
 */
function Step({
  box,
  title,
  tag = false,
  count,
  ticked,
  onTick,
  children,
}: {
  box: Tickable;
  title: string;
  tag?: boolean;
  count?: string;
  children: ComponentChildren;
} & Pick<Context, 'ticked' | 'onTick'>) {
  const done = isDone(ticked, box);

  return (
    <li class={done ? 'step done' : 'step'}>
      <h3>
        <label class="tick">
          <input
            type="checkbox"
            checked={done}
            indeterminate={!done && countTicked(ticked, box) > 0}
            onChange={(event) => onTick(box, event.currentTarget.checked)}
          />
          <span class="names">
            <span class={tag ? 'what tag' : 'what'}>{title}</span>
            {count !== undefined && <span class="count">{count}</span>}
          </span>
        </label>
      </h3>
      <div class="todo" hidden={done}>
        {children}
      </div>
    </li>
  );
}

/** A group to do, with the button for a search that finds it and its Pokémon. */
function GroupStep({ group, ...context }: { group: Group } & Context) {
  const ordered = useMemo(() => sorted(group.rows, ORDER), [group.rows]);

  return (
    <Step
      box={boxOf(group)}
      title={group.title}
      tag={group.change?.tag !== undefined}
      count={counted(group.rows.length)}
      {...context}
    >
      {group.help !== undefined && <p class="help">{group.help}</p>}
      <GroupSearch group={group} {...context} />
      <Mons line rows={ordered} pictures={context.pictures} name={spokenOf(group)} />
    </Step>
  );
}

/**
 * The changes the reader is to make, from their export and `settings`, which the page draws afresh for a change of
 * either. A judge made since for its age is no such change: it has the plan asked for again, which is another only once
 * a Pokémon is no longer too new to tag, and each group keeps the searches found by the one before while they still
 * find it.
 *
 * The plan is worked out from every Pokémon whichever `species` are picked, and only those are shown, since a search
 * looks through all of them in the game and a change done for another species still counts.
 */
function Changes({
  rows,
  data,
  judge,
  workings,
  settings,
  species,
  ticked,
  onTicked,
}: Pick<Inputs, 'rows' | 'settings'> & {
  data: GameData;
  judge: Judge;
  workings: Workings;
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
    () => workings.plan({ settings, tags: tagNames, now: Date.now() }),
    [workings, settings, tagNames, judge],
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

  // A group is drawn afresh for other species, which stops a search it was finding for the ones before.
  const stepKey = ({ key }: Group) => [key, ...species].join('\n');

  const create: Tickable = { key: 'create', items: plan.create };
  const boxes = [create, ...sections.flatMap(({ groups }) => groups.map(boxOf))].filter(
    ({ items }) => items.length > 0,
  );
  const done = boxes.filter((box) => isDone(ticked, box)).length;

  const from = new Map(plan.tooNew.map(({ row, from: day }) => [row, day]));
  const waiting = useMemo(
    () => plan.tooNew.toSorted((one, two) => one.from - two.from).map(({ row }) => row),
    [plan.tooNew],
  );

  return (
    <>
      <div class="panel overview">
        <p class="summary" aria-live="polite" aria-atomic="true">
          {species.length > 0 && `${shown.toLocaleString(LOCALE)} of `}
          {counted(rows.length)}
          {exportedOn !== null && <AsOf exportedOn={exportedOn} />}
          {madeUp && ', from the demo'}
          {boxes.length === 0 && '. Nothing to change.'}
        </p>
        {boxes.length > 0 && (
          <>
            <p class="tally">
              {done} of {boxes.length} done
            </p>
            <progress max={boxes.length} value={done} aria-label="Changes done" />
            <p class="help">
              {done === boxes.length
                ? 'All done. Open a new export with 📱 in the top bar to check that nothing is left.'
                : 'Copy a search, paste it into the search box in the game and change every Pokémon it finds. Then tick it off here.'}
            </p>
          </>
        )}
      </div>

      {plan.create.length > 0 && (
        <section aria-labelledby="createLabel">
          <h2 id="createLabel">Create tags</h2>
          <p class="help">
            You don't have these tags yet. To use one of your own instead, change its name in Settings.
          </p>
          <ul class="panel steps">
            <Step
              box={create}
              title={`${plan.create.length} new ${plan.create.length === 1 ? 'tag' : 'tags'}`}
              {...context}
            >
              <ul class="tags">
                {plan.create.map((tag) => (
                  <li key={tag} class="tag">
                    {tag}
                  </li>
                ))}
              </ul>
            </Step>
          </ul>
        </section>
      )}

      {sections.map(({ title, help, groups }, at) => (
        <section key={title} aria-labelledby={`section${at}`}>
          <h2 id={`section${at}`}>{title}</h2>
          {help !== undefined && <p class="help">{help}</p>}
          <ul class="panel steps">
            {groups.map((group) => (
              <GroupStep key={stepKey(group)} group={group} {...context} />
            ))}
          </ul>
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
              name="Too new to tag"
              says={(row) => `From ${dayOf(new Date(from.get(row) ?? 0), new Date())}`}
            />
          </div>
        </section>
      )}

      {transfer.rows.length > 0 && (
        <section class="panel" aria-labelledby="transferLabel">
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
            <p class="caution">
              Check each one before you transfer it. The settings give no reason to keep these, but they can include the
              only one you have of a form, Lucky Pokémon and ones with a legacy move.
            </p>
            <ul class="steps">
              <GroupStep
                key={stepKey(transfer)}
                group={{ ...transfer, title: 'Checked and transferred' }}
                {...context}
              />
            </ul>
          </div>
        </section>
      )}

      {plan.leftAlone.length > 0 && (
        <p class="empty">
          Not listed for transfer:{' '}
          {plan.trades
            ? `${plan.leftAlone.length.toLocaleString(LOCALE)} rare Pokémon that can't go in a Remote Trade.`
            : `${counted(plan.leftAlone.length)} kept as rare or worth trading.`}
        </p>
      )}

      {plan.unknown.length > 0 && (
        <p class="empty">Not checked: {counted(plan.unknown.length)} the site doesn't know yet.</p>
      )}
    </>
  );
}

/**
 * Whether what was put in a box is a suggestion picked from its `<datalist>`. Firefox sends only an `input` event for
 * one, and `change` once the box is left. It sends the same for a corrected spelling, hence the look at the list.
 */
const isPicked = ({ inputType, currentTarget: { list, value } }: TargetedInputEvent<HTMLInputElement>) =>
  inputType === 'insertReplacementText' && [...(list?.options ?? [])].some((option) => option.value === value);

/**
 * A box of the settings, read as the reader leaves it or picks a suggestion, not at each letter. Until then it shows
 * what they have typed, since the panel is drawn again meanwhile as their Pokémon load.
 *
 * One for a number is a text box too, since Chrome changes what is typed in a number box as the mouse wheel turns over
 * it. The up and down arrow keys still change it by one.
 */
function SettingBox({
  saved,
  onLeave,
  ...box
}: ComponentProps<'input'> & { saved: string | number; onLeave: (value: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);

  const leave = (value: string) => {
    setTyped(null);
    onLeave(value);
  };

  return (
    <input
      {...box}
      value={typed ?? saved}
      onInput={(event) => (isPicked(event) ? leave : setTyped)(event.currentTarget.value)}
      onChange={({ currentTarget }) => leave(currentTarget.value)}
      onKeyDown={(event) => {
        if (typeof saved === 'number' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
          event.preventDefault();
          leave(String(Math.max(Number(event.currentTarget.value) + (event.key === 'ArrowUp' ? 1 : -1), 0)));
        }
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

/** The settings, folded away until the reader opens them. */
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
      <p class="help" hidden={!folded}>
        Choose your tags, what to favourite and how many to keep for trade.
      </p>
      <div id="settingsBody" class="folds" hidden={folded}>
        <p class="help">
          Only these tags are added and removed. Clear a tag to turn it off. A Pokémon with any other tag of yours is
          kept, and so are your own favourites.
        </p>
        <datalist id="ownTags">
          {[...new Set([...tagNames, REMOTE_TRADE])].map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
        <div class="rules">
          {(Object.keys(KIND_NAMES) as Kind[]).map((kind) => (
            <table key={kind}>
              <caption>{KIND_NAMES[kind]}</caption>
              <thead>
                <tr>
                  <th scope="col">Pokémon</th>
                  <th scope="col">Tag</th>
                  {kind === 'keep' && <th scope="col">Favourite</th>}
                </tr>
              </thead>
              <tbody>
                {RULE_IDS.filter((rule) => RULES[rule].kind === kind).map((rule) => (
                  <tr key={rule}>
                    <th scope="row">{RULE_NAMES[rule]}</th>
                    <td>
                      <SettingBox
                        type="text"
                        list="ownTags"
                        placeholder="Off"
                        aria-label={`Tag for ${RULE_NAMES[rule]}`}
                        saved={settings.tags[rule]}
                        onLeave={(value) => onChange({ ...settings, tags: { ...settings.tags, [rule]: value.trim() } })}
                      />
                    </td>
                    {kind === 'keep' && (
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
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
          <fieldset>
            <legend>How many of each to keep for trade</legend>
            {(Object.keys(VALUE_NAMES) as (keyof Settings['quantities'])[]).map((value) => (
              <label key={value}>
                {VALUE_NAMES[value]}
                <SettingBox
                  type="text"
                  inputMode="numeric"
                  autocomplete="off"
                  saved={settings.quantities[value]}
                  onLeave={(typed) => {
                    const quantity = Number(typed);

                    if (typed.trim() !== '' && isQuantity(quantity)) {
                      onChange({ ...settings, quantities: { ...settings.quantities, [value]: quantity } });
                    }
                  }}
                />
              </label>
            ))}
          </fieldset>
        </div>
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
    const asked = foldKeepingSymbols(typed);

    // Typed without its sign, Nidoran is both of them.
    const names = held.filter((one) => [foldKeepingSymbols(one), foldName(one)].includes(asked));

    setUnheld(typed === '' || names.length > 0 ? null : typed);

    if (names.length > 0) {
      const added = names.filter((one) => !species.includes(one));

      box.value = '';

      if (added.length > 0) {
        onChange([...species, ...added]);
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

          // Not until the event is over: Firefox sends no more `change` from a box emptied during it and then left.
          onInput={(event) => isPicked(event) && setTimeout(add, 0, event.currentTarget)}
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

/**
 * What the page works out from the export, or null until it is worked out, the page free to answer a press meanwhile.
 * Leaving the page stops it, and coming back goes on from there.
 */
function useWorkings(
  rows: readonly Row[] | null,
  data: GameData | null,
  judge: Judge | null,
  settings: Settings,
): Workings | null {
  const { tagNames } = useInventory();
  const workings = useMemo(() => rows && data && judge && workingsOf(rows, data, judge), [rows, data, judge]);
  const [, setReady] = useState<Workings | null>(null);

  useEffect(() => {
    if (workings === null || workings.ready) {
      return;
    }

    const leaving = new AbortController();

    bySlices(workings.steps({ settings, tags: tagNames, now: Date.now() }), { signal: leaving.signal }).then(
      () => setReady(workings),
      (cause: unknown) => {
        if (!leaving.signal.aborted) {
          console.error(`the Organise plan: ${said(cause)}`);
        }
      },
    );

    return () => leaving.abort();
  }, [workings]);

  return workings?.ready === true ? workings : null;
}

export default function Organise() {
  const { rows, data, judge } = useExport({ editing: false, countries: false });
  const { rows: exported, madeUp } = useInventory();
  const [settings, setSettings] = useState(loadSettings);
  const [species, setSpecies] = useState<readonly string[]>(loadSpecies);
  const [ownDone, setOwnDone] = useState(loadDone);
  const [demoDone, setDemoDone] = useState(loadDemoDone);

  useLayoutEffect(() => writeTitle('organise'), []);

  useEffect(
    () =>
      onSavedElsewhere([SETTINGS_KEY, SPECIES_KEY, DONE_KEY], () => {
        setSettings(loadSettings());
        setSpecies(loadSpecies());
        setOwnDone(loadDone());
      }),
    [],
  );

  const workings = useWorkings(rows, data, judge, settings);

  // What was ticked off of another export's plan says nothing of this one's. By the Pokémon as they were exported, as
  // `rows` has another CP for one once its Mega Evolution ends.
  const print = useMemo(() => exportPrint(exported ?? []), [exported]);
  const done = madeUp ? demoDone : ownDone;
  const ticked = done?.export === print ? done.ticked : {};

  const tick = (now: Done['ticked']) => {
    const next = { export: print, ticked: now };

    if (madeUp) {
      setDemoDone(next);
      storeDemoDone(next);
    } else {
      setOwnDone(next);
      storeDone(next);
    }
  };

  const reading = (
    <NoRows held={rows !== null} to="see what to tag, favourite and trade" button="copy" focus=".organise" />
  );

  // The page stays as tall as it was while another export is worked out, or it would lose the reader's place.
  const mainRef = useRef<HTMLElement>(null);
  const tall = rows !== null && workings === null && mainRef.current?.offsetHeight;

  return (
    <>
      <header class="page">
        <h1 class="sr">Organise</h1>
        <p class="sub">
          Put your Pokémon storage in order. This page checks your Pokémon against a set of rules, then lists which to
          tag, favourite or nickname and which you could trade or transfer. It changes nothing in the game for you.
        </p>
      </header>
      <main ref={mainRef} class="organise" tabIndex={-1} style={{ minHeight: tall ? `${tall}px` : '' }}>
        {rows === null || data === null || judge === null ? (
          reading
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
            {workings === null ? (
              reading
            ) : (
              <Changes
                key={`${print} ${JSON.stringify(settings)}`}
                rows={rows}
                data={data}
                judge={judge}
                workings={workings}
                settings={settings}
                species={species}
                ticked={ticked}
                onTicked={tick}
              />
            )}
          </>
        )}
      </main>
    </>
  );
}
