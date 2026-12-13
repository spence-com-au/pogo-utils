/**
 * What a span pill's boxes show and offer on the Search page, taken out of the page so it can be tested without a DOM.
 */

import { bounded, type Range } from './terms.js';
import { type Path } from './tree.js';

/** Whether two paths name the same node, which is how a span's box knows it is the one being typed in. */
const same = (one: Path, two: Path) => one.length === two.length && one.every((index, at) => two[at] === index);

/**
 * A bound as the tree should hold it: a number inside the range's limits, or nothing where the box is empty.
 *
 * The test walks a year in beside `boxText` below.
 */
export function readBound(value: string, range: Range) {
  if (value.trim() === '') {
    return null;
  }

  const parsed = Number.parseInt(value, 10);

  return Number.isNaN(parsed) ? null : bounded(parsed, range);
}

/** Which end of a span a box edits, which is the field it writes. */
export type Edge = 'from' | 'to';

/**
 * The levels an end of a named span offers: every level that leaves the span saying something, plus whichever one the
 * end is already set to.
 *
 * **A span covering the whole range says nothing, and three picks reached one.** A `from` on the floor with the other
 * end open writes `buddy0-`, which the phrase list reads as values at or above nought; a `to` on the ceiling with the
 * lowest open writes `buddy-5`, values at or below five; and the two of them picked the other way round — lowest five,
 * highest nought — is inverted, which `leafText` swaps into `buddy0-5`. All three are the whole of storage, and on a
 * *Safe to transfer* search the negated form of one excludes every Pokémon the reader owns from the string.
 *
 * So the floor goes from the lowest end while the highest is open or on the ceiling, and the ceiling from the highest
 * while the lowest is open or on the floor: those are the picks that cover the range. With the other end set inside
 * it, a limit is offered like any level — `buddy4` offers five at the highest, which writes `buddy4-5`, the same set as
 * `buddy4-` and spelled the way the reader picked it. Leaving it off there made the highest end read as stopping at
 * four. *Compact* drops a no-op span and the caveat under the box names one, but both are after the fact, and a
 * dropdown can decline to offer it in the first place.
 *
 * **Every level stays on offer, the far side of the other end included.** Holding each end to its side of the
 * other left `buddy4` — both ends on four — offering one to four at the lowest and only four at the highest, so the
 * reader had to clear an end before they could move the other one up. A pick past the other end is what `pick` takes
 * instead, carrying that end along so the span can never turn round into one that covers the range.
 *
 * **The bound comes in because a tree can hold what the control would not offer.** `buddy0` is the documented
 * spelling of *Not a Buddy*, so a typed query and a shared link both arrive with a `from` of nought, and a
 * `select` whose value matches none of its options selects nothing at all — the end rendered blank over a query
 * matching the whole of storage, measured rather than reasoned about. Offering a bound where it is already set leaves
 * it unpickable while keeping the control honest about the state it is showing.
 *
 * The test sweeps the pairs the two ends can reach in either order of picking.
 */
export const pickable = (
  range: Range,
  edge: Edge,
  bound: number | null,
  other: number | null,
): readonly { level: number | null; name: string }[] => {
  const floor = range.min ?? 0;
  const levels = (range.levels ?? [])
    .map((name, level) => ({ level, name }))
    .filter(({ level }) => {
      const within =
        edge === 'from'
          ? level > floor || (other !== null && other < range.max)
          : level < range.max || (other !== null && other > floor);

      return level === bound || within;
    });

  /*
   * The blank is one of the options rather than a fixture beside them, because it reaches the same span as a bound on
   * the limit does and has to be refused on the same terms: clearing the lowest end while the highest sits on the
   * ceiling writes `buddy-5`, and clearing the highest while the lowest sits on the floor writes `buddy0-`. Both are
   * two picks from a state the top input or a link supplies — `buddy5` and `buddy0` are the natural spellings — and
   * neither was reachable by picking a level, which is why holding the levels alone left this open.
   *
   * It stays where this end is already blank, or clearing a pill would need the other end moved first. The pill can
   * always be emptied, though not always in one step: with the lowest on five the highest still clears, and with the
   * highest on nought the lowest does, each end pinning the other and so leaving one of them free. A span the floor
   * and the ceiling hold *both* ends of — `buddy0-5`, which only the top input or a link supplies — pins each by the
   * other, so it empties in three: a level moved, and then each end cleared in turn. Three is the worst any state
   * takes, which `controls.test.js` walks the transitions for rather than this sentence claiming it. Refusing to open a
   * span already open would be the wrong reading of this: what is refused is opening one that is not.
   */
  const opens = bound === null || (edge === 'from' ? other !== range.max : other !== floor);

  return opens ? [{ level: null, name: 'Any level' }, ...levels] : levels;
};

/**
 * The span a level picked at one end makes: that end on the level, and the other end carried along to meet it where the
 * pick went past it, so `buddy4` with the lowest moved to five is `buddy5` rather than the inverted `buddy5-4`.
 */
export function pick(
  edge: Edge,
  level: number | null,
  from: number | null,
  to: number | null,
): readonly [number | null, number | null] {
  if (edge === 'from') {
    return [level, level !== null && to !== null && level > to ? level : to];
  }

  return [from !== null && level !== null && level < from ? level : from, level];
}

/** The box a reader has their caret in, and the digits they have typed into it. */
export interface Typed {
  path: Path;
  edge: Edge;
  text: string;
}

/**
 * What one of a span pill's boxes shows: the digits the reader is typing in *that* box, and the bound the tree holds
 * in every other one.
 *
 * **A box cannot show the clamp back to the reader typing in it.** Every part of a year short of the whole is below
 * the floor of 2016, so a box echoing its own clamp rewrites the text under the caret and the next digit lands on the
 * end of that instead — `year` had two reachable values. The tree still takes a bounded number from every keystroke,
 * a pill the boxes make being one a typed query or a link could have made, which is what `bounded` in `terms.js` is
 * for.
 *
 * The test walks a year in a digit at a time.
 */
export function boxText(typed: Typed | null, path: Path, edge: Edge, bound: number | null): string {
  if (typed !== null && typed.edge === edge && same(typed.path, path)) {
    return typed.text;
  }

  return bound === null ? '' : String(bound);
}
