/**
 * The Search page's filters: the panel that lists the built-in filters and the reader's own, and the dialog that saves
 * a new one.
 *
 * Both read and write the same two lists, so `useFilters` holds what they share and the page hands it to each.
 */

import type { RefObject } from 'preact';
import { useState } from 'preact/hooks';

import { EYE_ICON, EYE_OFF_ICON, icon } from '../icons.js';
import {
  allFilters,
  loadHidden,
  loadOwnFilters,
  referenceTo,
  referable,
  refersToItself,
  sameName,
  storeHidden,
  storeOwnFilters,
  toggled,
  withoutOwnFilter,
  withOwnFilter,
  withToggledOwnFilter,
  type OwnFilter,
} from '../search/filters.js';
import { builtInTree, builtInView, fromFragment, type State } from '../search/query.js';
import { BUILT_IN_FILTERS } from '../search/terms.js';
import type { Node } from '../search/tree.js';
import type { View } from '../search/view.js';

/**
 * What the panel and the saving dialog share. The lists themselves are not state: they are read from storage on every
 * render and every write, as `release-store.ts` reads its version, so an import from Settings is what the next save
 * builds on rather than something a copy held here would overwrite. `redraw` is for a removal or a hide, which change
 * nothing else a render reads.
 *
 * `unsaved` is whether the last write of either list was refused. It is not stored, as the Search box's `editing` is
 * not.
 */
export function useFilters() {
  const [unsaved, setUnsaved] = useState(false);
  const [, redraw] = useState(0);
  const own = loadOwnFilters();
  const hidden = loadHidden();

  /** A write of the reader's filters or the hidden built-ins told to the reader. */
  function written(stored: boolean) {
    setUnsaved(!stored);
    redraw((count) => count + 1);

    return stored;
  }

  return {
    own,
    hidden,
    unsaved,
    setUnsaved,

    /**
     * The reader's filters written back with one change made, and the reader told if this browser would not keep it.
     * Answers whether it did, which is what the saving dialog closes on.
     */
    changeOwnFilters: (change: (list: readonly OwnFilter[]) => OwnFilter[]) =>
      written(storeOwnFilters(change(loadOwnFilters()))),

    /** A built-in filter hidden, or shown again. */
    toggleHidden: (id: string) => written(storeHidden(toggled(loadHidden(), id))),
  };
}

/** What `useFilters` hands the panel and the dialog. */
export type Filters = ReturnType<typeof useFilters>;

/** The eye on a filter in the Filters panel: open while it is shown, struck through while hidden. */
function HideToggle({ label, isHidden, onToggle }: { label: string; isHidden: boolean; onToggle: () => void }) {
  const action = isHidden ? 'Unhide' : 'Hide';

  return (
    <button type="button" class="drop" title={action} aria-label={`${action} ${label}`} onClick={onToggle}>
      {icon(isHidden ? EYE_OFF_ICON : EYE_ICON)}
    </button>
  );
}

/**
 * The built-in filters and the reader's own, each a button that lays its search out in the box through `onArrange`.
 * `state` is what a built-in's view is worked out against, being the grouping and order the reader has now.
 *
 * A hidden filter keeps its place, dimmed, rather than leaving the panel: it still works when pressed, as
 * `filter(Name)` still finds it, and its eye is right there to show it again, so nothing needs a toggle to bring it
 * back first.
 */
export function FiltersPanel({
  filters,
  state,
  folded,
  onFold,
  onArrange,
}: {
  filters: Filters;
  state: State;
  folded: boolean;
  onFold: () => void;
  onArrange: (tree: Node, view?: View, text?: string) => void;
}) {
  const { own, hidden, unsaved, changeOwnFilters, toggleHidden } = filters;

  return (
    <section class="panel" aria-labelledby="filtersLabel">
      {/*
       * The heading is the fold control, so the whole row is a click target rather than a small caret beside the
       * label. The button sits inside the `<h2>` as the Events page's group buttons do: the label stays a heading
       * to navigate by, and the button it holds says which way a press goes through `aria-expanded`.
       */}
      <h2 class="label" id="filtersLabel">
        <button type="button" class="fold" aria-controls="filtersBody" aria-expanded={!folded} onClick={onFold}>
          <span class="ico" aria-hidden="true">
            ⭐
          </span>{' '}
          Filters
        </button>
      </h2>
      <div id="filtersBody" hidden={folded}>
        <div class="filters">
          {allFilters(BUILT_IN_FILTERS, own).map((entry) => {
            if ('builtIn' in entry) {
              const { builtIn } = entry;
              const shut = hidden.includes(builtIn.id);

              // A built-in is the site's rather than the reader's, so it can be hidden but not removed: only one of the
              // reader's has a ✕ beside its eye. It lands as `filter(Name)`, or as its search where that would not find
              // it, and one written as a query then lands as that text, brackets and all, for the box to show when it
              // is typed in.
              const reference = referenceTo(builtIn, own);
              const search = reference ?? builtInTree(builtIn);
              const text = reference === null && 'query' in builtIn ? builtIn.query : '';

              return (
                <span key={`builtin:${builtIn.id}`} class={shut ? 'saved hidden' : 'saved'}>
                  <button type="button" onClick={() => onArrange(search, builtInView(state, builtIn), text)}>
                    <span>{builtIn.label}</span>
                    <span class="note">{builtIn.note}</span>
                  </button>
                  <HideToggle label={builtIn.label} isHidden={shut} onToggle={() => toggleHidden(builtIn.id)} />
                </span>
              );
            }

            // One of the reader's notes what they wrote about it, if anything, where a built-in notes what it finds.
            // It is a link, so it carries how its results were laid out as well, and one saved before links carried
            // that opens ungrouped in Recent.
            const { label, fragment: saved, description } = entry.own;
            const isHidden = entry.own.hidden ?? false;
            const { tree, group, sort } = fromFragment(saved);

            return (
              <span key={`own:${label}`} class={isHidden ? 'saved hidden' : 'saved'}>
                <button type="button" onClick={() => onArrange(tree, { group, sort })}>
                  <span>{label}</span>
                  {description !== undefined && <span class="note">{description}</span>}
                </button>
                <HideToggle
                  label={label}
                  isHidden={isHidden}
                  onToggle={() => changeOwnFilters((list) => withToggledOwnFilter(list, label))}
                />
                <button
                  type="button"
                  class="drop"
                  aria-label={`Remove the ${label} filter`}
                  onClick={() => changeOwnFilters((list) => withoutOwnFilter(list, label))}
                >
                  ✕
                </button>
              </span>
            );
          })}
        </div>

        <p class="broken" role="alert" hidden={!unsaved}>
          This browser could not save your filters. To keep this search, bookmark the page: its link holds the search.
        </p>
      </div>
    </section>
  );
}

/**
 * The name to save the search under as a filter. A modal <dialog> brings the focus trap and Escape, as the Pokédex's
 * does, and a click on the backdrop lands on the dialog itself, which is how it is told from a click inside. The page
 * opens it through `dialogRef`; whatever was typed is dropped when it closes, so the next time starts blank.
 *
 * `fragment` is the arrangement to keep. A blank description is `undefined`, which `JSON.stringify` leaves out of what
 * is stored.
 */
export function SavingDialog({
  dialogRef,
  filters,
  fragment,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  filters: Filters;
  fragment: string;
}) {
  const [naming, setNaming] = useState('');
  const [describing, setDescribing] = useState('');
  const [looping, setLooping] = useState(false);
  const { own, unsaved, changeOwnFilters } = filters;
  const unreadable = naming.trim() !== '' && !referable(naming);

  /**
   * The pills saved as a filter under the name typed, the dialog staying open on a refusal to say so. A filter that
   * would refer to itself, directly or through others, is refused before anything is written.
   */
  function saveFilter(event: Event) {
    event.preventDefault();

    const filter = { label: naming.trim(), fragment, description: describing.trim() || undefined };
    const loops = refersToItself(filter, loadOwnFilters());

    setLooping(loops);

    if (!loops && changeOwnFilters((list) => withOwnFilter(list, filter))) {
      dialogRef.current?.close();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      class="modal naming"
      aria-labelledby="namingLabel"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          dialogRef.current?.close();
        }
      }}
      onClose={() => {
        setNaming('');
        setDescribing('');
        setLooping(false);
      }}
    >
      <form onSubmit={saveFilter}>
        <h2 id="namingLabel">Save as a filter</h2>
        <input
          class="field"
          aria-label="Name"
          placeholder="Name"
          value={naming}
          autocomplete="off"
          autofocus
          onInput={(event) => {
            setNaming(event.currentTarget.value);
            setLooping(false);
          }}
        />
        <input
          class="field"
          aria-label="Description"
          placeholder="Description (optional)"
          value={describing}
          autocomplete="off"
          onInput={(event) => setDescribing(event.currentTarget.value)}
        />
        <p class="help" hidden={!own.some(({ label }) => sameName(label, naming.trim()))}>
          This replaces your filter with that name.
        </p>
        <p class="broken" role="alert" hidden={!unreadable}>
          A search can't name this filter. Use a letter or a number, and leave out , &amp; | ! ; : and brackets.
        </p>
        <p class="broken" role="alert" hidden={!looping}>
          This search uses the filter you are saving, so it would use itself. Take that filter out, or save under
          another name.
        </p>
        <p class="broken" role="alert" hidden={!unsaved}>
          This browser could not save it. To keep this search, bookmark the page: its link holds the search.
        </p>
        <div class="buttons">
          <button type="button" class="use" onClick={() => dialogRef.current?.close()}>
            Cancel
          </button>
          <button type="submit" class="confirm" disabled={naming.trim() === '' || unreadable}>
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}
