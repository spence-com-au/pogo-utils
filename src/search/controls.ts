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

/**
 * What a number box keeps of what is typed or pasted into it, so what it shows is what the search has: `1,500`,
 * `1 500` and `1.500` are all 1500.
 */
export const digitsIn = (typed: string) => typed.replaceAll(/\D/gu, '');

/** Which end of a span a box edits, which is the field it writes. */
export type Edge = 'from' | 'to';

/**
 * The levels an end of a named span offers: every level that leaves the span saying something, plus whichever one the
 * end is already set to.
 *
 * **A span covering the whole range says nothing, and three picks reach one.** A `from` on the floor with the other
 * end open writes `buddy0-`, which the phrase list reads as values at or above nought; a `to` on the ceiling with the
 * lowest open writes `buddy-5`, values at or below five; and the two of them picked the other way round — lowest five,
 * highest nought — is inverted, which `leafText` swaps into `buddy0-5`. All three are the whole of storage, and the
 * negated form of one, which a reader ruling out their buddies might reach for, rules out every Pokémon they own.
 *
 * So the floor goes from the lowest end while the highest is open or on the ceiling, and the ceiling from the highest
 * while the lowest is open or on the floor: those are the picks that cover the range. With the other end set inside
 * it, a limit is offered like any level — `buddy4` offers five at the highest, which writes `buddy4-5`, the same set as
 * `buddy4-` and spelled the way the reader picked it, so the highest end does not read as stopping at four. *Compact*
 * drops a no-op span and the caveat under the box names one, but both are after the fact, and a dropdown can decline
 * to offer it in the first place.
 *
 * **Every level stays on offer, the far side of the other end included.** Holding each end to its side of the other
 * would leave `buddy4` — both ends on four — offering a different set at each end, so the reader would have to clear an
 * end before they could move the other one up. A pick past the other end is what `pick` takes instead, carrying that
 * end along so the span can never turn round into one that covers the range.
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
  shut = false,
): readonly { level: number | null; name: string }[] => {
  const floor = range.min ?? 0;
  const levels = (range.levels ?? [])
    .map((name, level) => ({ level, name }))
    .filter(({ level }) => {
      // A shut span's one end moves both, so every pick is one level and none of them covers the range.
      if (shut) {
        return true;
      }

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
   * neither is reachable by picking a level, so holding the levels alone would leave this open.
   *
   * It stays where this end is already blank, or clearing a pill would need the other end moved first. The pill can
   * always be emptied, though not always in one step: with the lowest on five the highest still clears, and with the
   * highest on nought the lowest does, each end pinning the other and so leaving one of them free. A span the floor
   * and the ceiling hold *both* ends of — `buddy0-5`, which only the top input or a link supplies — pins each by the
   * other, so it empties in three: a level moved, and then each end cleared in turn. Three is the worst any state
   * takes, which `controls.test.js` walks the transitions for rather than this sentence claiming it. Refusing to open a
   * span already open would be the wrong reading of this: what is refused is opening one that is not.
   */
  const opens = shut || bound === null || (edge === 'from' ? other !== range.max : other !== floor);

  return opens ? [{ level: null, name: 'Any level' }, ...levels] : levels;
};

/**
 * The span a level picked at one end makes: that end on the level, and the other end carried along to meet it where the
 * pick went past it, so `buddy4` with the lowest moved to five is `buddy5` rather than the inverted `buddy5-4`. A shut
 * span's one dropdown moves both ends, as `written` does for a number box.
 */
export function pick(
  edge: Edge,
  level: number | null,
  from: number | null,
  to: number | null,
  shut = false,
): readonly [number | null, number | null] {
  if (shut) {
    return written(edge, level, from, to, true);
  }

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

/**
 * The span pill the focus is in, by its path's key, and whether it is showing both its ends.
 *
 * **A span whose ends are one number shows one box, and stays that way while the reader edits it.** `year2020` is one
 * year, and opening it out to `2020 – 2020` the moment the box took the focus showed the reader a range they had not
 * asked for. So the one box edits both ends together, and the second end opens only when the reader goes to it: Tab
 * from the first box, or the dash the pill shows beside it while it is hovered or in use.
 *
 * Whether it is shut is held for as long as the focus stays in the pill, rather than read off the ends each render.
 * Emptying the one box on the way to a new year leaves both ends blank, which is not one number, and a span read
 * afresh would open out under the caret there and take the next digits as its lowest end alone — `2021-` where the
 * reader typed `2021`. Opened, it stays open until the focus leaves, so a span widened and then narrowed back to one
 * number does not fold away its second end while the reader is still moving between the two.
 */
export interface Held {
  key: string;
  open: boolean;
}

/** Whether a span shows one box: as `held` says while the focus is in it, otherwise where its ends are one number. */
export const isShut = (held: Held | null, key: string, from: number | null, to: number | null) =>
  held?.key === key ? !held.open : from !== null && from === to;

/**
 * What the focus landing on one of a span's ends does: what `held` becomes, and whether the focus moves on to the first
 * end instead.
 *
 * The second end of a shut span opens it only where the reader asked for it, by Tab from the first end or by the dash:
 * `asked`. Shift+Tab into the pill from after it reaches the hidden second end first, and opening it there would show
 * `2020 – 2020` to a reader who only went back to the one box. So the focus moves on to that box, and the span stays
 * shut.
 */
export function entered(
  held: Held | null,
  key: string,
  edge: Edge,
  from: number | null,
  to: number | null,
  asked: boolean,
): { held: Held; redirect: boolean } {
  const shut = isShut(held, key, from, to);
  const opens = edge === 'to' && asked;

  return { held: { key, open: !shut || opens }, redirect: shut && edge === 'to' && !asked };
}

/** The span an end written makes: both ends where the span is shut, so its one box moves them together. */
export function written(
  edge: Edge,
  bound: number | null,
  from: number | null,
  to: number | null,
  shut: boolean,
): readonly [number | null, number | null] {
  if (shut) {
    return [bound, bound];
  }

  return edge === 'from' ? [bound, to] : [from, bound];
}

/**
 * Whether `held` outlives the focus leaving a span's box: it does where the focus went to the span's other end, and
 * where it left the window altogether, as switching to another app does. The focus comes back to the same box then, and
 * forgetting `held` meanwhile would reopen a shut span the reader had emptied on the way to a new number, so the next
 * digits wrote its lowest end alone.
 */
export const outlives = (inside: boolean, windowFocused: boolean) => inside || !windowFocused;
