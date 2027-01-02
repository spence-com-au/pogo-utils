/**
 * The Search page's help dialog: how a search is written, opened from the `?` beside Copy and Save.
 *
 * It holds the grammar and nothing of the catalogue. Every term is a row in the list the box opens as the reader
 * types, with a line under any whose name does not explain it, so the dialog points there once rather than listing them
 * a second time. The functions are the exception, being grammar as much as catalogue: an atom is written in a shape
 * nothing else takes, so they are listed here, straight out of `ATOMS`, and one added there turns up here with nothing
 * else to change.
 *
 * Each function's example is shown with what Copy writes for it, as `copiesAs` gets it from the composer itself. So the
 * dialog cannot promise a copy the page will not make, and `atoms.test.ts` holds every function the game can copy any
 * value of to an example that shows one.
 *
 * The examples are worked out only while the dialog is open. Each one is read and written out as Copy would, which is
 * work the page would otherwise repeat on every keystroke for a dialog that is closed nearly all the time.
 *
 * The examples are text, not buttons. A press that put one in the box would have to either throw away the search
 * already there or join onto it, and a reader can type the few characters an example takes.
 */

import { Fragment, type RefObject } from 'preact';

import { closeOnBackdrop } from '../popover.js';
import { ATOMS } from '../search/atoms.js';
import { copiesAs } from '../search/query.js';
import type { Lookup } from '../search/tree.js';
import { ticked } from '../ticked.js';

/** One function's example, and what Copy writes for it where it writes anything. */
function Example({ example, filters }: { example: string; filters: Lookup }) {
  const game = copiesAs(example, filters);

  return (
    <span class="example">
      For example, <code>{example}</code>
      {game === null ? (
        '.'
      ) : (
        <>
          , which copies as <code>{game}</code>.
        </>
      )}
    </span>
  );
}

/**
 * The dialog, closed until the page calls `showModal()` on `dialogRef`. The page says whether it is `open` and hears
 * when it closes, so the examples are drawn only for as long as it is showing.
 */
export function SearchHelp({
  dialogRef,
  open,
  onClose,
  filters,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  open: boolean;
  onClose: () => void;

  /** Each filter's search by its name, for an example that is a `filter(…)`. */
  filters: Lookup;
}) {
  return (
    <dialog
      ref={dialogRef}
      class="modal syntax printed"
      aria-labelledby="syntaxLabel"
      onClose={onClose}
      {...closeOnBackdrop}
    >
      {/* `method="dialog"` closes it on Close with nothing to write, and the form carries the padding `.modal` wants.
       */}
      <form method="dialog">
        <h2 id="syntaxLabel">How to write a search</h2>
        <p class="lead">
          Every term is in the list that opens as you type. Where a name does not say what it means, a line under it
          does.
        </p>

        <h3>Combining</h3>
        <dl>
          <dt>
            <code>shiny&amp;lucky</code>
          </dt>
          <dd>
            <code>&amp;</code> means "and": shiny and lucky.
          </dd>
          <dt>
            <code>fire,water</code>
          </dt>
          <dd>A comma means "or": fire or water.</dd>
          <dt>
            <code>!shiny</code>
          </dt>
          <dd>
            <code>!</code> means "not": not shiny.
          </dd>
          <dt>
            <code>fire,water&amp;shiny</code>
          </dt>
          <dd>
            A comma comes before <code>&amp;</code>, so this is fire or water, and shiny.
          </dd>
          <dt>
            <code>(pikachu&amp;shiny),eevee</code>
          </dt>
          <dd>
            Brackets group: a shiny Pikachu, or any Eevee. The game has none, so Copy writes the search without them.
          </dd>
        </dl>

        <h3>Grouping and sorting</h3>
        <p>
          These go at the end of a search. A filter you save keeps them, and Copy leaves them out. Without them, a
          search with a filter in it is grouped and sorted as the filter is.
        </p>
        <dl>
          <dt>
            <code>| group by species</code>
          </dt>
          <dd>
            Group the results, as the Group button does. For more than one, put commas between them:{' '}
            <code>species, form</code>. For no groups, write <code>nothing</code>.
          </dd>
          <dt>
            <code>| sort by cp</code>
          </dt>
          <dd>
            Sort the results, lowest first, so <code>recent</code> puts the newest first. Put <code>!</code> before one
            for highest first: <code>!cp</code>. For more than one, put commas between them: <code>pokedex, !cp</code>.
          </dd>
        </dl>

        <h3>Numbers</h3>
        <dl>
          <dt>
            <code>cp1500-2500</code>
          </dt>
          <dd>CP from 1500 to 2500.</dd>
          <dt>
            <code>cp1500-</code>
          </dt>
          <dd>CP 1500 or more.</dd>
          <dt>
            <code>cp-1500</code>
          </dt>
          <dd>CP up to 1500.</dd>
          <dt>
            <code>1-151</code>
          </dt>
          <dd>Pokédex numbers 1 to 151.</dd>
          <dt>
            <code>iv(40-)</code>
          </dt>
          <dd>The same spans work in a function: an IV total of 40 or more.</dd>
        </dl>

        <h3>Marks</h3>
        <dl>
          <dt>
            <code>+pikachu</code>
          </dt>
          <dd>The whole family: Pichu, Pikachu and Raichu.</dd>
          <dt>
            <code>@hydro</code>
          </dt>
          <dd>
            A move. The game finishes the name, so this finds Hydro Pump, and <code>@fire</code> finds any Fire move.
          </dd>
          <dt>
            <code>#keep</code>
          </dt>
          <dd>
            A tag. <code>#</code> alone finds any tagged Pokémon.
          </dd>
          <dt>
            <code>&lt;water</code>
          </dt>
          <dd>Weak to Water.</dd>
          <dt>
            <code>&gt;water</code>
          </dt>
          <dd>Strong against Water.</dd>
        </dl>

        <h3>Names</h3>
        <dl>
          <dt>
            <code>pika</code>
          </dt>
          <dd>
            A word finds Pokémon whose species or nickname starts with it, or whose tag is that word. A later word of
            the species works too: <code>koko</code> finds Tapu Koko.
          </dd>
        </dl>

        <h3>Functions</h3>
        <p>
          Functions are local: they search your PGSharp export, not the game. Where the game has a search that means the
          same, Copy writes that instead. Where it has none, Copy is off. A function takes one value, so for two write{' '}
          <code>costume(holiday),costume(fall)</code>. Put a name in quotes to find that whole name only:{' '}
          <code>form("A")</code> finds Unown A, not Alola.
        </p>
        <dl>
          {[...ATOMS.values()].map(({ name, description, example }) => (
            <Fragment key={name}>
              <dt>
                <code>{name}(…)</code>
              </dt>
              <dd>
                {ticked(description)} {open && <Example example={example} filters={filters} />}
              </dd>
            </Fragment>
          ))}
        </dl>

        <div class="buttons">
          <button type="submit" class="confirm">
            Close
          </button>
        </div>
      </form>
    </dialog>
  );
}
