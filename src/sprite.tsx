/**
 * The Pokémon picture the Pokédex and the Search page both draw, hotlinked from `pogo_assets`.
 */

import { usePicture } from './picture.js';

/**
 * A sprite that says nothing when it fails. What a picture sits in — a Pokédex tile's number, a Search card's name —
 * says which Pokémon it is, so a hotlinked picture that does not arrive, offline or blocked, should leave an empty slot
 * rather than the browser's broken-image glyph. `.sprite.missing` is in `chrome.css`, which every page loads.
 *
 * The `src` can change after it failed: the icon table landing changes that of every species it holds a row for, by
 * when the derived name has 404d.
 */
export function Sprite({ src, size, eager }: { src: string; size: number; eager?: boolean }) {
  const { missing, asked, onError } = usePicture(src);

  return (
    <img
      key={asked}
      class={missing ? 'sprite missing' : 'sprite'}
      loading={eager ? 'eager' : 'lazy'}
      src={src}
      alt=""
      width={size}
      height={size}
      decoding="async"
      onError={onError}
    />
  );
}
