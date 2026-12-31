/**
 * Each side's types, out of the icons the game draws above its panel in a battle: one round icon for each type, ours
 * from the left edge and the opponent's from the right. What the HUD names is only the species, and these are what tell
 * its forms apart — a Galarian Moltres's Dark and Flying beside a Kantonian one's Fire and Flying.
 *
 * An icon is the game's own icon for the type, a disc in the type's colour with a white emblem on it, drawn small: 14
 * pixels across a 360-wide frame. So each is told by the colour of its disc, the emblem aside, against the colour of
 * each type's icon, and told from the sky behind an empty place by the emblem, which the sky has none of.
 *
 * Measured on the 36 committed frames that read as a battle, off a Pixel 4 XL and a Pixel 8 Pro, by day and at night:
 * every icon's disc within 28 of its type's colour, Electric's being the furthest, and at least 15 nearer it than the
 * next type's, Water's 24 against Flying's 39 being the closest.
 */

import { around, down, TOP, type Area, type Size } from '../../core/layout.mts';
import { luminance, median, medianRgb, rgb, type Colour, type Image } from '../../core/png.mts';
import { dropping, hudTop, namesLine } from './recognise.mts';

/**
 * Where each icon's centre sits across the screen: ours at 0.042 and 0.094, a single type at the first; the opponent's
 * at 0.902 and 0.958, a single type at the last. Each at 0.098 widths below `hudTop`, with a radius of 0.019.
 */
const PLACES = { own: [0.042, 0.094], opponent: [0.902, 0.958] } as const;
const ICON = { y: 0.098, radius: 0.019 } as const;

/** Whether a pixel is light enough in every channel to be the emblem's rather than the disc's. */
const white = (colour: Colour) => Math.min(...colour) > 200;

/**
 * How much lighter than its disc, in luminance, a type's emblem is drawn. On a disc `NEAR` a type the emblem is told by
 * this rather than by its white, which the stream tints with the disc's colour. Electric's disc, the lightest, is 214
 * of 255, which leaves room for little more. On any other disc the light has to be white or `CENTRED` as well, the edge
 * of a cloud being as much lighter than the sky beside it.
 */
const LIGHTER = 30;

/**
 * How much of a disc its emblem covers: 7% to 32% of the 245 icons on 79 committed frames, by its lightness. By its
 * white, under 4% of a Moltres's Fire icon on 22 of 54 frames measured on a Pixel 11 Pro XL under a night sky, which
 * left it Flying alone, as no Moltres is. An empty place `NEAR` a type showed under 2%.
 */
const EMBLEM = { least: 0.04, most: 0.5 } as const;

/**
 * How far a disc's colour may be from its type's, summed as a distance over the channels, and how far from every type
 * an empty place's has to be. Between the two is neither, and leaves the side unread rather than guessed: an icon
 * half hidden by a type it is not would otherwise read as the other's typing. Sky with something in it to pass for an
 * emblem was 52 from the nearest type, Flying, on the committed frames.
 */
const NEAR = 35;
const FAR = 50;

/**
 * How far from the middle of its disc, in radii, half of an emblem's light sits at most. The game's own icons have it
 * at 0.23 to 0.38, and a cloud, which comes in from the edge, has it further out. Over 40,793 frames recorded off a
 * Pixel 4 XL, a Pixel 8 Pro and a Pixel 11 Pro XL, by day and at night, the 129 icons between `NEAR` and `FAR` with too
 * little white had it at 0.51 at most, and the 105 empty places at 0.55 at least, that one with a streak of light
 * across it.
 */
const CENTRED = 0.53;

/**
 * The colour of a type's disc out of the game's icon for it, the emblem aside: each channel's median, the disc being a
 * gradient that its commonest colour, which `typeColour` takes, sits at the dark end of. Psychic's commonest is
 * 247/111/117 and its median 251/136/134, where the HUD draws it at 252/148/144.
 */
export function iconColour(icon: Image): Colour {
  const disc: Colour[] = [];

  for (let i = 0; i < icon.data.length; i += 4) {
    const colour: Colour = [icon.data[i] ?? 0, icon.data[i + 1] ?? 0, icon.data[i + 2] ?? 0];

    if ((icon.data[i + 3] ?? 0) >= 250 && !white(colour)) {
      disc.push(colour);
    }
  }

  return medianRgb(disc);
}

const distance = (a: Colour, b: Colour) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The type an icon at `x` shows, null where the place is empty, or undefined where it is neither clearly. */
function iconAt(
  image: Image,
  x: number,
  top: number,
  colours: Readonly<Record<string, Colour>>,
): string | null | undefined {
  const [cx, cy, r] = [x * image.width, down(ICON.y, top, image) * image.height, ICON.radius * image.width];
  const pixels: { colour: Colour; out: number }[] = [];

  for (let y = Math.round(cy - r); y <= cy + r; y++) {
    for (let px = Math.round(cx - r); px <= cx + r; px++) {
      const out = Math.hypot(px - cx, y - cy) / r;

      if (out > 1) {
        continue;
      }

      pixels.push({ colour: rgb(image, px, y), out });
    }
  }

  const disc = medianRgb(pixels.map(({ colour }) => colour).filter((colour) => !white(colour)));
  const [nearest] = Object.entries(colours)
    .map(([type, colour]) => ({ type, by: distance(disc, colour) }))
    .sort((a, b) => a.by - b.by);

  if (!nearest || nearest.by > FAR) {
    return null;
  }

  const lit = pixels.filter(({ colour }) => luminance(...colour) >= luminance(...disc) + LIGHTER);
  const whites = pixels.filter(({ colour }) => white(colour));
  const tinted = whites.length / pixels.length < EMBLEM.least && median(lit.map(({ out }) => out)) <= CENTRED;
  const share = (nearest.by <= NEAR || tinted ? lit : whites).length / pixels.length;

  if (share < EMBLEM.least || share > EMBLEM.most) {
    return null;
  }

  return nearest.by <= NEAR ? nearest.type : undefined;
}

/**
 * Each side's types, in the order the icons are drawn, or null for a side not read: where the place a single type
 * takes is empty, as wherever the HUD is not up, or either place is neither clearly an icon nor clearly empty.
 * `colours` is each type's `iconColour`, by name.
 */
export function readTypes(
  image: Image,
  colours: Readonly<Record<string, Colour>>,
): { own: string[] | null; opponent: string[] | null } {
  const top = hudTop(image);

  const side = (places: readonly number[], single: number) => {
    const icons = places.map((x) => iconAt(image, x, top, colours));

    if (icons.includes(undefined) || icons[single] === null) {
      return null;
    }

    return icons.filter((type) => typeof type === 'string');
  };

  return { own: side(PLACES.own, 0), opponent: side(PLACES.opponent, 1) };
}

/** Where each side's type icons are read, and the names they are found by, for `overlay.mts`. */
export function areas(screen: Size): Area[] {
  const icons = [...PLACES.own, ...PLACES.opponent].map((x) => around([x, ICON.y], ICON.radius, TOP, screen));

  return [{ name: "each side's types", boxes: [...icons.map((icon) => dropping(icon, screen)), ...namesLine(screen)] }];
}
