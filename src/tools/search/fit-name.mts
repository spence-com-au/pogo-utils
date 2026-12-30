/** The most a favourite's name holds: the game's Set Search Name box takes no 13th character. */
const NAME_LENGTH = 12;

/**
 * `name` as the game can hold it: whole where it fits, else cut at the last word that does, `Special moves` named
 * `Special`, and cut short only where its first word is too long by itself.
 *
 * Emoji go first, since the Set Search Name box drops every character past U+FFFF: `Ab😀cd` came back from it as
 * `Abcd` on a Pixel 4 XL, where `A★B` and `flabébé` came back whole. So do the invisible joiners an emoji is built
 * with. A name that is all emoji leaves none.
 *
 * Not in `saved.mts`, so `src/search/send.ts` can tell the name a filter would get without the page loading the walk.
 */
export function fitName(name: string): string {
  const kept = name
    .replace(/[\u{10000}-\u{10FFFF}]|\u200D|\uFE0F/gu, '')
    .replace(/ {2,}/g, ' ')
    .trim();

  if (kept.length <= NAME_LENGTH) {
    return kept;
  }

  const cut = kept.slice(0, NAME_LENGTH + 1).lastIndexOf(' ');

  return kept.slice(0, cut > 0 ? cut : NAME_LENGTH).trimEnd();
}
