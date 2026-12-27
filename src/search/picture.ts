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
 * The most cards one picture holds. This many fill `MOST_PIXELS` with the names some 10 pixels high at the widest
 * spacing, and more would be too small to read.
 */
export const MOST_CARDS = 1000;

/** The most pixels a canvas can have in Safari on an iPhone, which draws nothing on a larger one. */
const MOST_PIXELS = 4096 * 4096;

/** The most pixels drawn to each of the picture's own, so a few cards are sharp on a phone's screen. */
const MOST_SCALE = 2;

/** The sizes the picture is laid out in, before it is scaled, whatever its spacing. */
export const SIZES = {
  margin: 16,
  nameLine: 16,
  extraLine: 14,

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

/** The sizes that differ between one spacing and the next. */
export interface Spacing {
  card: number;
  padding: number;

  /** What is between one card and the next, and twice what is between a card's art and its name. */
  gap: number;

  /** The line the number is on. */
  top: number;

  /** What there is in place of that line in a picture without numbers, enough to keep each Pokémon on its card. */
  bare: number;

  /** How tall a card's art is. */
  stage: number;
}

/** How close together the cards can go, by the words the dialog offers it in. */
export const SPACINGS = {
  Wide: { card: 136, padding: 8, gap: 8, top: 20, bare: 20, stage: 84 },
  Normal: { card: 112, padding: 6, gap: 4, top: 14, bare: 4, stage: 74 },
  Tight: { card: 100, padding: 4, gap: 2, top: 12, bare: 6, stage: 74 },
} satisfies Record<string, Spacing>;

/** How wide a line of a card's text can be. */
export const textWidth = ({ card, padding }: Spacing) => card - 2 * padding;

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
 * Where each of `cards` goes, in the results' order, in about as many columns as rows, and how large the picture is.
 * Never under three columns, which leave the title room. `heading` is the lines the title takes over them, and `scale`
 * how many pixels to draw to each of these.
 */
export function layOut(
  title: string,
  cards: readonly PictureCard[],
  spacing: Spacing,
  widthOf: Record<'title' | 'name' | 'extra', (line: string) => number>,
): { heading: string[]; placed: Placed[]; width: number; height: number; scale: number } {
  const { margin, head, titleLine, nameLine, extraLine } = SIZES;
  const { card: across, padding, gap, stage } = spacing;
  const top = cards.some(({ number }) => number !== '') ? spacing.top : spacing.bare;
  const columns = Math.max(3, Math.ceil(Math.sqrt(cards.length)));
  const width = 2 * margin + columns * (across + gap) - gap;
  const heading = wrapped(title, width - 2 * margin, widthOf.title);
  const placed: Placed[] = [];
  let y = margin + head + (heading.length - 1) * titleLine;

  for (let at = 0; at < cards.length; at += columns) {
    const row = cards.slice(at, at + columns).map((card) => ({
      card,
      name: wrapped(card.name, textWidth(spacing), widthOf.name),
      extra: wrapped(card.extra, textWidth(spacing), widthOf.extra),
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
