/**
 * The PGSharp filters sheet: every feed filter with a switch for whether it goes in the PGSharp backup, and what the
 * grid behind the sheet shows, for the reader to save as a filter of their own.
 */

import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { isModified } from '../dom.js';
import { keepFocus } from '../focus.js';
import { LOCALE } from '../locale.js';
import { BUILT_IN_NAMES, feedFilters, isWritten, watchedBy, type FeedFilter } from '../pgsharp/filters.js';
import {
  CHOICE_KEYS,
  deleteFilter,
  describe,
  loadChoices,
  restoreFilters,
  sameName,
  saveFilter,
  searchOf,
  toggleBuiltIn,
  type OwnFilter,
} from '../pgsharp/own-filters.js';
import { HUNTS, isHunt } from '../pokedex/entries.js';
import type { Marks } from '../pokedex/marks.js';
import { fromFragment, narrowing, type State } from '../pokedex/state.js';
import type { Types } from '../pokedex/types.js';
import { askToClose, awaitNewPress, closeOnBackdrop, isRepeated } from '../popover.js';
import { toHash } from '../router.js';
import { onSavedElsewhere } from '../saved-elsewhere.js';
import { UNSAVED } from '../stored-list.js';

/**
 * The name to keep a filter under. One of the reader's other filters having it already is asked about before the press
 * that replaces that one, and a built-in filter's is refused. `data-unsaved` marks a new name that waits for Save with
 * neither of those said of it.
 */
function NameForm({
  start,
  others,
  renaming,
  onName,
  children,
  onEdit,
}: {
  start: string;
  others: readonly OwnFilter[];
  renaming?: boolean;
  onName: (name: string) => void;
  children?: ComponentChildren;

  /** Called as the name is changed or asked about, either of which outdates what the sheet had said of it. */
  onEdit: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(start);
  const [asking, setAsking] = useState(false);
  const name = typed.trim();
  const refused = BUILT_IN_NAMES.some((one) => sameName(one, name));
  const taken = others.some((one) => sameName(one.name, name));

  // Only where the reader asked to change a name: a phone would raise its keyboard over a sheet just opened.
  useEffect(() => {
    if (renaming) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [renaming]);

  return (
    <form
      data-unsaved={(name !== '' && name !== start && !refused && !asking) || undefined}
      onSubmit={(event) => {
        event.preventDefault();

        if (taken && !asking) {
          setAsking(true);
          onEdit();
        } else {
          onName(name);
        }
      }}
    >
      <div class="row">
        <input
          ref={ref}
          type="text"
          aria-label="Filter name"
          autocomplete="off"
          value={typed}
          onInput={(event) => {
            setTyped(event.currentTarget.value);
            setAsking(false);
            onEdit();
          }}
        />
        <button type="submit" class="ghost done" disabled={name === '' || refused}>
          {asking ? 'Replace' : 'Save'}
        </button>
        {children}
      </div>
      <p role="status">
        {refused && 'A built-in filter has that name. Pick another.'}
        {asking && `You already have a filter called ${name}. Replace it?`}
      </p>
    </form>
  );
}

/** One filter's row: its switch, what it watches and, for one of the reader's own, what they can do with it. */
function Row({
  filter,
  onSwitch,
  children,
}: {
  filter: FeedFilter;
  onSwitch: () => void;
  children?: ComponentChildren;
}) {
  const { name, on, own, watches } = filter;
  const search = own === null ? name : describe(fromFragment(own.search));

  return (
    <>
      <label>
        <input type="checkbox" checked={on} onChange={onSwitch} />
        <span class="name">{name}</span>
      </label>
      <span class="watches">
        {on && !isWritten(filter)
          ? 'Nothing to watch, so left out'
          : `${watches.length.toLocaleString(LOCALE)} species`}
      </span>
      {search !== name && <span class="note">{search}</span>}
      {children}
    </>
  );
}

/** What a press leaves the sheet by, as the control is called. Escape and a press beside the sheet go by Done. */
type WayOut = 'Done' | 'Open' | 'Integrations';

export function FiltersSheet({
  state,
  marks,
  types,
  onOpen,
  onClose,
}: {
  state: State;
  marks: Marks;
  types: Types;
  onClose: () => void;

  /** Puts a saved search back on the grid. */
  onOpen: (search: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [choices, setChoices] = useState(loadChoices);
  const [unsaved, setUnsaved] = useState(false);

  /** The names of the filters being renamed, each in a box of its own, so that opening one loses nothing typed. */
  const [renaming, setRenaming] = useState<readonly string[]>([]);

  /**
   * What to press again to leave the sheet with a new name unsaved, once the reader has been told that it is, and null
   * until then.
   */
  const [told, setTold] = useState<WayOut | null>(null);

  /**
   * The filter deleted last, how tall its row was and the reader's own as they were before it went. It ends with the
   * next change to any of them, which putting those back would undo as well.
   */
  const [deleted, setDeleted] = useState<{ name: string; height: number; own: readonly OwnFilter[] } | null>(null);

  useEffect(() => ref.current?.showModal(), []);

  // Back takes the sheet off the page while it is open, and closing it first is what hands the focus back. A layout
  // effect, since one of the others is cleaned up only once the sheet is gone.
  useLayoutEffect(() => () => ref.current?.close(), []);

  // It is said beside Done, which a long list can have out of sight as Escape is pressed.
  useEffect(() => {
    if (told) {
      ref.current?.querySelector('.meta')?.scrollIntoView({ block: 'nearest' });
    }
  }, [told]);

  useEffect(
    () =>
      onSavedElsewhere(CHOICE_KEYS, () => {
        setChoices(loadChoices());
        setDeleted(null);
      }),
    [],
  );

  /** Show what storage holds after a write, with what it `deleted`, and say so where it was refused. */
  function show(written: boolean, gone: typeof deleted = null) {
    // What was pressed may go, and leaves the keyboard on the filter in its place, or on the one just saved.
    keepFocus('.feeds > li', 'input, .undo');

    setUnsaved(!written);
    setChoices(loadChoices());
    setTold(null);

    if (written) {
      setDeleted(gone);
    }
  }

  /** Takes the box of each filter called one of `names` away. */
  const stopRenaming = (...names: string[]) =>
    setRenaming(renaming.filter((one) => !names.some((name) => sameName(one, name))));

  /** Whether the sheet stays open for a new name that is not saved, having said so once to the press that asked. */
  function staysOpen(dialog: HTMLDialogElement, pressed: WayOut) {
    const stays = told === null && dialog.querySelector('[data-unsaved]') !== null;

    if (stays) {
      setTold(pressed);
    }

    return stays;
  }

  /** What to save, which leaves out a tab the nearby feed cannot look for, such as Lucky. */
  const offered: State = isHunt(state.mode) ? state : { ...state, mode: 'pokemon' };
  const search = searchOf(offered);

  // Read and written again, since storage or a backup can hold one with its toggles in the order they were pressed.
  const saved = choices.own.find((one) => searchOf(fromFragment(one.search)) === search);

  const { hunt, watches } = watchedBy(search, marks, types);
  const count = watches.length.toLocaleString(LOCALE);

  return (
    <dialog
      ref={ref}
      class="sheet pgsharp"
      aria-labelledby="pgsharpTitle"
      {...closeOnBackdrop}
      onCancel={(event) => {
        if (staysOpen(event.currentTarget, 'Done')) {
          event.preventDefault();
        }
      }}
      onClose={onClose}
    >
      <section class="controls">
        <h2 id="pgsharpTitle">PGSharp filters</h2>
        <p>
          The ones switched on go in the PGSharp file on the{' '}
          <a
            href={toHash('integrations', 'tab=pgsharp')}
            onClick={(event) => {
              // One that the browser opens in a new tab leaves the sheet as it is. The second press of a double one is
              // no answer, as for Done.
              if (
                ref.current !== null &&
                !isModified(event) &&
                (isRepeated(event) || staysOpen(ref.current, 'Integrations'))
              ) {
                event.preventDefault();
              }
            }}
          >
            Integrations
          </a>{' '}
          page. What each one watches is worked out again at every download.
        </p>

        <ul class="feeds">
          {feedFilters(marks, { ...choices, own: deleted?.own ?? choices.own }, types).map((filter) => {
            const { hunt: builtIn, name, on, own } = filter;

            if (own === null) {
              return (
                <li key={`built-in:${name}`}>
                  <Row filter={filter} onSwitch={() => show(builtIn !== null && toggleBuiltIn(builtIn))} />
                </li>
              );
            }

            // As tall as the filter was, so that the next one does not move up under the finger.
            if (name === deleted?.name) {
              return (
                <li key={name} style={{ minHeight: `${deleted.height}px` }}>
                  <span class="deleted">Deleted {name}.</span>
                  <button
                    type="button"
                    class="ghost undo"
                    aria-label={`Undo deleting ${name}`}
                    onClick={() => {
                      awaitNewPress();
                      show(restoreFilters(deleted.own));
                    }}
                  >
                    Undo
                  </button>
                </li>
              );
            }

            return (
              <li key={name}>
                {renaming.includes(name) ? (
                  <NameForm
                    renaming
                    start={name}
                    others={choices.own.filter((one) => !sameName(one.name, name))}
                    onName={(next) => {
                      const written = saveFilter({ ...own, name: next }, name);

                      show(written);

                      // One that had the new name, and was being given another, is replaced.
                      if (written) {
                        stopRenaming(name, next);
                      }
                    }}
                    onEdit={() => setTold(null)}
                  >
                    <button
                      type="button"
                      class="ghost"
                      onClick={() => {
                        show(true, deleted);
                        stopRenaming(name);
                      }}
                    >
                      Cancel
                    </button>
                  </NameForm>
                ) : (
                  <Row
                    filter={filter}
                    onSwitch={() => show(saveFilter({ name, search: own.search, ...(on && { off: true }) }))}
                  >
                    <span class="buttons">
                      <button
                        type="button"
                        class="ghost"
                        aria-label={`Open ${name}`}
                        onClick={(event) => {
                          // As for Done, the second press of a double one is no answer to what the first had said.
                          if (ref.current !== null && !isRepeated(event) && !staysOpen(ref.current, 'Open')) {
                            onOpen(own.search);
                          }
                        }}
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        class="ghost"
                        aria-label={`Rename ${name}`}
                        onClick={() => setRenaming([...renaming, name])}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        class="ghost"
                        aria-label={`Delete ${name}`}
                        onClick={({ currentTarget }) => {
                          const height = currentTarget.closest('li')?.offsetHeight ?? 0;

                          awaitNewPress();
                          show(deleteFilter(name), { name, height, own: choices.own });
                        }}
                      >
                        Delete
                      </button>
                    </span>
                  </Row>
                )}
              </li>
            );
          })}
        </ul>

        <h3>Make your own</h3>
        {narrowing(state).length === 0 ? (
          <p>Search the Pokédex or pick a region first, then save it here as a filter.</p>
        ) : saved !== undefined ? (
          <p>What the Pokédex shows is saved as {saved.name}.</p>
        ) : (
          <>
            <NameForm
              start={describe(offered)}
              others={choices.own}
              onName={(name) => show(saveFilter({ name, search }))}
              onEdit={() => setTold(null)}
            />
            <p>
              {hunt === null
                ? `Watches ${count} species at any size or IVs: what the Pokédex shows, less any that never spawn in ` +
                  'the wild. To look only for shiny, XXL, XXS or 100% ones, save it from that tab.'
                : `Watches ${count} species: what the Pokédex shows, less any that never spawn in the wild or are ` +
                  `marked ${HUNTS.find(({ id }) => id === hunt)?.label}.`}
            </p>
          </>
        )}

        <p class="sr" role="status">
          {deleted !== null && `Deleted ${deleted.name}.`}
        </p>
        <p role="status">
          {told === null
            ? unsaved && UNSAVED
            : `Press Save to keep the new name, or ${told} again to leave without it.`}
        </p>
        <div class="meta">
          <button
            type="button"
            class="ghost done"
            onClick={(event) => {
              // The second press of a double one comes too soon to be an answer to what the first had said.
              if (ref.current !== null && !isRepeated(event)) {
                askToClose(ref.current);
              }
            }}
          >
            Done
          </button>
        </div>
      </section>
    </dialog>
  );
}
