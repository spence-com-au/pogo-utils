/**
 * The Pokédex page: a tile per species, narrowed by the search behind the button at its foot, and a dialog for the one
 * picked.
 *
 * Every tile is rendered and the filtered-out ones hidden, rather than the grid being rebuilt from what survives: 1025
 * of them is enough that rebuilding on every keystroke would drop their sprites and the reader's scroll position.
 * Keying each by its dex number is what holds the reconciler to that.
 *
 * What is chosen lives in the fragment, as on the search page, so a filtered view or an open species is a link. An open
 * species is a history entry of its own as well, so that Back closes it.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { CATEGORIES, ENTRIES, HUNTS, numbered, tileNumber, type Entry, type HuntId } from '../pokedex/entries.js';
import { spriteOf, typeIcon, type Icons } from '../pokedex/icons.js';
import { ALL_MARK_KEYS, loadExportMarks, loadMarks, missingOf, toggleMark, type Marks } from '../pokedex/marks.js';
import { colourOf, inkOn, type Types } from '../pokedex/types.js';
import {
  AVAILABILITY_LABELS,
  availabilityOf,
  completed,
  counted,
  emptyState,
  FLAGS,
  fromFragment,
  HUNT_FLAGS,
  matches,
  MODES,
  narrowing,
  registered,
  toFragment,
  type State,
} from '../pokedex/state.js';
import { FiltersSheet } from '../pokedex/filters-sheet.js';
import { describe, searchOf } from '../pgsharp/own-filters.js';
import { ownedForms, ownedSpecies, type OwnedForms } from '../pokedex/owned.js';
import { useTable } from '../pokedex/tables.js';
import { useRoomForTags } from '../pokedex/tags.js';
import { isComposingKey, isModified, showIn, stepByArrow } from '../dom.js';
import { isFocusLost, pressOnce, showTabbedTo, usePinned } from '../focus.js';
import { POKEMON_ICONS, POKEMON_TYPES } from '../generated.js';
import { GENERATIONS, regionOf, regionsOf } from '../pokemon/generations.js';
import { toHash, writeQuery, writeTitle } from '../router.js';
import { useInventory } from '../inventory-store.js';
import { LOCALE } from '../locale.js';
import { openPhonePanel } from '../phone.js';
import { usePicture } from '../picture.js';
import { closeOnBackdrop, isRepeated } from '../popover.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import { Sprite } from '../sprite.js';
import { UNSAVED } from '../stored-list.js';
import { dexFragment, nameFragment } from '../search/query.js';
import { writeable } from '../search/species.js';
import { PGSTATS } from '../tools/inventory/pgstats.mts';
import { UnreadExport } from './unread-export.js';

const CATEGORY_LABELS = new Map(CATEGORIES.map(({ id, label }) => [id, label]));

/** The whole dex, as the header names it and the region list draws it: under Pikachu, Eevee and Mew, as in the game. */
const ALL_REGIONS = { name: 'All regions', starters: [25, 133, 151] } as const;

/** The hunts nothing is missing in, as one choice: `No shiny or XXL is missing`. */
const EITHER = new Intl.ListFormat('en-AU', { type: 'disjunction' });

/** What the page says where a press changed no mark, by what `toggleMark` answered. */
const REFUSALS = {
  'from-export': `This one came from ${PGSTATS}, so it stays marked.`,
  'unsaved': UNSAVED,
} as const;

/**
 * A type as the game's entry screen draws one: its round icon in a pill of its own colour, with its name beside it. An
 * icon that does not arrive is hidden rather than left as the browser's broken-image glyph.
 */
function TypeBadge({ type }: { type: string }) {
  const src = typeIcon(type);
  const { missing, asked, onError } = usePicture(src);

  return (
    <span class="type" style={{ '--type': colourOf(type), '--type-ink': inkOn(type) }}>
      <img key={asked} hidden={missing} src={src} alt="" width={20} height={20} decoding="async" onError={onError} />
      {type}
    </span>
  );
}

/** A mark whose glyph is for the eye and whose words are for a screen reader. */
function Mark({ kind, glyph, words }: { kind: string; glyph: string; words: string }) {
  return (
    <span class={`mark ${kind}`} title={words}>
      <span aria-hidden="true">{glyph}</span>
      <span class="sr">{words}</span>
    </span>
  );
}

/** A yes or a no, a tick or a dash to the eye and said as words to a screen reader. */
const YesNo = ({ value, yes, no }: { value: boolean; yes: string; no: string }) =>
  value ? <Mark kind="yes" glyph="✓" words={yes} /> : <Mark kind="no" glyph="—" words={no} />;

/**
 * The forms table, which only a species that has forms gets. The `Yours` column is drawn only once a read off the
 * phone has landed — `owned` is null until then — so a reader who has not connected one sees the table the page has
 * always shown rather than a column of dashes reading as "you own none of these". A form an owned one could not be told
 * apart from is a `?` for the same reason. The column is beside the names, so it is in view on a phone, where the table
 * scrolls sideways.
 */
function Variants({ entry, owned }: { entry: Entry; owned: OwnedForms | null }) {
  return (
    <section class="variants">
      <h3>Forms and variants ({entry.variants.length})</h3>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              {['Form', ...(owned ? ['Yours'] : []), 'In GO', 'Shiny', 'Wild'].map((title) => (
                <th key={title} scope="col">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entry.variants.map(({ name, pokemon }) => (
              <tr key={name} class={pokemon.released ? undefined : 'unreleased'}>
                <th scope="row">{name}</th>
                {owned && (
                  <td>
                    {owned.get(name) === 'unsure' ? (
                      <Mark kind="unsure" glyph="?" words="may be yours" />
                    ) : (
                      <YesNo value={owned.get(name) === 'yours'} yes="in your collection" no="not yours" />
                    )}
                  </td>
                )}
                <td>
                  <YesNo value={pokemon.released} yes="released" no="not released" />
                </td>
                <td>
                  <YesNo value={pokemon.released && pokemon.shinyEligible} yes="shiny available" no="no shiny" />
                </td>
                <td>
                  <YesNo value={pokemon.released && pokemon.spawns} yes="spawns in the wild" no="does not spawn" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * The switches that mark what the reader has of a species, a hunt each, but for the shiny of a species with several
 * forms to find: those have a row of their own, a switch a form. Nothing for a species not in the game.
 *
 * PGSharp's nearby feed shows wild spawns alone, so what is missing and never spawns is said to be out of its reach
 * once, naming the hunts where it can still alert on another.
 */
function Registered({
  entry,
  marks,
  exportMarks,
  onMark,
}: {
  entry: Entry;
  marks: Marks;
  exportMarks: Marks;
  onMark: (hunt: HuntId, key: string) => void;
}) {
  if (!entry.released) {
    return null;
  }

  const forms = entry.slots.shiny.length > 1 ? entry.slots.shiny : [];
  const single = HUNTS.flatMap(({ id, label }) =>
    entry.slots[id].length === 1 ? entry.slots[id].map(({ key }) => ({ id, label, key })) : [],
  );

  const missing = HUNTS.filter(({ id }) => missingOf(entry, id, marks).length > 0);
  const silent = missing.filter(({ id }) => !missingOf(entry, id, marks).some(({ spawns }) => spawns));

  /**
   * A row's switches, under how many of them are on: with none on, their words alone read as a list of what is
   * registered. The line is there either way, so that a press moves no switch from under the next one.
   */
  const switches = (labelId: string, slots: readonly { id: HuntId; key: string; label: string; rowKey: string }[]) => {
    const on = slots.filter(({ id, key }) => marks[id].has(key)).length;

    return (
      <>
        <p class="so-far">{on === 0 ? 'None yet' : `${on} of ${slots.length}`}</p>
        <div class="chips" role="group" aria-labelledby={labelId} onKeyDown={pressOnce}>
          {slots.map(({ id, key, label, rowKey }) => (
            <button
              key={rowKey}
              type="button"
              class="chip"
              aria-pressed={marks[id].has(key)}
              aria-disabled={exportMarks[id].has(key)}
              onClick={() => onMark(id, key)}
            >
              {label}
            </button>
          ))}
        </div>
      </>
    );
  };

  return (
    <>
      <div>
        <dt id="registeredLabel">Registered</dt>
        <dd>
          {/* Keyed by hunt, so stepping to the next species keeps the focus on the switch that was pressed. */}
          {switches(
            'registeredLabel',
            single.map((slot) => ({ ...slot, rowKey: slot.id })),
          )}
          {silent.length > 0 && (
            <p class="note">
              {silent.length === missing.length
                ? 'PGSharp’s nearby feed cannot alert you to this one.'
                : `PGSharp’s nearby feed cannot alert you for ${silent.map(({ label }) => label).join(', ')}.`}
            </p>
          )}
        </dd>
      </div>

      {forms.length > 0 && (
        <div>
          <dt id="shiniesLabel">Shiny forms</dt>
          <dd>
            {switches(
              'shiniesLabel',
              forms.map(({ key, name }) => ({ id: 'shiny', key, label: name, rowKey: key })),
            )}
          </dd>
        </div>
      )}
    </>
  );
}

/**
 * What the dialog shows for one species, laid out as the game's entry screen is: the picture on a band of the species'
 * own colour with the arrows either side of it, the number and name under it, its types, then the facts and forms. The
 * name is live, so a screen reader is told which species a step came to.
 */
function Detail({
  entry,
  icons,
  types,
  owned,
  marks,
  exportMarks,
  onMark,
  refusal,
  shinyFirst,
  step,
  first,
  last,
}: {
  entry: Entry;
  icons: Icons;
  types: readonly string[];
  owned: OwnedForms | null;
  marks: Marks;
  exportMarks: Marks;
  onMark: (hunt: HuntId, key: string) => void;
  refusal: string;
  shinyFirst: boolean;
  step: (by: number) => void;
  first: boolean;
  last: boolean;
}) {
  /**
   * The shiny is offered only where the game has one, and this flag is what says so rather than a missing file:
   * PokeAPI draws a shiny for every species, so each species falling back to it would offer one. The game's own
   * assets are stricter and agree — Hoopa, Volcanion, Cosmog, Kubfu, Urshifu and Zarude have no shiny render, and
   * `availability.json` lists each of them as shinyless, as it does many more.
   *
   * Opened on the shiny in the shiny dex, as the game's own shiny tab opens an entry, and on the ordinary picture
   * otherwise. A toggle is held with the species it was made for, so stepping to the next one starts it afresh. Not
   * by keying this component by dex number, which would remount the step buttons inside it and drop the focus off the
   * one just pressed — and with it the dialog's arrow keys, until the reader tabbed back in.
   */
  const [toggled, setToggled] = useState<{ dex: number; shiny: boolean } | null>(null);

  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  /**
   * A step can still take away the control that had the focus: the arrow just pressed, disabled at either end of the
   * list; the button for the shiny picture, which a species with no shiny does not draw; a switch that marks a form the
   * next species does not have; or a search link, which a species not yet in the game does not draw. The focus then
   * falls out of the dialog, and the arrow keys with it, so it is handed to an arrow — the previous one at the end of
   * the list and the next one anywhere else, which is where a reader stepping through goes. With one species left both
   * arrows are disabled, and the dialog's close button takes it instead.
   */
  useEffect(() => {
    const dialog = prevRef.current?.closest('dialog');

    if (!isFocusLost() || !dialog?.open) {
      return;
    }

    if (first && last) {
      dialog.querySelector<HTMLButtonElement>('.close')?.focus();
    } else {
      (last ? prevRef : nextRef).current?.focus();
    }
  }, [entry.dex, first, last]);
  const shiny = entry.shiny && (toggled?.dex === entry.dex ? toggled.shiny : shinyFirst);
  const picture = spriteOf(entry.dex, shiny, icons);

  return (
    <>
      {/*
       * The band is the first type's colour fading into the second's, as the game blends a dual type; a species whose
       * types have not arrived is drawn in the page's own colour — blue, or gold in the shiny dex — until they do.
       */}
      <div class="hero" style={{ '--type': colourOf(types[0]), '--type2': colourOf(types[1] ?? types[0]) }}>
        <button
          ref={prevRef}
          type="button"
          class="step prev"
          aria-label="Previous species"
          disabled={first}
          onClick={() => step(-1)}
        >
          ‹
        </button>
        <figure class="picture">
          {/* Keyed by the picture, since an `<img>` given a new one goes on drawing the last until it has loaded. */}
          <Sprite key={picture} src={picture} size={240} eager />
        </figure>
        <button
          ref={nextRef}
          type="button"
          class="step next"
          aria-label="Next species"
          disabled={last}
          onClick={() => step(1)}
        >
          ›
        </button>
        {entry.shiny && (
          <button
            type="button"
            class="shiny"
            aria-pressed={shiny}
            aria-label="Show the shiny picture"
            title="Show the shiny picture"
            onClick={() => setToggled({ dex: entry.dex, shiny: !shiny })}
          >
            ✨
          </button>
        )}
      </div>

      <div class="title">
        <span class="num">{numbered(entry.dex)}</span>
        <h2 id="detailName" aria-live="polite">
          {entry.name}
        </h2>
        {types.length > 0 && (
          <p class="types">
            {types.map((type) => (
              <TypeBadge key={type} type={type} />
            ))}
          </p>
        )}
      </div>

      <div class="info">
        <dl class="facts">
          <div>
            <dt>Region</dt>
            <dd>
              {entry.generation === null ? '?' : `${regionOf(entry.dex) ?? '?'} — generation ${entry.generation}`}
            </dd>
          </div>

          <div>
            <dt>In Pokémon GO</dt>
            <dd>{entry.released ? 'Yes' : 'Not yet'}</dd>
          </div>

          <div>
            <dt>Shiny</dt>
            <dd>{entry.shiny ? 'Available' : entry.released ? 'Not yet' : '—'}</dd>
          </div>

          <div>
            <dt>In the wild</dt>
            <dd>{entry.spawns ? 'Spawns' : entry.released ? 'No' : '—'}</dd>
          </div>

          {entry.categories.length > 0 && (
            <div>
              <dt>Category</dt>
              <dd>{entry.categories.map((id) => CATEGORY_LABELS.get(id)).join(', ')}</dd>
            </div>
          )}

          <Registered entry={entry} marks={marks} exportMarks={exportMarks} onMark={onMark} />
        </dl>

        <p class="refusal" role="status">
          {refusal}
        </p>

        {/*
         * A species not in the game cannot be in the storage a search string is typed into, so it gets no search. A
         * name holding a game operator has no spelling the game reads as one term either — Type: Null's colon is an
         * OR, so its family's link would ask for `+type` or ` null` — so `writeable` filters those too, the same check
         * the search page's own suggestion list reads. The links are keyed by their words rather than what they ask
         * for, which changes with every species: a link rebuilt on each step would take the focus with it.
         */}
        {entry.released && writeable(entry.name) && (
          <p class="links">
            {[
              { text: 'Search for it', search: dexFragment(entry.dex) },
              { text: 'Search its family', search: nameFragment(`+${entry.name.toLowerCase()}`) },
            ].map(({ text, search }) => (
              <a key={text} class="ghost" href={toHash('search', search)}>
                {text}
              </a>
            ))}
          </p>
        )}
      </div>

      {entry.variants.length > 0 && <Variants entry={entry} owned={owned} />}
    </>
  );
}

export default function PokedexPage({ query: fragment }: { query: string }) {
  const [state, setState] = useState<State>(() => fromFragment(fragment));

  const icons: Icons = useTable<Icons>(POKEMON_ICONS, 'some species will show no picture');
  const types: Types = useTable<Types>(
    POKEMON_TYPES,
    'entries will show no types, and a search for one will not find them',
  );

  const barRef = useRef<HTMLElement>(null);
  const modesRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLDialogElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const queryRef = useRef<HTMLInputElement>(null);
  const regionsRef = useRef<HTMLDialogElement>(null);

  /** The page as the search sheet opened over it, for telling whether the sheet changed which species are shown. */
  const searchedFrom = useRef('');

  /** Each tile by the species it stands for, so a closing dialog can hand the focus back to the right one. */
  const tiles = useRef(new Map<number, HTMLElement>());

  /** The species the dialog last showed, which Back has taken out of the state by the time the dialog closes. */
  const lastOpen = useRef<number | null>(null);

  /** What the reader's PGSharp export says they own, for ticking the grid and forms. */
  const { rows, madeUp, status, restoring, unread } = useInventory();

  /** What is marked as registered, and why the press the reader has yet to move on from changed nothing, if it did. */
  const [marks, setMarks] = useState(loadMarks);
  const [exportMarks, setExportMarks] = useState(loadExportMarks);
  const [refusal, setRefusal] = useState('');

  /** Whether pressing a tile marks it, which only a hunt's grid can do: the plain dex is every species in the game. */
  const [markingOn, setMarkingOn] = useState(false);
  const marking = markingOn && state.mode !== 'pokemon';

  /** Whether the tiles say how many shiny forms are marked, for a reader marking them or looking for what is left. */
  const countingForms = (marking && state.mode === 'shiny') || state.flags.has('hunt-shiny');

  /**
   * The marks as they were before the first the reader made while marking, or null until there is one and again once
   * they press Done or change what the grid shows. A species shown under these stays on the grid, so a tile marked in a
   * grid of the missing keeps its place: the next press is on the tile it was meant for, and another takes the mark
   * off.
   */
  const [marksBefore, setMarksBefore] = useState<Marks | null>(null);

  /** The species marked last from its tile since marking was turned on. */
  const lastMarked = useRef<number | null>(null);

  usePinned(barRef, '.dexroot');

  useEffect(
    () =>
      onSavedElsewhere(ALL_MARK_KEYS, () => {
        setMarks(loadMarks());
        setExportMarks(loadExportMarks());
      }),
    [],
  );

  /**
   * The entries the filters leave, in dex order — what the grid shows and what the dialog's arrows step through.
   *
   * Derived on every render rather than kept, so the dialog's arrows are always decided against the current list: a
   * link that changes the query and the open species together would otherwise place the entry in the list it is
   * replacing.
   */
  const visible = ENTRIES.filter(
    (entry) =>
      matches(entry, state, marks, types) || (marksBefore !== null && matches(entry, state, marksBefore, types)),
  );
  const shown = new Set(visible.map((entry) => entry.dex));

  /**
   * The dex numbers the reader owns one of that fits the mode, and how many of the filtered grid are among them — null
   * until a read lands.
   */
  const ownedDex = rows !== null ? ownedSpecies(rows, state.mode) : new Set<number>();
  const mineHeld = rows !== null ? visible.filter((entry) => ownedDex.has(entry.dex)).length : null;

  const open = state.open === null ? null : (ENTRIES.find((entry) => entry.dex === state.open) ?? null);

  /**
   * The species either side of the open one among those the filters leave. By number rather than by its own place among
   * them, which it can lose while it is open: marking its XXL takes it out of a grid showing what is missing one,
   * unless the reader is marking.
   */
  const previous = open === null ? undefined : visible.findLast((entry) => entry.dex < open.dex);
  const next = open === null ? undefined : visible.find((entry) => entry.dex > open.dex);

  /** The forms of the open species the reader owns, for its forms table — null until a read lands, as its column is. */
  const openOwned = open !== null && rows !== null ? ownedForms(rows, open) : null;

  const mine = toFragment(state);

  /** The address a species has once it is opened under the mode and the search. */
  const addressOf = ({ dex }: Entry) => toHash('pokedex', toFragment({ ...state, open: dex, pgsharp: false }));

  // A link pasted into the address bar of a page already open changes the fragment without reloading; the shell hands
  // the new query down, and reading it here is what stops the controls describing the previous visit.
  useLayoutEffect(() => {
    setState(fromFragment(fragment));
  }, [fragment]);

  // Keyed on the fragment for the reason the search page's is: on the render a link arrives on, the state is still the
  // previous visit's, and writing it back would overwrite the link the reader had just pasted.
  useLayoutEffect(() => {
    writeQuery('pokedex', mine, (query) => fromFragment(query).open !== null);
  }, [mine]);

  useLayoutEffect(() => writeTitle('pokedex', open?.name ?? describe(state)));

  useLayoutEffect(() => setMarksBefore(null), [searchOf(state), marking]);

  // It is about the one press, so it goes with the species, tab or grid the reader leaves.
  useLayoutEffect(() => setRefusal(''), [mine, marking]);

  // A count at the top of the page and a link change the mode too, and the strip can have its tab out of sight.
  useEffect(() => showIn(modesRef.current, '[aria-pressed="true"]'), [state.mode]);

  useLayoutEffect(() => {
    if (open !== null) {
      lastOpen.current = open.dex;
    }
  }, [open]);

  /**
   * The dialog is opened and closed from the state rather than alongside it, so a link naming a species opens it on
   * arrival and a `close` the reader asked for is just the state going back to none.
   */
  useEffect(() => {
    const dialog = dialogRef.current;

    if (dialog === null) {
      return;
    }

    if (open !== null && !dialog.open) {
      dialog.showModal();

      // A dialog shut and opened again is still scrolled to where the last one was left.
      dialog.scrollTop = 0;
    } else if (open === null && dialog.open) {
      dialog.close();
    }
  }, [open]);

  /** Step to the neighbouring species among those the filters leave, so the arrows walk the list the reader sees. */
  function step(by: number) {
    const target = by < 0 ? previous : next;

    if (target) {
      setState((was) => ({ ...was, open: target.dex }));
      tiles.current.get(target.dex)?.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Mark a slot as registered, or take the mark off, or say why neither was done. */
  function mark(hunt: HuntId, key: string) {
    const written = toggleMark(hunt, key);

    if (typeof written === 'string') {
      setRefusal(REFUSALS[written]);
      return;
    }

    setRefusal('');
    setMarks(written);

    if (marking) {
      setMarksBefore(marksBefore ?? marks);
    }
  }

  /** Clear the search and the filters, keeping the region and the mode, which are where the reader is. */
  function clearFilters() {
    setState((was) => ({ ...emptyState(), mode: was.mode, generation: was.generation }));
  }

  function toggleFlag(id: string) {
    setState((was) => {
      const flags = new Set(was.flags);

      if (!flags.delete(id)) {
        flags.add(id);
      }

      return { ...was, flags };
    });
  }

  /**
   * What the search, the availability control and the toggles narrow the grid to, in words. The region and the mode are
   * not among them: they are where the reader is rather than what they asked to hide, and clearing a search leaves both
   * alone.
   */
  const narrowedTo = narrowing({ ...state, generation: null }).join(' · ');
  const searching = narrowedTo !== '';

  // A search brings the clear button in among the others.
  useRoomForTags(actionsRef, searching);

  const generation = GENERATIONS.find(({ number }) => number === state.generation);
  const region = generation === undefined ? ALL_REGIONS.name : regionsOf(generation);
  const held = visible.filter((entry) => registered(entry, state.mode, marks)).length;
  const total = visible.filter((entry) => counted(entry, state.mode)).length;

  /** The species the search picks from: those of the region chosen, or every one. */
  const searched =
    generation === undefined ? ENTRIES : ENTRIES.filter((entry) => entry.generation === state.generation);

  /** Whether the region is all that leaves the search with nothing, which is when looking outside it is offered. */
  const elsewhere =
    generation !== undefined &&
    visible.length === 0 &&
    ENTRIES.some((entry) => matches(entry, { ...state, generation: null }, marks, types));

  /** What an empty grid says: that nothing is missing, where that is why it is empty, or else what was looked for. */
  const nothing = () => {
    const where = generation === undefined ? '' : ` in ${region}`;
    const done = completed(state, marks, types);

    if (done === null) {
      return `No species${where} match ${narrowedTo}.`;
    }

    const among = narrowing({ ...done.rest, generation: null }).join(' · ');

    return `No ${EITHER.format(done.hunts.map(({ word }) => word))} is missing${where}${among && ` for ${among}`}.`;
  };

  /** The button that offers it, which goes once pressed, so the focus moves on to `to`. */
  const searchAllRegions = (to: { current: HTMLElement | null }) =>
    elsewhere && (
      <button
        type="button"
        class="ghost elsewhere"
        onClick={() => {
          setState((was) => ({ ...was, generation: null }));
          to.current?.focus();
        }}
      >
        Search all regions
      </button>
    );

  return (
    <div class="dexroot" data-mode={state.mode}>
      {/*
       * The card the game heads a region's grid with: the region's name, how many of it are registered in this mode
       * against how many the mode counts, and beneath that the counts for every mode but the plain one. Pressing a
       * count switches to its mode, and pressing the one already on goes back to the plain dex — a count is a toggle,
       * where a tab along the foot only ever selects.
       *
       * The counts are over what the filters leave, which is also how the page says a filter did anything, so the card
       * carries the live region rather than a second line of text saying the same number again. The filters are named
       * under the region, since they stay on while the reader is on another page.
       */}
      <header class="page dexhead">
        <div class="top">
          {/* Named as the page for a screen reader moving by heading, where the eye has the tab bar to say so. */}
          <h1>
            <span class="sr">Pokédex: </span>
            {region}
          </h1>
          <p class="count" aria-live="polite">
            <span class="sr">{MODES.find(({ id }) => id === state.mode)?.label} registered: </span>
            {held.toLocaleString(LOCALE)} / {total.toLocaleString(LOCALE)}
          </p>
        </div>
        {searching && (
          <p class="narrowed">
            <span class="sr">Filtered by: </span>
            {narrowedTo}
          </p>
        )}
        <ul class="stats" aria-label="Registered in each mode">
          {MODES.filter(({ id }) => id !== 'pokemon').map(({ id, label }) => (
            <li key={id}>
              <button
                type="button"
                aria-pressed={state.mode === id}
                onClick={() => setState((was) => ({ ...was, mode: was.mode === id ? 'pokemon' : id }))}
              >
                <span class="figure">
                  {visible.filter((entry) => registered(entry, id, marks)).length.toLocaleString(LOCALE)}
                </span>
                <span class="label">
                  {id === 'perfect' && <span aria-hidden="true">★ </span>}
                  {label}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </header>

      {/*
       * The bar that floats over the foot of the game's Pokédex: the mode tabs, and under them the round buttons, the
       * game's search and regions among them. The clear button, the ✕, clears the search and filters — the name, the
       * availability control and the toggles, but not the region or the mode; with none of them set it is left out
       * rather than drawn doing nothing. The buttons with a tag under them stand apart, so on a phone no tag meets the
       * next, and `makeRoom` sees to it with larger text.
       *
       * Ahead of the grid here, though it is drawn over the foot of it, so that Tab gets to it without going through
       * every tile.
       */}
      <nav ref={barRef} class="dexbar" aria-label="Pokédex">
        {state.mode !== 'pokemon' && (
          <div class="marking" onKeyDown={pressOnce}>
            <p role="status">
              {refusal ||
                (marking &&
                  `Press each one you have.${state.mode === 'shiny' ? ' One with several forms opens instead.' : ''}`)}
            </p>
            <button
              type="button"
              class={marking ? 'ghost done' : 'ghost'}
              onClick={(event) => {
                // The second press of a double one would turn marking back to what it was.
                if (!isRepeated(event)) {
                  lastMarked.current = null;
                  setMarkingOn(!marking);
                }
              }}
            >
              {marking ? 'Done' : 'Mark what you have'}
            </button>
          </div>
        )}
        <div ref={modesRef} class="modes" role="group" aria-label="Mode" onKeyUp={showTabbedTo}>
          {MODES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              class="mode"
              aria-pressed={state.mode === id}
              onClick={() => setState((was) => ({ ...was, mode: id }))}
            >
              {label}
            </button>
          ))}
        </div>
        <div ref={actionsRef} class="actions">
          <button
            type="button"
            class="round"
            aria-label="PGSharp filters"
            onClick={() => setState((was) => ({ ...was, pgsharp: true }))}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 5h16l-6 7v7l-4-3v-4z" stroke-linejoin="round" />
            </svg>
            <span class="tag">PGSharp</span>
          </button>
          <button
            ref={searchButtonRef}
            type="button"
            class="round search"
            aria-label={searching ? 'Search and filter (filters on)' : 'Search and filter'}
            onKeyDown={pressOnce}
            onClick={() => {
              searchedFrom.current = mine;
              searchRef.current?.showModal();
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10" cy="10" r="6.5" />
              <path d="M15 15l5.5 5.5" />
            </svg>
            {searching && <span class="dot" />}
          </button>
          {/*
           * Read in the phone panel, which this opens. The tag counts what the grid shows of it once it is read, and
           * says when a read is under way, as until then no tile has a tick.
           */}
          <button type="button" class="round mine" onClick={(event) => openPhonePanel(event.currentTarget)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            <span class="tag">
              {mineHeld !== null ? (
                `${madeUp ? 'Demo' : 'Yours'} ${mineHeld.toLocaleString(LOCALE)}`
              ) : restoring || status.state === 'reading' ? (
                <>
                  <span class="sr">Yours: </span>Reading…
                </>
              ) : (
                'Yours'
              )}
            </span>
          </button>
          {searching && (
            <button
              type="button"
              class="round clear"
              aria-label="Clear search and filters"
              onClick={() => {
                clearFilters();

                // The button is gone once there is nothing to clear, and the focus with it; the search is where a
                // reader who has just cleared a search goes next.
                searchButtonRef.current?.focus();
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M7 7l10 10M17 7L7 17" />
              </svg>
            </button>
          )}
          <button type="button" class="round regions" onClick={() => regionsRef.current?.showModal()}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="6" y="3" width="12" height="6" rx="3" />
              <rect x="3" y="10" width="18" height="4" rx="2" />
              <rect x="6" y="15" width="12" height="6" rx="3" />
            </svg>
            <span class="tag">Regions</span>
          </button>
        </div>
      </nav>

      <main class="dex">
        {/* What the sheet draws an empty tile's picture through: one flat colour, wherever the picture has any. */}
        <svg class="defs" width="0" height="0" aria-hidden="true">
          <filter id="silhouette">
            <feFlood />
            <feComposite in2="SourceAlpha" operator="in" />
          </filter>
        </svg>

        {rows === null && unread !== null && (
          <div class="unread">
            <UnreadExport button="ghost" focus=".dexbar .mine" />
          </div>
        )}

        <ul class="grid" onKeyDown={pressOnce}>
          {ENTRIES.map((entry) => {
            const filled = registered(entry, state.mode, marks);
            const owned = ownedDex.has(entry.dex);
            const slots = state.mode === 'pokemon' ? [] : entry.slots[state.mode];

            // The one slot a press marks. With several, the shiny forms of one species, the entry opens on their
            // switches instead: marking any one of them here would be a guess.
            const [only] = marking && slots.length === 1 ? slots : [];
            const missing = filled || only ? '' : ', not registered';
            const yours = owned ? ', in your collection' : '';

            // One form marked is enough to fill the tile, so a species with several says how many are.
            const { shiny } = entry.slots;
            const got = shiny.length - missingOf(entry, 'shiny', marks).length;
            const tally = countingForms && shiny.length > 1 ? `, ${got} of ${shiny.length} shiny forms registered` : '';

            // The plain picture where no shiny is out, since some species have no other and the shape is the same.
            const picture = spriteOf(entry.dex, state.mode === 'shiny' && slots.length > 0, icons);

            // A link, so that the browser can open it in a new tab, but for while a press marks.
            const Tile = marking ? 'button' : 'a';

            // An empty tile's name for a mouse. On the item, since a title on the tile itself would be read out after
            // its label, which has the name already.
            const title = filled ? undefined : entry.name;

            return (
              <li key={entry.dex} hidden={!shown.has(entry.dex)} title={title}>
                <Tile
                  type={marking ? 'button' : undefined}
                  href={marking ? undefined : addressOf(entry)}
                  class={filled ? 'tile' : 'tile empty'}
                  aria-label={`${tileNumber(entry.dex)} ${entry.name}${missing}${tally}${yours}`}
                  aria-pressed={only && filled}
                  aria-disabled={only && state.mode !== 'pokemon' && exportMarks[state.mode].has(only.key)}
                  disabled={marking && slots.length === 0}
                  ref={(node: HTMLElement | null) => {
                    if (node === null) {
                      tiles.current.delete(entry.dex);
                    } else {
                      tiles.current.set(entry.dex, node);
                    }
                  }}
                  onClick={(event) => {
                    if (!marking && isModified(event)) {
                      return;
                    }

                    // Opened by the page rather than by the link, for Back to close it.
                    event.preventDefault();

                    // The second press of a double tap would take the mark straight off again or, with none made yet,
                    // is on whatever tile was behind the button that turned marking on. On another tile than the one
                    // marked last it counts, since a phone counts quick taps on two neighbours as a double one too.
                    if (marking && isRepeated(event) && (lastMarked.current ?? entry.dex) === entry.dex) {
                      return;
                    }

                    if (!only || state.mode === 'pokemon') {
                      setState((was) => ({ ...was, open: entry.dex }));
                    } else {
                      lastMarked.current = entry.dex;
                      mark(state.mode, only.key);
                    }
                  }}
                >
                  {/*
                   * The game draws a tile as the picture and the number, and an empty one as the picture's silhouette
                   * and the number, which the sheet makes of the same picture. One never seen is the number alone
                   * there, but the page does not know what the reader has seen. The label leads with that number, so a
                   * voice command can name the tile by what it shows, and adds the species and whether the slot is
                   * filled, which the picture says to the eye.
                   */}
                  <Sprite src={picture} size={112} />
                  {owned && (
                    <span class="caught" aria-hidden="true">
                      ✓
                    </span>
                  )}
                  {tally !== '' && (
                    <span class="forms" aria-hidden="true">
                      {got}/{shiny.length}
                    </span>
                  )}
                  <span class="num">{tileNumber(entry.dex)}</span>
                </Tile>
              </li>
            );
          })}
        </ul>

        <p class="nomatch" hidden={visible.length > 0}>
          {visible.length === 0 && nothing()} {searchAllRegions(searchButtonRef)}
        </p>
      </main>

      {/*
       * The search, as a sheet over the grid rather than a bar pinned above it: the game keeps its grid clear and puts
       * searching behind the glass. The grid behind narrows as the reader types, so closing it is the only "apply".
       */}
      <dialog
        ref={searchRef}
        class="sheet"
        aria-label="Search and filter"
        {...closeOnBackdrop}
        onClose={() => {
          if (mine !== searchedFrom.current) {
            window.scrollTo({ top: 0 });
          }
        }}
      >
        <section class="controls">
          <div class="row">
            <input
              ref={queryRef}
              type="search"
              placeholder="Name, type or number"
              autocomplete="off"
              spellcheck={false}
              aria-label="Name, type or dex number"
              value={state.q}
              onInput={(event) => setState((was) => ({ ...was, q: event.currentTarget.value }))}

              // Escape would empty the box and leave the sheet open, as a browser does with a search box. Either key
              // may be the one that ends a word being composed.
              onKeyDown={(event) => {
                if ((event.key === 'Enter' || event.key === 'Escape') && !isComposingKey(event)) {
                  event.preventDefault();
                  searchRef.current?.close();
                }
              }}
            />
            <select
              aria-label="In Pokémon GO"
              value={state.availability}
              onChange={(event) =>
                setState((was) => ({ ...was, availability: availabilityOf(event.currentTarget.value) }))
              }
            >
              <option value="">Released or not</option>
              <option value="in">{AVAILABILITY_LABELS.in}</option>
              <option value="out">{AVAILABILITY_LABELS.out}</option>
            </select>
          </div>

          {/*
           * Toggles rather than a three-state chip like the search page's: every one of these narrows the list, and a
           * species "not Legendary" is what the list already shows once the toggle is off.
           */}
          {[
            { key: 'flags', label: 'Only show', toggles: FLAGS },
            { key: 'hunts', label: 'Not marked as registered', toggles: HUNT_FLAGS },
          ].map(({ key, label, toggles }) => (
            <div key={key} role="group" aria-labelledby={`${key}Label`}>
              <h2 id={`${key}Label`}>{label}</h2>
              <div class="chips">
                {toggles.map((flag) => (
                  <button
                    key={flag.id}
                    type="button"
                    class="chip"
                    aria-pressed={state.flags.has(flag.id)}
                    onClick={() => toggleFlag(flag.id)}
                  >
                    {flag.label}
                  </button>
                ))}
              </div>
            </div>
          ))}

          {searchAllRegions(queryRef)}

          <div class="meta">
            {/* The page's own count is live too, but behind this dialog, where a screen reader hears nothing of it. */}
            <span class="matched" aria-live="polite" aria-atomic="true">
              {visible.length.toLocaleString(LOCALE)} of {searched.length.toLocaleString(LOCALE)}{' '}
              {generation === undefined ? 'species' : `in ${region}`}
            </span>
            <button
              type="button"
              class="ghost"
              disabled={!searching}
              onClick={() => {
                clearFilters();

                // Reset disables itself, which drops the focus out of the open sheet; the box it has just emptied is
                // where to start again.
                queryRef.current?.focus();
              }}
            >
              Reset
            </button>
            <button type="button" class="ghost done" onClick={() => searchRef.current?.close()}>
              Done
            </button>
          </div>
        </section>
      </dialog>

      {state.pgsharp && (
        <FiltersSheet
          state={state}
          marks={marks}
          types={types}
          onOpen={(search) => {
            setState(fromFragment(search));
            window.scrollTo({ top: 0 });
          }}
          onClose={() => setState((was) => ({ ...was, pgsharp: false }))}
        />
      )}

      {/*
       * The game's region list: a card per region with its starters, how much of it is registered in this mode and a
       * bar for the rest — "Complete!" once there is none. Counted over the whole region rather than what a search
       * leaves, since it is the dex's progress the card reports and not the search's.
       */}
      <dialog ref={regionsRef} class="sheet regionlist" aria-labelledby="regionsTitle" {...closeOnBackdrop}>
        <div class="listhead">
          <h2 id="regionsTitle">Pokédex</h2>
          <p>
            Registered: {ENTRIES.filter((entry) => registered(entry, state.mode, marks)).length.toLocaleString(LOCALE)}
          </p>
        </div>
        <ul>
          {[null, ...GENERATIONS].map((row) => {
            const number = row?.number ?? null;
            const of = ENTRIES.filter(
              (entry) => (number === null || entry.generation === number) && counted(entry, state.mode),
            );
            const got = of.filter((entry) => registered(entry, state.mode, marks)).length;
            const starters = row?.starters ?? ALL_REGIONS.starters;

            return (
              <li key={number ?? 'all'}>
                <button
                  type="button"
                  class="regioncard"
                  aria-current={state.generation === number ? 'true' : undefined}
                  onClick={() => {
                    setState((was) => ({ ...was, generation: number }));
                    regionsRef.current?.close();
                    window.scrollTo({ top: 0 });
                  }}
                >
                  <span class="words">
                    <span class="name">{row === null ? ALL_REGIONS.name : regionsOf(row)}</span>
                    {got === of.length ? (
                      <span class="done">Complete!</span>
                    ) : (
                      <span class="bar" aria-hidden="true">
                        <span style={{ width: `${(100 * got) / Math.max(1, of.length)}%` }} />
                      </span>
                    )}
                    <span class="tally">
                      {got.toLocaleString(LOCALE)} / {of.length.toLocaleString(LOCALE)}
                    </span>
                  </span>
                  <span class="art" aria-hidden="true">
                    {starters.map((dex) => (
                      <Sprite key={dex} src={spriteOf(dex, state.mode === 'shiny', icons)} size={96} />
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </dialog>

      {/*
       * One dialog, filled in for whichever species is opened. A modal <dialog> brings the focus trap and Escape to
       * close, neither of which then has to be written. Focus opens on Close rather than on the first button, which is
       * the step back to the previous species and not where a reader who has just picked one means to be.
       */}
      <dialog
        ref={dialogRef}
        class="detail"
        aria-labelledby="detailName"
        onKeyDown={(event) => stepByArrow(event, step)}
        {...closeOnBackdrop}
        onClose={() => {
          setState((was) => ({ ...was, open: null }));

          // showModal() hands focus back to whatever had it, which after stepping with the arrows is an arrow button
          // inside a dialog now closed. Send it to the tile for the species last shown, which is where the reader is.
          // A mark made here can have taken that off a grid of the missing, so then to the next, or to the last.
          const last = lastOpen.current;

          if (last !== null) {
            const nearest = visible.find(({ dex }) => dex >= last) ?? visible.at(-1);

            (nearest ? tiles.current.get(nearest.dex) : searchButtonRef.current)?.focus();
          }
        }}
      >
        {open !== null && (
          <>
            <div class="body">
              <Detail
                entry={open}
                icons={icons}
                types={types[open.dex] ?? []}
                owned={openOwned}
                marks={marks}
                exportMarks={exportMarks}
                onMark={mark}
                refusal={refusal}
                shinyFirst={state.mode === 'shiny'}
                step={step}
                first={previous === undefined}
                last={next === undefined}
              />
            </div>

            {/*
             * The round close button the game puts at the foot of every screen, pinned there while the entry
             * scrolls.
             */}
            <div class="foot">
              <button
                type="button"
                class="close"
                aria-label="Close"
                autofocus
                onKeyDown={pressOnce}
                onClick={() => dialogRef.current?.close()}
              >
                ✕
              </button>
            </div>
          </>
        )}
      </dialog>

      <footer>
        <p>
          Every species: whether it is in the game, whether it has a shiny and what you have marked as registered. The
          filters on the <a href={toHash('integrations', '')}>Integrations</a> page watch for the rest.
        </p>
        <p>
          Pictures are the game's own, from PokeMiners, or PokeAPI's sprite where the game has none. The link updates as
          you filter, so you can share or bookmark a view. A link holds the filters but not what you have marked, so
          somebody you send a Missing list to sees their own.
        </p>
        <p>This site is unofficial.</p>
      </footer>
    </div>
  );
}
