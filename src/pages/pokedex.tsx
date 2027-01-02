/**
 * The Pokédex page: a tile per species, narrowed by the search behind the button at its foot, and a dialog for the one
 * picked.
 *
 * Every tile is rendered and the filtered-out ones hidden, rather than the grid being rebuilt from what survives: 1025
 * of them is enough that rebuilding on every keystroke would drop their sprites and the reader's scroll position.
 * Keying each by its dex number is what holds the reconciler to that.
 *
 * What is chosen lives in the fragment, as on the search page, so a filtered view or an open species is a link. An open
 * species or sheet is a history entry of its own as well, so that Back closes it.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { HUNTS, isHunt, tileNumber, type Entry } from '../pokedex/entries.js';
import { otherTiles } from '../pokedex/entry-tiles.js';
import { spriteOf, type Icons } from '../pokedex/icons.js';
import {
  ALL_MARK_KEYS,
  loadExportMarks,
  loadMarks,
  missingOf,
  toggleMark,
  type MarkList,
  type Marks,
} from '../pokedex/marks.js';
import type { Types } from '../pokedex/types.js';
import {
  asksGameMaster,
  AVAILABILITY_LABELS,
  availabilityOf,
  completed,
  counted,
  emptyState,
  FLAGS,
  fromFragment,
  HUNT_FLAGS,
  markableIn,
  matches,
  MODES,
  narrowing,
  registered,
  toFragment,
  type State,
} from '../pokedex/state.js';
import { describe, searchOf } from '../pgsharp/own-filters.js';
import { entriesFor, ownedSpecies } from '../pokedex/owned.js';
import { useTable } from '../pokedex/tables.js';
import { useRoomForTags } from '../pokedex/tags.js';
import { isComposingKey, isModified, showIn, stepByArrow } from '../dom.js';
import { pressOnce, showTabbedTo, usePinned } from '../focus.js';
import { POKEMON_ICONS, FORM_TYPES } from '../generated.js';
import { GENERATIONS, regionsOf } from '../pokemon/generations.js';
import { addOpened, carryAddress, replaceHeld, toHash, writeQuery, writeTitle } from '../router.js';
import { useInventory } from '../inventory-store.js';
import { LOCALE } from '../locale.js';
import { MayDelete } from '../may-delete.js';
import { closeOnBackdrop, isRepeated } from '../popover.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import { Sprite } from '../sprite.js';
import { UNSAVED } from '../stored-list.js';
import { PGSTATS } from '../inventory/pgstats.mts';
import { FiltersSheet } from './filters-sheet.js';
import { UnloadedData, useGameData } from './pokedex-data.js';
import { Label, PokedexEntry } from './pokedex-entry.js';
import { UnreadExport } from './unread-export.js';

/** The whole dex, as the header names it and the region list draws it: under Pikachu, Eevee and Mew, as in the game. */
const ALL_REGIONS = { name: 'All regions', starters: [25, 133, 151] } as const;

/** Names hunts as one choice: `No shiny or XXL is missing`. */
const EITHER = new Intl.ListFormat('en-AU', { type: 'disjunction' });

/** What the page says where a press changed no mark, by what `toggleMark` answered. */
const REFUSALS = {
  'from-export': `This one came from ${PGSTATS}, so it stays marked.`,
  'unsaved': UNSAVED,
} as const;

/**
 * An open sheet with no address of its own, as its history entry holds it: which it is, and the number that the entry
 * it was opened over holds as `under`.
 */
interface OpenSheet {
  name: 'search' | 'regions';
  over: number;
}

export default function PokedexPage({ query: fragment }: { query: string }) {
  const [state, setState] = useState<State>(() => fromFragment(fragment));

  const icons: Icons = useTable<Icons>(POKEMON_ICONS, 'some species will show no picture');
  const types: Types = useTable<Types>(
    FORM_TYPES,
    'entries will show no types, and a search for one will not find them',
  );

  /** The game master, for what only it knows of an entry or a tab, and so fetched as the first of either opens. */
  const wanted = state.open !== null || asksGameMaster(state.mode);
  const { data, unloaded } = useGameData(wanted ? `${state.mode}/${state.open}` : null);

  /** What the reader's PGSharp export says they own, for ticking the grid and forms. */
  const { rows, madeUp, unread } = useInventory();
  const entries = useMemo(() => entriesFor(rows), [rows]);

  /** What there is to register in the modes that are no hunt's, worked out only in one of them, as it takes a while. */
  const inOthers = state.mode !== 'pokemon' && !isHunt(state.mode);
  const others = useMemo(
    () => (inOthers ? otherTiles(data, icons, entries) : undefined),
    [inOthers, data, icons, entries],
  );

  const barRef = useRef<HTMLElement>(null);
  const modesRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLDialogElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const queryRef = useRef<HTMLInputElement>(null);
  const regionsRef = useRef<HTMLDialogElement>(null);
  const sheetRefs = { search: searchRef, regions: regionsRef } as const;

  /** The sheet the current history entry holds, for once the reader has left that. */
  const inEntry = useRef<OpenSheet | null>(null);

  /** The page as the search sheet opened over it, for telling whether the sheet changed which species are shown. */
  const searchedFrom = useRef('');

  /** Each tile by the species it stands for, so a closing dialog can hand the focus back to the right one. */
  const tiles = useRef(new Map<number, HTMLElement>());

  /** The species the dialog last showed, which Back has taken out of the state by the time the dialog closes. */
  const lastOpen = useRef<number | null>(null);

  /** What is marked as registered, and why the press the reader has yet to move on from changed nothing, if it did. */
  const [marks, setMarks] = useState(loadMarks);
  const [exportMarks, setExportMarks] = useState(loadExportMarks);
  const [refusal, setRefusal] = useState('');

  /**
   * Whether Edit is on, and whether pressing a tile marks it, which every grid but the plain dex's can do: that one is
   * every species in the game. Edit stays on over it, where the page says to pick another tab.
   */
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
   * The entries the filters leave, in dex order — what the grid shows.
   *
   * Derived on every render rather than kept, so the dialog's arrows are always decided against the current list: a
   * link that changes the query and the open species together would otherwise place the entry in the list it is
   * replacing.
   */
  const visible = entries.filter(
    (entry) =>
      matches(entry, state, marks, types) || (marksBefore !== null && matches(entry, state, marksBefore, types)),
  );
  const shown = new Set(visible.map((entry) => entry.dex));

  /** Those of them that a tile opens and the dialog's arrows step through, which a species not in the game is not. */
  const openable = visible.filter((entry) => entry.released);

  /** The dex numbers the reader owns one of that fits the mode. */
  const ownedDex = rows !== null ? ownedSpecies(rows, state.mode) : new Set<number>();

  const open = state.open === null ? null : (entries.find((entry) => entry.dex === state.open) ?? null);

  /**
   * The species either side of the open one among those. By number rather than by its own place among them, which it
   * can lose while it is open: marking its XXL takes it out of a grid showing what is missing one, unless the reader is
   * marking. One not in the game, which only a link opens, never had a place.
   */
  const previous = open === null ? undefined : openable.findLast((entry) => entry.dex < open.dex);
  const next = open === null ? undefined : openable.find((entry) => entry.dex > open.dex);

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
    writeQuery('pokedex', mine, (query) => {
      const named = fromFragment(query);

      return named.open !== null || named.pgsharp;
    });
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

  // Opens the sheet the history entry holds, as Forward or a reload comes to it, and closes one that Back has left.
  useEffect(() => {
    const moved = () => {
      const left = inEntry.current;
      const entered = history.state as { sheet?: OpenSheet; under?: number } | null;

      inEntry.current = entered?.sheet ?? null;

      // What was picked in the sheet stays as Back closes it. An entry further back keeps the address it has.
      if (left !== null && left.over === entered?.under) {
        carryAddress();
      }

      for (const [name, { current: dialog }] of Object.entries(sheetRefs)) {
        if (name !== inEntry.current?.name) {
          dialog?.close();
        } else if (!dialog?.open) {
          dialog?.showModal();
        }
      }
    };

    moved();
    addEventListener('popstate', moved);

    return () => removeEventListener('popstate', moved);
  }, []);

  function openSheet(name: OpenSheet['name']) {
    const over = Date.now();

    sheetRefs[name].current?.showModal();
    inEntry.current = { name, over };
    replaceHeld({ under: over });
    addOpened({ sheet: inEntry.current });
  }

  /** Takes off the history entry of a sheet closed any other way than by Back. */
  function dropSheet() {
    if (inEntry.current !== null) {
      history.back();
    }
  }

  /** Step to the neighbouring species a tile opens, so the arrows walk the list the reader sees. */
  function step(by: number) {
    const target = by < 0 ? previous : next;

    if (target) {
      setState((was) => ({ ...was, open: target.dex }));
      tiles.current.get(target.dex)?.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Mark `key` as registered, or take the mark off, or say why neither was done. */
  function mark(list: MarkList, key: string) {
    const written = toggleMark(list, key);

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

  /** How many of `among` there are to register in this mode, which some modes wait on the game master to say. */
  const totalOf = (among: readonly Entry[]) =>
    data === null && asksGameMaster(state.mode)
      ? null
      : among.filter((entry) => counted(entry, state.mode, marks, others)).length;

  const total = totalOf(visible);

  /** The species the search picks from: those of the region chosen, or every one. */
  const searched =
    generation === undefined ? entries : entries.filter((entry) => entry.generation === state.generation);

  /** Whether the region is all that leaves the search with nothing, which is when looking outside it is offered. */
  const elsewhere =
    generation !== undefined &&
    visible.length === 0 &&
    entries.some((entry) => matches(entry, { ...state, generation: null }, marks, types));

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
       * against how many the mode counts, and beneath that the counts for the hunts. Pressing a count switches to its
       * mode, and pressing the one already on goes back to the plain dex — a count is a toggle, where a tab along the
       * foot only ever selects.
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
            {held.toLocaleString(LOCALE)} / {total?.toLocaleString(LOCALE) ?? '…'}
          </p>
        </div>
        {searching && (
          <p class="narrowed">
            <span class="sr">Filtered by: </span>
            {narrowedTo}
          </p>
        )}
        <MayDelete what="your marks" button="Export in Settings" class="kept" />
        <ul class="stats" aria-label="Registered">
          {HUNTS.map(({ id, label }) => (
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
                  <Label of={id}>{label}</Label>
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
        {/* What a press on a tile does while Edit is on, or why the last one changed nothing. */}
        <p class="marking" role="status">
          {refusal ||
            (markingOn &&
              (!marking
                ? 'Pick another tab to edit.'
                : total === null
                  ? 'You can edit this tab once the game data loads.'
                  : `Press each one you have.${state.mode === 'shiny' ? ' One with several forms opens instead.' : ''}${
                      state.mode === 'mega' ? ' One with several Megas opens instead.' : ''
                    }`))}
        </p>
        <div ref={modesRef} class="modes" role="group" aria-label="Mode" onKeyUp={showTabbedTo}>
          {MODES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              class="mode"
              aria-pressed={state.mode === id}
              onClick={() => setState((was) => ({ ...was, mode: id }))}
            >
              <Label of={id}>{label}</Label>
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
              openSheet('search');
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10" cy="10" r="6.5" />
              <path d="M15 15l5.5 5.5" />
            </svg>
            {searching && <span class="dot" />}
          </button>
          <button
            type="button"
            class={markingOn ? 'round edit done' : 'round edit'}
            onKeyDown={pressOnce}
            onClick={(event) => {
              // The second press of a double one would turn marking back to what it was.
              if (!isRepeated(event)) {
                lastMarked.current = null;
                setMarkingOn(!markingOn);
              }
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {markingOn ? (
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              ) : (
                <path d="M5 19l1-4.5L16 4.5l3.5 3.5L9.5 18z" stroke-linejoin="round" />
              )}
            </svg>
            <span class="tag">{markingOn ? 'Done' : 'Edit'}</span>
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
          <button type="button" class="round regions" onKeyDown={pressOnce} onClick={() => openSheet('regions')}>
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
            <UnreadExport button="ghost" focus=".dexbar .edit" />
          </div>
        )}

        {/* An entry says it itself, over this. */}
        {open === null && <UnloadedData unloaded={unloaded} />}

        <ul class="grid" onKeyDown={pressOnce}>
          {entries.map((entry) => {
            const filled = registered(entry, state.mode, marks);
            const owned = ownedDex.has(entry.dex);
            const markable = markableIn(entry, state.mode, others);

            // The one thing a press marks. With several, the shiny forms of one species or its Megas, the entry opens
            // instead: marking any one of them here would be a guess.
            const only = marking && markable.length === 1 ? markable[0]?.mark : undefined;
            const missing = filled || only ? '' : ', not registered';
            const yours = owned ? ', in your collection' : '';

            // One form marked is enough to fill the tile, so a species with several says how many are.
            const { shiny } = entry.slots;
            const got = shiny.length - missingOf(entry, 'shiny', marks).length;
            const tally = countingForms && shiny.length > 1 ? `, ${got} of ${shiny.length} shiny forms registered` : '';

            // The plain picture where no shiny is out, since some species have no other and the shape is the same.
            const picture =
              markable[0]?.picture ?? spriteOf(entry.dex, state.mode === 'shiny' && markable.length > 0, icons);

            // A link, so that the browser can open it in a new tab, but for while a press marks. A species not in the
            // game is a button too, for a link cannot be disabled.
            const isButton = marking || !entry.released;
            const Tile = isButton ? 'button' : 'a';

            // An empty tile's name for a mouse. On the item, since a title on the tile itself would be read out after
            // its label, which has the name already.
            const title = filled ? undefined : entry.name;

            return (
              <li key={entry.dex} hidden={!shown.has(entry.dex)} title={title}>
                <Tile
                  type={isButton ? 'button' : undefined}
                  href={isButton ? undefined : addressOf(entry)}
                  class={filled ? 'tile' : 'tile empty'}
                  aria-label={`${tileNumber(entry.dex)} ${entry.name}${missing}${tally}${yours}`}
                  aria-pressed={only && filled}
                  aria-disabled={only && exportMarks[only.list].has(only.key)}
                  disabled={!entry.released || (marking && markable.length === 0)}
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

                    if (!only) {
                      setState((was) => ({ ...was, open: entry.dex }));
                    } else {
                      lastMarked.current = entry.dex;
                      mark(only.list, only.key);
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

          dropSheet();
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
              // may be the one that ends a word being composed, and Enter may be still held from the button that put
              // the focus here, as the one that opens the sheet does.
              onKeyDown={(event) => {
                const closes = event.key === 'Escape' || (event.key === 'Enter' && !event.repeat);

                if (closes && !isComposingKey(event)) {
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
                    {/* In one box, as the chip is a flex row and would put its gap after the icon. */}
                    <span>
                      {flag.icon !== undefined && <span aria-hidden="true">{flag.icon} </span>}
                      {flag.label}
                    </span>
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
      <dialog
        ref={regionsRef}
        class="sheet regionlist"
        aria-labelledby="regionsTitle"
        {...closeOnBackdrop}
        onKeyDown={pressOnce}
        onClose={dropSheet}
      >
        <div class="listhead">
          <h2 id="regionsTitle">Pokédex</h2>
          <p>
            Registered: {entries.filter((entry) => registered(entry, state.mode, marks)).length.toLocaleString(LOCALE)}
          </p>
        </div>
        <ul>
          {[null, ...GENERATIONS].map((row) => {
            const number = row?.number ?? null;
            const inRegion = entries.filter((entry) => number === null || entry.generation === number);
            const of = totalOf(inRegion);
            const got = inRegion.filter((entry) => registered(entry, state.mode, marks)).length;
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
                    {got === of && of > 0 ? (
                      <span class="done">Complete!</span>
                    ) : (
                      <span class="bar" aria-hidden="true">
                        <span style={{ width: `${(100 * got) / (of || Infinity)}%` }} />
                      </span>
                    )}
                    <span class="tally">
                      {got.toLocaleString(LOCALE)} / {of?.toLocaleString(LOCALE) ?? '…'}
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

        {/* As an entry has at its foot. After the list, which leaves the focus opening on the first card. */}
        <div class="foot">
          <button type="button" class="close" aria-label="Close" onClick={() => regionsRef.current?.close()}>
            ✕
          </button>
        </div>
      </dialog>

      {/*
       * One dialog, filled in for whichever species is opened. A modal <dialog> brings the focus trap and Escape to
       * close, neither of which then has to be written. Focus opens on Close rather than on the first button, which is
       * the step back to the previous species and not where a reader who has just picked one means to be.
       */}
      <dialog
        ref={dialogRef}
        class="detail printed"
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
            const nearest = openable.find(({ dex }) => dex >= last) ?? openable.at(-1);

            (nearest ? tiles.current.get(nearest.dex) : searchButtonRef.current)?.focus();
          }
        }}
      >
        {open !== null && (
          <>
            <div class="body">
              <PokedexEntry
                entry={open}
                mode={state.mode}
                icons={icons}
                types={types[open.dex]?.[0] ?? []}
                data={data}
                unloaded={unloaded}
                rows={rows}
                madeUp={madeUp}
                marks={marks}
                exportMarks={exportMarks}
                onMark={mark}
                refusal={refusal}
                onSay={setRefusal}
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
          Pictures are the game's own, from JabLuszko's copy of PokeMiners' files, or PokeAPI's sprite where the game
          has none. The link updates as you filter, so you can share or bookmark a view. A link holds the filters but
          not what you have marked, so somebody you send a Missing list to sees their own.
        </p>
        <p>This site is unofficial.</p>
      </footer>
    </div>
  );
}
