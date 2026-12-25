/**
 * The sheet a Pokédex walk's file opens: what it would change of the Pokédex marks, before anything is stored, and the
 * two ways to go about it.
 */

import { useEffect, useRef } from 'preact/hooks';

import { type MarkChanges, type Marks } from './marks.js';
import { changesFrom, type WalkedSpecies } from './walk.js';
import { LOCALE } from '../locale.js';
import { closeOnBackdrop } from '../popover.js';

/** What came of reading the file: the walk in it, or why it was turned away. */
export type Picked = { walk: readonly WalkedSpecies[] } | { refused: string };

const countOf = (changes: MarkChanges) => Object.values(changes).flat().length;

/**
 * What the walk would change, counted from the marks as they stand, so the count is what a press then does even where
 * another tab has marked something since the file was read.
 */
function Difference({
  walk,
  marks,
  problem,
  onChange,
}: {
  walk: readonly WalkedSpecies[];
  marks: Marks;
  problem: string | null;
  onChange: (adds: MarkChanges, removes?: MarkChanges) => void;
}) {
  const { adds, removes, unplaced } = changesFrom(walk, marks);
  const added = countOf(adds).toLocaleString(LOCALE);
  const removed = countOf(removes).toLocaleString(LOCALE);

  return (
    <>
      <p>This file has {walk.length.toLocaleString(LOCALE)} species. Marks on any others stay as they are.</p>
      {countOf(adds) + countOf(removes) === 0 ? (
        <p>Your marks already match it.</p>
      ) : (
        <ul class="ways">
          <li>
            <button type="button" class="ghost done" onClick={() => onChange(adds, removes)}>
              Match the game
            </button>
            <span>
              Adds {added}, removes {removed}
            </span>
          </li>
          <li>
            <button type="button" class="ghost" onClick={() => onChange(adds)}>
              Only add
            </button>
            <span>Adds {added}, removes none. For a file older than your marks</span>
          </li>
        </ul>
      )}
      {unplaced.length > 0 && (
        <p>
          {unplaced.length === 1 ? '1 form' : `${unplaced.length.toLocaleString(LOCALE)} forms`} could not be matched,
          so check the shiny marks on {[...new Set(unplaced)].join(', ')}.
        </p>
      )}
      <p role="status">{problem}</p>
    </>
  );
}

export function WalkSheet({
  picked,
  marks,
  problem,
  onChange,
  onClose,
}: {
  picked: Picked;
  marks: Marks;
  problem: string | null;

  /** Stores the changes, answering whether the browser took them. */
  onChange: (adds: MarkChanges, removes?: MarkChanges) => boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => ref.current?.showModal(), []);

  const close = () => ref.current?.close();

  return (
    <dialog ref={ref} class="sheet walk" aria-labelledby="walkTitle" {...closeOnBackdrop} onClose={onClose}>
      <section class="controls">
        <h2 id="walkTitle">Import from the game</h2>
        {'refused' in picked ? (
          <p>{picked.refused} Nothing has changed.</p>
        ) : (
          <Difference
            {...picked}
            marks={marks}
            problem={problem}
            onChange={(adds, removes) => {
              if (onChange(adds, removes)) {
                close();
              }
            }}
          />
        )}
        <div class="meta">
          {/* Where the focus opens, rather than on the first button, which would take marks off at a stray Enter. */}
          <button type="button" class="ghost" autofocus onClick={close}>
            Close
          </button>
        </div>
      </section>
    </dialog>
  );
}
