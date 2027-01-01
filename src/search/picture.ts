/**
 * The results picture: the results' cards as one image, which **Save picture** draws for the reader to send to someone
 * with neither their export nor this site, as a list of what they have to trade. This says what is where in it, and
 * `search-picture.tsx` in the pages draws it.
 *
 * Each card is smaller than the page's and leaves out what is of use to the reader alone, so that hundreds fit: the
 * nickname, the favourite star and the moves. Nobody can hover over a picture to read the end of a name, so none is cut
 * short: it runs to as many lines as it takes, and a row of cards is as tall as its tallest.
 */

/** What the picture shows of one of the results' cards. */
export interface PictureCard {
  name: string;
  lucky: boolean;
  clouds: boolean;

  /** Over its picture: a Pokémon's CP, or how many a group holds. Empty where the reader leaves that out. */
  number: string;

  /** Under the name, its costume and its background, or the rest of a group's label. Empty for none. */
  extra: string;

  /** The status marks it carries, by their kind in `OVERLAYS`. */
  marks: readonly string[];

  /** As the page's cards have them: null for a species with no picture, undefined for a group of many species. */
  sprite: string | null | undefined;

  /** Its background's art, relative to the page, or null for none. */
  art: string | null;
}

/**
 * The most cards one picture holds. This many fill `MOST_PIXELS` with the names some 12 pixels high, and more would be
 * too small to read.
 */
export const MOST_CARDS = 1000;

/**
 * How many cards each picture can be held to, across and down, for the rest to go on to more pictures. Each is about
 * the shape of a Google Pixel's screen, 20 high to 9 across, with groups on it and how many each holds. It is somewhat
 * taller where names take more lines, and shorter without the counts.
 */
export const GRIDS = [
  { columns: 3, rows: 6 },
  { columns: 4, rows: 7 },
  { columns: 5, rows: 9 },
  { columns: 6, rows: 11 },
  { columns: 7, rows: 13 },
  { columns: 8, rows: 14 },
];

/** The most pixels a canvas can have in Safari on an iPhone, which draws nothing on a larger one. */
const MOST_PIXELS = 4096 * 4096;

/** The most pixels drawn to each of the picture's own, so a few cards are sharp on a phone's screen. */
const MOST_SCALE = 2;

/** The sizes the picture is laid out in, before it is scaled. */
export const SIZES = {
  margin: 16,
  card: 112,
  padding: 6,
  stage: 74,
  nameLine: 16,
  extraLine: 14,

  /** What is between one card and the next, and twice what is between a card's art and its name. */
  gap: 4,

  /** The line the number is on. */
  top: 14,

  /** What there is in place of that line in a picture without numbers, enough to keep each Pokémon on its card. */
  bare: 4,

  /** A title of one line over the cards, with the date under it, and what each more line adds. */
  head: 56,
  titleLine: 26,

  /**
   * The height and width of a Pokémon. It stands on the bottom of the card's art and can rise above its top, into the
   * number's line, or to the card's edge in a picture without one. Its own picture is mostly blank there: of 120 of the
   * game's, 95% have nothing in the top tenth.
   */
  sprite: 84,
} as const;

/** How much of a background's art is drawn, from its top down, as `search.css` draws it on the page's cards. */
export const ART_SHOWN = 5 / 6;

/** How wide a line of a card's text can be. */
export const TEXT_WIDTH = SIZES.card - 2 * SIZES.padding;

/** A card, where it goes and the lines its text takes. */
export interface Placed {
  card: PictureCard;
  x: number;
  y: number;
  height: number;
  name: string[];
  extra: string[];

  /** Where its art goes down from, under the number's line. */
  stageY: number;
}

/** `text` in lines of whole words, `widthOf` each no more than `width` but for a word that is wider by itself. */
export function wrapped(text: string, width: number, widthOf: (line: string) => number): string[] {
  const lines: string[] = [];

  for (const word of text.split(' ').filter(Boolean)) {
    const longer = `${lines.at(-1)} ${word}`;

    if (lines.length > 0 && widthOf(longer) <= width) {
      lines[lines.length - 1] = longer;
    } else {
      lines.push(word);
    }
  }

  return lines;
}

/**
 * Where each of `cards` goes, in the results' order, and how large the picture is. Left to itself it has about as many
 * columns as rows, but never under three, which leave the title room. `heading` is the lines the title takes over them,
 * and `scale` how many pixels to draw to each of these.
 */
export function layOut(
  title: string,
  cards: readonly PictureCard[],
  widthOf: Record<'title' | 'name' | 'extra', (line: string) => number>,
  columns = Math.max(3, Math.ceil(Math.sqrt(cards.length))),
): { heading: string[]; placed: Placed[]; width: number; height: number; scale: number } {
  const { margin, head, titleLine, nameLine, extraLine, card: across, padding, gap, stage } = SIZES;
  const top = cards.some(({ number }) => number !== '') ? SIZES.top : SIZES.bare;
  const width = 2 * margin + columns * (across + gap) - gap;
  const heading = wrapped(title, width - 2 * margin, widthOf.title);
  const placed: Placed[] = [];
  let y = margin + head + (heading.length - 1) * titleLine;

  for (let at = 0; at < cards.length; at += columns) {
    const row = cards.slice(at, at + columns).map((card) => ({
      card,
      name: wrapped(card.name, TEXT_WIDTH, widthOf.name),
      extra: wrapped(card.extra, TEXT_WIDTH, widthOf.extra),
    }));

    const text = Math.max(...row.map(({ name, extra }) => name.length * nameLine + extra.length * extraLine));
    const stageY = y + padding + top;
    const tall = padding + top + stage + gap / 2 + text + padding;

    placed.push(
      ...row.map((one, column) => ({ ...one, x: margin + column * (across + gap), y, height: tall, stageY })),
    );
    y += tall + gap;
  }

  const height = y - gap + margin;

  return { heading, placed, width, height, scale: Math.min(MOST_SCALE, Math.sqrt(MOST_PIXELS / (width * height))) };
}

/**
 * The picture's colours, the light theme's whichever the reader is in, so that it looks one way to whoever is sent it.
 * A canvas takes none from a stylesheet: the first of these are `theme.css`'s tokens, `marks` is what `search.css` inks
 * each mark and `lucky` its glow behind a lucky Pokémon, from the middle out.
 */
export const COLOURS = {
  bg: '#f7f8fa',
  panel: '#fff',
  border: '#e2e5ea',
  text: '#1c1f26',
  muted: '#6b7280',
  lucky: ['#fff3c4', '#f6cf5a', 'rgb(246 207 90 / 0%)'],
  marks: {
    shiny: '#7a5c00',
    shadow: '#5b1f91',
    purified: '#1d5d94',
    dynamax: '#9c1249',
    gigantamax: '#9c1249',
    background: '#2a5d94',
  } as Readonly<Record<string, string>>,
} as const;
