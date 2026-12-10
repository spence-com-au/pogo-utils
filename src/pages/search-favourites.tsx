/**
 * The Search page's favourites: the panel that lists the presets and the reader's saved searches, and the dialog that
 * names a new one.
 *
 * Both read and write the same two lists, so `useFavourites` holds what they share and the page hands it to each.
 */

import type { RefObject } from 'preact';
import { useState } from 'preact/hooks';

import { EYE_ICON, EYE_OFF_ICON, icon } from '../icons.js';
import { fromFragment, presetTree, presetView, type State } from '../search/query.js';
import {
  loadFavourites,
  loadHidden,
  shelved,
  storeFavourites,
  storeHidden,
  toggled,
  withFavourite,
  withoutFavourite,
  withToggledFavourite,
  type Favourite,
} from '../search/favourites.js';
import { PRESETS } from '../search/terms.js';
import type { Node } from '../search/tree.js';
import type { View } from '../search/view.js';

/**
 * How many presets and favourites are hidden. Counted over the presets rather than the stored ids, as the Events page
 * counts its dismissed events: an id whose preset has since been dropped is nothing the toggle could show again.
 */
const countHidden = (hidden: readonly string[], favourites: readonly Favourite[]) =>
  PRESETS.filter(({ id }) => hidden.includes(id)).length + favourites.filter((one) => one.hidden).length;

/**
 * What the panel and the naming dialog share. The lists themselves are not state: they are read from storage on every
 * render and every write, as `release-store.ts` reads its version, so an import from Settings is what the next save
 * builds on rather than something a copy held here would overwrite. `redraw` is for a removal or a hide, which change
 * nothing else a render reads.
 *
 * `unsaved` is whether the last write of either list was refused, and `showHidden` whether hidden presets and
 * favourites are drawn, dimmed, to be shown again. Neither is stored, as the Search box's `editing` is not.
 */
export function useFavourites() {
  const [unsaved, setUnsaved] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [, redraw] = useState(0);
  const favourites = loadFavourites();
  const hidden = loadHidden();

  /**
   * A write of the favourites or the hidden presets told to the reader. Showing the hidden ones ends once none is left
   * hidden, whether the last was shown again, removed or saved over, as the toggle is taken away. Left on, it would
   * draw the next one hidden dimmed in place, a press that seemed to do nothing.
   */
  function written(stored: boolean) {
    setUnsaved(!stored);
    redraw((count) => count + 1);

    if (stored && countHidden(loadHidden(), loadFavourites()) === 0) {
      setShowHidden(false);
    }

    return stored;
  }

  return {
    favourites,
    hidden,
    hiddenCount: countHidden(hidden, favourites),
    showHidden,
    setShowHidden,
    unsaved,
    setUnsaved,

    /**
     * The favourites written back with one change made, and the reader told if this browser would not keep it. Answers
     * whether it did, which is what the naming dialog closes on.
     */
    changeFavourites: (change: (list: readonly Favourite[]) => Favourite[]) =>
      written(storeFavourites(change(loadFavourites()))),

    /** A preset hidden, or shown again. */
    toggleHidden: (id: string) => written(storeHidden(toggled(loadHidden(), id))),
  };
}

/** What `useFavourites` hands the panel and the dialog. */
export type Favourites = ReturnType<typeof useFavourites>;

/** The eye on a preset or a favourite in the Favourites panel: open while it is shown, struck through while hidden. */
function HideToggle({ label, isHidden, onToggle }: { label: string; isHidden: boolean; onToggle: () => void }) {
  const action = isHidden ? 'Unhide' : 'Hide';

  return (
    <button type="button" class="drop" title={action} aria-label={`${action} ${label}`} onClick={onToggle}>
      {icon(isHidden ? EYE_OFF_ICON : EYE_ICON)}
    </button>
  );
}

/**
 * The presets and the saved searches, each a button that lays its search out in the box through `onArrange`. `state` is
 * what a preset's view is worked out against, being the grouping and order the reader has now.
 */
export function FavouritesPanel({
  favs,
  state,
  folded,
  onFold,
  onArrange,
}: {
  favs: Favourites;
  state: State;
  folded: boolean;
  onFold: () => void;
  onArrange: (tree: Node, view?: View, text?: string) => void;
}) {
  const { favourites, hidden, hiddenCount, showHidden, setShowHidden, unsaved, changeFavourites, toggleHidden } = favs;

  return (
    <section class="panel" aria-labelledby="presetsLabel">
      {/*
       * The heading is the fold control, so the whole row is a click target rather than a small caret beside the
       * label. The button sits inside the `<h2>` as the Events page's group buttons do: the label stays a heading
       * to navigate by, and the button it holds says which way a press goes through `aria-expanded`.
       */}
      <h2 class="label" id="presetsLabel">
        <button type="button" class="fold" aria-controls="presetsBody" aria-expanded={!folded} onClick={onFold}>
          <span class="ico" aria-hidden="true">
            ⭐
          </span>{' '}
          Favourites
        </button>
      </h2>
      <div id="presetsBody" hidden={folded}>
        <div class="presets">
          {shelved(
            PRESETS.filter(({ id }) => showHidden || !hidden.includes(id)),
            favourites.filter((one) => showHidden || !one.hidden),
          ).map((entry) => {
            const isHidden = 'preset' in entry ? hidden.includes(entry.preset.id) : (entry.favourite.hidden ?? false);

            if ('preset' in entry) {
              const { preset } = entry;

              // A preset is the site's rather than the reader's, so it can be hidden but not removed: only a
              // favourite has a ✕ beside its eye. One written as a query lands as that text, brackets and all, for
              // the box to show when it is typed in.
              return (
                <span key={`preset:${preset.id}`} class={isHidden ? 'saved hidden' : 'saved'}>
                  <button
                    type="button"
                    onClick={() =>
                      onArrange(presetTree(preset), presetView(state, preset), 'query' in preset ? preset.query : '')
                    }
                  >
                    <span>{preset.label}</span>
                    <span class="note">{preset.note}</span>
                  </button>
                  <HideToggle label={preset.label} isHidden={isHidden} onToggle={() => toggleHidden(preset.id)} />
                </span>
              );
            }

            // A saved search notes what the reader wrote about it, if anything, where a preset notes what it finds.
            // It is a link, so it carries how its results were laid out as well, and one saved before links carried
            // that opens ungrouped in Recent.
            const { label, fragment: saved, description } = entry.favourite;
            const { tree, group, sort } = fromFragment(saved);

            return (
              <span key={`saved:${label}`} class={isHidden ? 'saved hidden' : 'saved'}>
                <button type="button" onClick={() => onArrange(tree, { group, sort })}>
                  <span>{label}</span>
                  {description !== undefined && <span class="note">{description}</span>}
                </button>
                <HideToggle
                  label={label}
                  isHidden={isHidden}
                  onToggle={() => changeFavourites((list) => withToggledFavourite(list, label))}
                />
                <button
                  type="button"
                  class="drop"
                  aria-label={`Remove ${label} from favourites`}
                  onClick={() => changeFavourites((list) => withoutFavourite(list, label))}
                >
                  ✕
                </button>
              </span>
            );
          })}
        </div>

        {hiddenCount > 0 && (
          <label class="toggle">
            <input
              type="checkbox"
              checked={showHidden}
              onChange={(event) => setShowHidden(event.currentTarget.checked)}
            />
            Show {hiddenCount} hidden
          </label>
        )}

        <p class="broken" role="alert" hidden={!unsaved}>
          This browser could not save your favourites. To keep this search, bookmark the page: its link holds the
          search.
        </p>
      </div>
    </section>
  );
}

/**
 * The name to save the search under. A modal <dialog> brings the focus trap and Escape, as the Pokédex's does, and a
 * click on the backdrop lands on the dialog itself, which is how it is told from a click inside. The page opens it
 * through `dialogRef`; whatever was typed is dropped when it closes, so the next time starts blank.
 *
 * `fragment` is the arrangement to keep. A blank description is `undefined`, which `JSON.stringify` leaves out of what
 * is stored.
 */
export function NamingDialog({
  dialogRef,
  favs,
  fragment,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  favs: Favourites;
  fragment: string;
}) {
  const [naming, setNaming] = useState('');
  const [describing, setDescribing] = useState('');
  const { favourites, unsaved, changeFavourites } = favs;

  /** The pills saved as a favourite under the name typed, the dialog staying open on a refusal to say so. */
  function saveFavourite(event: Event) {
    event.preventDefault();

    const favourite = { label: naming.trim(), fragment, description: describing.trim() || undefined };

    if (changeFavourites((list) => withFavourite(list, favourite))) {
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
      }}
    >
      <form onSubmit={saveFavourite}>
        <h2 id="namingLabel">Save this search</h2>
        <input
          class="field"
          aria-label="Name"
          placeholder="Name"
          value={naming}
          autocomplete="off"
          autofocus
          onInput={(event) => setNaming(event.currentTarget.value)}
        />
        <input
          class="field"
          aria-label="Description"
          placeholder="Description (optional)"
          value={describing}
          autocomplete="off"
          onInput={(event) => setDescribing(event.currentTarget.value)}
        />
        <p class="help" hidden={!favourites.some(({ label }) => label === naming.trim())}>
          This replaces the favourite already saved under that name.
        </p>
        <p class="broken" role="alert" hidden={!unsaved}>
          This browser could not save it. To keep this search, bookmark the page: its link holds the search.
        </p>
        <div class="buttons">
          <button type="button" class="use" onClick={() => dialogRef.current?.close()}>
            Cancel
          </button>
          <button type="submit" class="confirm" disabled={naming.trim() === ''}>
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}
