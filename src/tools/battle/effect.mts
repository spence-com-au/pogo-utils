/**
 * What the game says of a hit on ours, in the text it draws just above our HP bar for half a second or more from the
 * hit: `SUPER EFFECTIVE!`, `NOT VERY EFFECTIVE...` or, for a hit that is neither, nothing. Told by the shape of the
 * text, as light as the sky behind it at times but with a dark outline always, which takes about 2.5ms where OCR takes
 * 35.
 */

import { luminance, rgb, type Image } from '../../core/png.mts';
import { ourBar } from './health.mts';

/** Which way a hit's effectiveness went: 1 super effective, −1 not very effective and 0 neither. */
export type Effect = -1 | 0 | 1;

/**
 * Both texts as the stream's frames of 360 wide draw them, each letter's strokes as `#` and the dots ending the second
 * left out: where the strokes lay lightest against the pixels around them over 209 frames of two kept runs. Each starts
 * `left` across from our bar's left end, the text being centred on the bar, and `ABOVE` rows over its fill's first.
 */
const ABOVE = 15;
const TEXTS = [
  {
    effect: 1,
    left: -4,
    strokes: `
  ###  ##    #   ####    #####  ####       #####  ###### ###### ######   ####  ####### ## ##     #  #####  #
 #  #  ##    #   #   #   #      #   #      #      ##     ##     ##      ##  ##    #    ##  #    ##  #      #
##     ##    #   #   ##  #      #   ##     #      ##     ##     ##     ##         #    ##  #    ##  #      #
##     ##    #   #   ##  #      #   ##     #      ##     ##     ##     ##         #    ##  ##   #   #      #
 ####  ##    #   #   #   ####   #  ##      #####  #####  #####  #####  ##         #    ##   #  ##   ####   #
    #  ##    #   ####    #      # ##       #      ##     ##     ##     ##         #    ##   ## #    #      #
    ## ##    #   #       #      #  ##      #      ##     ##     ##     ##         #    ##    # #    #
#   #   ##  ##   #       #      #   ##     #      ##     ##     ##      ##   #    #    ##    ###   ##      #
 ####    ####    #       #####  #   ##     #####  ##     ##     ######   #####    #    ##    ##    ######  #`,
  },
  {
    effect: -1,
    left: -18,
    strokes: `
##    ##   ######  #######    ##    ## ######  #####  ##   ##     #####  ###### ###### ######   ##### ####### ## ##
###   ##  ##    ##    #       ##    #  ##      #   #   #   #      #      #      ##     ##      #    #   ##    ##  #
###   ##  #     ##    #        #    #  ##      #   ##  ## ##      #      #      #      ##     ##        ##    ##  #
## #  ## ##      #    ##       ##  ##  ##      #   #    # #       ##     ##     ##     ##     ##        ##    ##  ##
##  # ## ##      #    ##        #  #   #####   ####     ###       ####   #####  #####  #####  #         ##    ##   #
##  ####  #     ##    ##        # ##   ##      #  #      #        #      #      ##     ##     ##        ##    ##   ##
##   ###  ##    ##    ##        ###    ##      #  ##     #        #      #      ##     ##     ##        ##    ##    ##
##    ##   ######     ##         ##    ###### ##   ##    #        #####  ##     ##     #####   ######   ##    ##    ##
##    ##    ####      #          ##    ######  #   ##    #        #####  #      #      #####     ###     #    ##    ##`,
  },
] as const;

/**
 * How much lighter a text's strokes are than the outline around them, in standard deviations of both together, so that
 * a text fading out reads as one just drawn. Of the 3,528 hits of 101 ranked battles kept from three phones, 909 had
 * one of `text` or more, and it was the one on the screen in all 113 looked at, the weakest among them. Between the two
 * lie texts faint or half hidden and those that say neither, as `BLOCKED!` and `ATTACK FELL!`: what the game said of
 * the hit is not known.
 */
const CONTRAST = { nothing: 0.4, text: 0.6 } as const;

/**
 * How wide the text is drawn against `TEXTS`, about the middle of the bar, and how far off its place it is looked for,
 * in pixels. The Pixel 4 XL draws it about 3% narrower than the Pixel 8 Pro and the Pixel 11 Pro XL, and the row a
 * bar's fill is read to start at wavers.
 */
const PLAY = { widths: [0.96, 0.98, 1], across: [-1, 0, 1], down: [-2, -1, 0, 1, 2] } as const;

/** The middle of the bar, in pixels from its left end. */
const MIDDLE = 50;

/** The pixels of a text's strokes and of the outline around them, from our bar's left end and its fill's first row. */
const SHAPES = TEXTS.map(({ effect, left, strokes }) => {
  const rows = strokes.split('\n').slice(1);
  const stroke = (x: number, y: number) => rows[y]?.[x] === '#';
  const pixels: { x: number; y: number; inked: boolean }[] = [];

  for (let y = -1; y <= rows.length; y++) {
    for (let x = -1; x <= Math.max(...rows.map((row) => row.length)); x++) {
      if ([-1, 0, 1].some((down) => [-1, 0, 1].some((across) => stroke(x + across, y + down)))) {
        pixels.push({ x: left + x, y: y - ABOVE, inked: stroke(x, y) });
      }
    }
  }

  return { effect, pixels };
});

/** What the text above our bar says of the last hit on ours, or undefined where it is not known. */
export function readEffect(image: Image): Effect | undefined {
  const bar = ourBar(image);

  if (!bar) {
    return undefined;
  }

  const unit = image.width / 360;
  const top = Math.round(bar.top - (ABOVE + 1 + Math.max(...PLAY.down)) * unit);

  // Every pixel of a text is looked at from each place in `PLAY`, so its luminance is taken once, ahead of them all.
  const light = Float64Array.from({ length: (Math.round(bar.top) - top) * image.width }, (_, i) =>
    luminance(...rgb(image, i % image.width, top + Math.floor(i / image.width))),
  );

  // How much lighter a text's strokes are than their outline, as `CONTRAST` measures it, drawn `width` as wide as in
  // `TEXTS` and with its place off by `across` and `down`.
  const contrastAt = (pixels: (typeof SHAPES)[number]['pixels'], width: number, across: number, down: number) => {
    let [inked, around, strokes, squares] = [0, 0, 0, 0];

    for (const pixel of pixels) {
      const x = Math.round(bar.left + (MIDDLE + (pixel.x - MIDDLE) * width + across) * unit);
      const y = Math.round(bar.top + (pixel.y + down) * unit) - top;
      const lit = (x >= 0 && light[y * image.width + x]) || 0;

      if (pixel.inked) {
        inked += lit;
        strokes++;
      } else {
        around += lit;
      }

      squares += lit ** 2;
    }

    const spread = Math.sqrt(squares / pixels.length - ((inked + around) / pixels.length) ** 2);

    return (inked / strokes - around / (pixels.length - strokes)) / Math.max(1, spread);
  };

  let [effect, most]: [Effect, number] = [0, 0];

  for (const shape of SHAPES) {
    for (const width of PLAY.widths) {
      for (const across of PLAY.across) {
        for (const down of PLAY.down) {
          const contrast = contrastAt(shape.pixels, width, across, down);

          if (contrast > most) {
            [effect, most] = [shape.effect, contrast];
          }
        }
      }
    }
  }

  return most >= CONTRAST.text ? effect : most < CONTRAST.nothing ? 0 : undefined;
}
