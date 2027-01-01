/**
 * The Group button and the sort in the card that holds the search: what the search view has, and the buttons that
 * change it. In the card rather than over the results, since the view is as much a part of the search as what it finds:
 * the link carries both, and a search filter can. So they are there with no results to arrange, for a search to be
 * linked with its view before an export is open.
 */

import type { TargetedEvent, TargetedKeyboardEvent } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { keepFocus } from '../focus.js';
import { Grip, movedTo, standing, useMoving } from '../moving.js';
import { behindPanel, useDismiss } from '../popover.js';
import { pressAgain } from '../press.js';
import type { ResultsGroup } from '../search/groups.js';
import { sortShown } from '../search/results.js';
import {
  changedInGroup,
  falling,
  GROUP_FIELDS,
  GROUP_HEADINGS,
  isDefaultSort,
  SORTS,
  sortOf,
  turned,
  withKey,
  type GroupField,
  type Sort,
  type SortKey,
  type View,
} from '../search/view.js';
import { useHeld } from './search-hooks.js';

/**
 * A list that hangs from a button of the card, which `root` is around, until it is shut. A press outside, focus leaving
 * or Escape shuts it, as the top bar's menus do, a press outside doing nothing more on a phone.
 *
 * It stays where it opened in the row, though what is ticked in it changes the words on the button and can move that to
 * another line, so the next thing in it can be pressed without looking for it again. `place` is that spot, and how much
 * of the window is left under the button: the card stays at the top of the window, so a list longer than that would end
 * out of reach, and scrolls instead.
 */
function useHung() {
  const root = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Record<'--left' | '--top' | '--room', string> | null>(null);
  const open = place !== null;
  const shut = () => setPlace(null);

  /** Opens the list under the button as it is now, or moves one that is open there. */
  function hang() {
    const button = root.current?.getBoundingClientRect();

    // Not by `offsetTop`, which leaves out how far a sort too tall for the card has been scrolled.
    const row = root.current?.offsetParent?.getBoundingClientRect();

    setPlace(
      button && row
        ? {
            '--left': `${button.left - row.left}px`,
            '--top': `${button.bottom - row.top}px`,
            '--room': `${innerHeight - button.bottom}px`,
          }
        : null,
    );
  }

  useDismiss(open, shut, root);

  // A window of another width can leave no room for the list where it opened, so there it goes back under the button.
  useEffect(() => {
    if (!open) {
      return;
    }

    let width = innerWidth;

    const resized = () => {
      if (innerWidth !== width) {
        width = innerWidth;
        hang();
      }
    };

    addEventListener('resize', resized);

    return () => removeEventListener('resize', resized);
  }, [open]);

  return { root, open, place: place ?? undefined, press: () => (open ? shut() : hang()), shut };
}

/**
 * The Group button and the list it opens: the fields to group by under their headings, ticked in any order and kept in
 * the list's own, since a group is one card whichever field was picked first. The button names what is picked, so the
 * grouping is on screen while the list is shut. **(Nothing)** is ticked while no field is, and ticking it unticks them
 * all.
 *
 * Each field ticked is handed up with the sort as the list opened, for `withGroup` to keep.
 */
export function Grouping({
  view: { group, sort },
  onGroup,
}: {
  view: View;
  onGroup: (group: GroupField[], kept: readonly SortKey[]) => void;
}) {
  const { root, open, place, press, shut } = useHung();
  const kept = useHeld(sort, open);
  const names = GROUP_FIELDS.filter(({ id }) => group.includes(id)).map(({ label }) => label);
  const says = names.length === 0 ? 'Group' : `Group: ${names.join(', ')}`;

  /** Pressed while it is ticked already, **(Nothing)** stays so: only ticking a field takes its tick off. */
  function ungroup(event: TargetedEvent<HTMLInputElement>) {
    event.currentTarget.checked = true;
    onGroup([], kept);
  }

  return (
    <div class="grouping" ref={root}>
      <button
        type="button"
        class="group-by"
        title={says}
        aria-expanded={open}
        aria-controls="groupFields"
        onClick={press}
      >
        {says}
      </button>
      {open && <div {...behindPanel(shut)} />}
      <fieldset id="groupFields" class="group-fields" style={place} hidden={!open}>
        <legend>Group by</legend>
        <label>
          <input type="checkbox" checked={group.length === 0} onChange={ungroup} />
          (Nothing)
        </label>
        {GROUP_HEADINGS.map(({ id: heading, label: titled, fields }) => (
          <div key={heading} role="group" aria-labelledby={`${heading}Fields`}>
            <div id={`${heading}Fields`} class="kind">
              {titled}
            </div>
            {fields.map(({ id, label }) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={group.includes(id)}
                  onChange={(event) =>
                    onGroup(event.currentTarget.checked ? [...group, id] : group.filter((field) => field !== id), kept)
                  }
                />
                {label}
              </label>
            ))}
          </div>
        ))}
      </fieldset>
    </div>
  );
}

/**
 * The **+** and the list of orders it opens, which shuts as the Group list does and once one is pressed. The arrow keys
 * go round the **+** and the orders, as they do in a list the browser draws, and Escape goes back to the **+**.
 */
function Adding({
  says,
  orders,
  onAdd,
}: {
  says: string;
  orders: readonly { id: Sort; label: string }[];
  onAdd: (by: Sort) => void;
}) {
  const { root, open, place, press, shut } = useHung();

  function onKeyDown(event: TargetedKeyboardEvent<HTMLDivElement>) {
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const at = buttons.findIndex((button) => button === event.target);
    const places: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Escape: 0 };
    const to = places[event.key];

    if (open && to !== undefined) {
      event.preventDefault();
      buttons.at(to % buttons.length)?.focus();
    }
  }

  /**
   * An order pressed leaves the list, so the focus moves to the **+**, or to the key before it where that was the last
   * order and the **+** goes too.
   */
  function add(by: Sort) {
    const next = orders.length > 1 ? root.current : root.current?.previousElementSibling;

    next?.querySelector<HTMLElement>('.turn, .add-key')?.focus();
    shut();
    onAdd(by);
  }

  return (
    <div ref={root} onKeyDown={onKeyDown}>
      <button
        type="button"
        class="add-key"
        aria-label={says}
        title={says}
        aria-expanded={open}
        aria-controls="sortOrders"
        onClick={press}
      >
        +
      </button>
      {open && <div {...behindPanel(shut)} />}
      <fieldset id="sortOrders" class="sort-orders" style={place} hidden={!open}>
        <legend>{says}</legend>
        {orders.map(({ id, label }) => (
          <button key={id} type="button" onClick={() => add(id)}>
            {label}
          </button>
        ))}
      </fieldset>
    </div>
  );
}

/**
 * The sort as a row of pills beside the Group button, one to each key, in the order they apply: each key after the
 * first orders only what the keys before it leave level. Pressing a pill turns its key the other way, its arrow showing
 * which, or on Recent a word, and its ✕ takes it off, but for the default Recent, where there is nothing to take off.
 * **+** adds a key from the orders not in use, `withKey` saying where, but for one that `orders` says would leave the
 * cards as they are.
 *
 * With two keys or more to put in order, each has a grip to move it by, as a filter does. Recent has none, and nothing
 * lands after it: it is always the last key, since nothing after it would order anything.
 *
 * Each press is handed up as a change to the sort there is by then: one straight after typing in the Search box has the
 * box read first, and is not to undo a sort typed there.
 */
export function Sorting({
  sort,
  orders,
  onSort,
}: {
  sort: readonly SortKey[];
  orders: (by: Sort) => boolean;
  onSort: (change: (sort: readonly SortKey[]) => SortKey[]) => void;
}) {
  const unused = SORTS.filter(({ id }) => orders(id) && !sort.some(({ by }) => by === id));
  const fresh = isDefaultSort(sort);
  const movable: readonly Sort[] = sort.map(({ by }) => by).filter((by) => by !== 'recent');

  const moving = useMoving(
    movable,
    (key, spot) => {
      onSort((was) => movedTo(was, ({ by }) => by, key, spot));

      return true;
    },
    sort.length,
  );

  return (
    <div
      ref={moving.grid}
      class={moving.lift === null ? 'sorting' : 'sorting moving'}
      role="group"
      aria-labelledby="sortLabel"
      onTouchMove={moving.still}
    >
      <span id="sortLabel" class="sort-label">
        Sort
      </span>
      {sort.map((key) => {
        const order = sortOf(key.by);
        const { label, ways } = order;
        const way = ways[Number(key.reversed)];
        const other = ways[Number(!key.reversed)];
        const { classes, transform } = standing(moving, key.by);

        return (
          <span
            key={key.by}
            data-key={key.by}
            class={['sort-key', ...classes].join(' ')}
            style={transform === undefined ? undefined : { transform }}
          >
            {movable.length > 1 && movable.includes(key.by) && (
              <Grip moving={moving} of={key.by} label={label} describedBy="sortMoving" />
            )}
            <button
              type="button"
              class="turn"
              aria-label={`${label}: ${way}`}
              title={`${way}. Press for ${other}.`}
              onClick={() => onSort((was) => turned(was, key.by))}
            >
              {'short' in order ? (
                `${label}: ${order.short[Number(key.reversed)]}`
              ) : (
                <>
                  {label}{' '}
                  <span class="arrow" aria-hidden="true">
                    {falling(key) ? '↓' : '↑'}
                  </span>
                </>
              )}
            </button>
            {!fresh && (
              <button
                type="button"
                class="drop"
                aria-label={`Remove ${label}`}
                title={`Remove ${label}`}
                onClick={(event) => {
                  pressAgain(event, '.sort-key .drop');

                  // The default sort has no ✕, so the focus goes to the order itself.
                  keepFocus('.sort-key', 'button:last-child');

                  onSort((was) => was.filter(({ by }) => by !== key.by));
                }}
              >
                ✕
              </button>
            )}
          </span>
        );
      })}
      {unused.length > 0 && (
        <Adding
          says={fresh ? 'Sort by' : 'Then sort by'}
          orders={unused}
          onAdd={(by) => onSort((was) => withKey(was, by))}
        />
      )}
      <p id="sortMoving" class="sr">
        Drag it, or use the arrow keys.
      </p>
      <p class="sr" aria-live="polite">
        {moving.said}
      </p>
    </div>
  );
}

/**
 * Both, as `view` has them. `opened` is the Pokémon of the results group that is open, if one is, over which the sort
 * goes without the keys that would move none of them (`sortShown`).
 */
export function Arrange({
  view,
  opened,
  onGroup,
  onSort,
}: {
  view: View;
  opened: ResultsGroup['rows'] | null;
  onGroup: (group: GroupField[], kept: readonly SortKey[]) => void;
  onSort: (change: (sort: readonly SortKey[]) => SortKey[]) => void;
}) {
  const { sort, orders } = sortShown(view, opened);

  return (
    <div class="arrange">
      <Grouping view={view} onGroup={onGroup} />
      {/* Recent tells any two Pokémon apart, so it orders nothing only in a group of one. */}
      {orders('recent') && (
        <Sorting
          sort={sort}
          orders={orders}
          onSort={(change) => onSort(opened === null ? change : (was) => changedInGroup(was, orders, change))}
        />
      )}
    </div>
  );
}
