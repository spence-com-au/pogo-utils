/** The room for the words under the Pokédex's round buttons. */

import type { RefObject } from 'preact';
import { useEffect } from 'preact/hooks';

/**
 * Keeps the tags under a `row` of round buttons on the screen and clear of one another. The buttons stand evenly apart
 * whatever their tags say, until a tag reaches the next one or an edge of the screen, as with larger text on a phone.
 * Then the row is `roomy`, for the stylesheet to give each button as much of it as its tag takes: `--beside` is how far
 * the tag reaches out of the button at either side, and `--below` how far it hangs under it.
 */
export function makeRoom(row: HTMLElement) {
  const tags = [...row.querySelectorAll<HTMLElement>('.tag')];

  // Judged by where they stand evenly apart, which is not where a row that is `roomy` already has them.
  row.classList.remove('roomy');

  const edges = tags.map((tag) => tag.getBoundingClientRect());
  const { clientWidth } = document.documentElement;
  const short = edges.some(({ left, right }, at) => left < 0 || right >= (edges[at + 1]?.left ?? clientWidth));

  row.classList.toggle('roomy', short);

  for (const tag of tags) {
    const button = tag.parentElement as HTMLElement;

    button.style.setProperty('--beside', `${Math.max(0, -tag.offsetLeft)}px`);
    button.style.setProperty('--below', `${tag.offsetTop + tag.offsetHeight - button.offsetHeight}px`);
  }
}

/** Has `makeRoom` follow the width of `row`, the size of its tags and, by `among`, which buttons are in it. */
export function useRoomForTags(row: RefObject<HTMLElement | null>, among: unknown) {
  useEffect(() => {
    const buttons = row.current;

    if (buttons === null) {
      return;
    }

    const size = new ResizeObserver(() => makeRoom(buttons));

    size.observe(buttons);
    buttons.querySelectorAll('.tag').forEach((tag) => size.observe(tag));

    return () => size.disconnect();
  }, [among]);
}
